import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { LocalJob, LocalJobKind, LocalJobStep } from '@hype/shared';

const PIPELINES: Record<LocalJobKind, LocalJobStep[]> = {
  pipeline: ['inputs', 'classify', 'cluster', 'prepare', 'draft'],
  classify: ['inputs', 'classify'],
  cluster: ['inputs', 'cluster'],
  draft: ['prepare', 'draft'],
  score: ['score'],
  probe: ['probe'],
  review: ['review', 'score'],
};

const COMMANDS: Record<Exclude<LocalJobStep, 'probe'>, string[]> = {
  inputs: ['export-channels.mts', '--inputs-only'],
  classify: ['analyze-local.mts', '25'],
  cluster: ['cluster-local.mts', '1000'],
  prepare: ['market-gap.mts', 'prepare'],
  draft: ['market-draft.mts', '3'],
  score: ['market-score.mts', '--local'],
  review: ['market-review.mts', '40'],
};

type Runner = (
  step: LocalJobStep,
  signal: AbortSignal,
  output: (line: string) => void,
) => Promise<void>;

/** Fixed local scripts only. No shell, user-supplied arguments or network probe. */
export function runLocalStep(root: string, dbPath: string): Runner {
  return (step, signal, output) =>
    new Promise<void>((done, fail) => {
      signal.throwIfAborted();
      if (step === 'probe') throw new Error('Market probe must run in the server');
      const [script, ...args] = COMMANDS[step];
      if (!script) throw new Error('Unknown local step');
      const child = spawn(
        process.execPath,
        ['--import', 'tsx', resolve(root, 'apps/server/tools', script), ...args],
        {
          cwd: root,
          env: { ...process.env, HYPE_DB: resolve(dbPath) },
          shell: false,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      const abort = () => {
        child.kill('SIGKILL');
      };
      signal.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, 60 * 60 * 1000);
      const forward = (chunk: Buffer) => {
        for (const line of chunk.toString('utf8').split(/\r?\n/)) {
          if (line.trim()) output(line.slice(0, 500));
        }
      };
      child.stdout.on('data', forward);
      child.stderr.on('data', forward);
      let spawnError: Error | null = null;
      child.on('error', (error) => {
        spawnError = error;
      });
      child.once('close', (code) => {
        clearTimeout(timeout);
        signal.removeEventListener('abort', abort);
        if (signal.aborted) fail(new Error('Cancelled'));
        else if (spawnError) fail(spawnError);
        else if (code !== 0) fail(new Error(`${step}: exit ${code ?? 'terminated'}`));
        else done();
      });
    });
}

export class LocalJobManager {
  private job: LocalJob | null = null;
  private controller: AbortController | null = null;
  private active: Promise<void> | null = null;
  private closing = false;

  constructor(private readonly runner: Runner) {}

  get isActive(): boolean {
    return this.active !== null;
  }

  snapshot(): LocalJob | null {
    return this.job === null ? null : structuredClone(this.job);
  }

  start(kind: LocalJobKind): LocalJob | null {
    if (this.active !== null || this.closing) return null;
    const job: LocalJob = {
      id: randomUUID(),
      kind,
      state: 'running',
      steps: [...PIPELINES[kind]],
      completedSteps: 0,
      currentStep: null,
      startedAt: new Date().toISOString(),
      endedAt: null,
      log: [],
      error: null,
    };
    this.job = job;
    const controller = new AbortController();
    this.controller = controller;
    this.active = Promise.resolve()
      .then(() => this.execute(job, controller.signal))
      .finally(() => {
        this.active = null;
        this.controller = null;
      });
    return this.snapshot();
  }

  cancel(): boolean {
    if (!this.controller || !this.job || this.job.state !== 'running') return false;
    this.job.state = 'cancelling';
    this.controller.abort();
    return true;
  }

  async close(): Promise<void> {
    this.closing = true;
    this.cancel();
    await this.active;
  }

  private async execute(job: LocalJob, signal: AbortSignal): Promise<void> {
    try {
      for (const step of job.steps) {
        signal.throwIfAborted();
        job.currentStep = step;
        await this.runner(step, signal, (line) => {
          job.log.push(line.slice(0, 500));
          if (job.log.length > 100) job.log.shift();
        });
        signal.throwIfAborted();
        job.completedSteps += 1;
      }
      job.state = 'succeeded';
    } catch (error) {
      job.state = signal.aborted ? 'cancelled' : 'failed';
      job.error = signal.aborted ? null : String(error).slice(0, 500);
    } finally {
      job.currentStep = null;
      job.endedAt = new Date().toISOString();
    }
  }
}
