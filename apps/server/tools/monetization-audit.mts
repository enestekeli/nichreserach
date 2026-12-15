import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { openReadOnlyDatabase } from '@hype/db';
import { buildAuditQueue } from '../src/monetization-queue.js';
import { buildResearchPack } from '../src/research-pack.js';
import { researchExports, researchRoot } from '../src/research-io.js';
import { acquireResearchStage } from '../src/research-stage.js';
import { parseUnslopReports } from '../src/unslop-evidence.js';

const root = researchRoot;
const exportsDir = researchExports();
const directory = resolve(exportsDir, 'monetization');
const attemptsPath = resolve(directory, 'audit-attempts.json');
const reportsPath = resolve(directory, 'unslop-reports.json');
const lock = resolve(directory, 'audit-worker.lock');
const args = process.argv.slice(2);
const run = args.includes('--run');
if (args.some((arg) => arg !== '--run')) throw new Error('Usage: pnpm monetization:audit [--run]');

function readArray(path: string): unknown[] {
  if (!existsSync(path)) return [];
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(value)) throw new Error(`Invalid audit file: ${path}`);
  return value;
}

function readAttempts(): Map<string, number> {
  const attempts = new Map<string, number>();
  for (const row of readArray(attemptsPath)) {
    if (
      !Array.isArray(row) ||
      typeof row[0] !== 'string' ||
      !/^UC[A-Za-z0-9_-]{22}$/.test(row[0]) ||
      typeof row[1] !== 'number' ||
      !Number.isFinite(row[1]) ||
      row[1] < 0
    ) {
      throw new Error('Invalid audit attempt record');
    }
    attempts.set(row[0], row[1]);
  }
  return attempts;
}

function writeJson(path: string, value: unknown): void {
  const temp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, JSON.stringify(value, null, 2), 'utf8');
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

function plan(attempts: ReadonlyMap<string, number>) {
  const dbPath = process.env.HYPE_DB ?? resolve(root, 'data/hype.db');
  if (!existsSync(dbPath)) throw new Error(`Database not found: ${dbPath}`);
  const handle = openReadOnlyDatabase(dbPath);
  try {
    const pack = buildResearchPack(handle.raw, exportsDir);
    return buildAuditQueue(pack.channels, attempts, Date.now());
  } finally {
    handle.close();
  }
}

function execute(): void {
  const cli = process.env.HYPE_UNSLOP_CLI;
  if (!cli || !existsSync(resolve(cli))) {
    throw new Error('Set HYPE_UNSLOP_CLI to the installed, reviewed Unslop dist/cli.js file.');
  }
  const cliPath = resolve(cli);
  const admission = acquireResearchStage('audit');
  mkdirSync(directory, { recursive: true });
  // A concurrent worker must never overwrite the attempt history or reports.
  mkdirSync(lock);
  let work: string | undefined;
  try {
    const attempts = readAttempts();
    const queue = plan(attempts);
    const job = queue.jobs[0];
    if (!job) {
      console.log('No audit is due.');
      return;
    }
    const previous = readArray(reportsPath);
    admission.reserve('external_job');
    attempts.set(job.channelId, Date.now());
    writeJson(attemptsPath, [...attempts]);
    work = mkdtempSync(resolve(directory, 'audit-'));
    const reportPath = resolve(work, 'report.json');
    console.log(`Auditing ${job.channelId}: ${job.reason}`);
    const child = spawnSync(
      process.execPath,
      [
        cliPath,
        'check',
        job.channelId,
        '--format',
        'json',
        '--out',
        reportPath,
        '--max-videos',
        '30',
        '--pace',
        '2',
        '--no-browser',
        '--no-open',
      ],
      {
        cwd: work,
        stdio: 'inherit',
        timeout: 600_000,
        killSignal: 'SIGKILL',
        shell: false,
      },
    );
    // Unslop can return 1 or 2 for review findings rather than an execution error.
    if (child.error || ![0, 1, 2].includes(child.status ?? -1)) {
      throw new Error(`Audit did not complete: ${child.error?.message ?? child.status}`);
    }
    const record = {
      observedAt: new Date().toISOString(),
      report: JSON.parse(readFileSync(reportPath, 'utf8')) as unknown,
    };
    const validated = parseUnslopReports([record], Date.now());
    if (validated.invalidRows || !validated.reports.has(job.channelId)) {
      throw new Error('Audit report failed validation or belongs to a different channel.');
    }
    writeJson(reportsPath, [...previous, record]);
    console.log(`Audit saved: ${reportsPath}`);
  } finally {
    if (work) rmSync(work, { recursive: true, force: true });
    rmSync(lock, { recursive: true, force: true });
  }
}

if (run) execute();
else console.log(JSON.stringify(plan(readAttempts()), null, 2));
