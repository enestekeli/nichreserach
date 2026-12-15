import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import {
  openResearchGate,
  openResearchQueue,
  RESEARCH_JOB_KINDS,
  type ResearchJobKind,
} from '@hype/db';
import { monetizationDirectory, researchRoot } from '../src/research-io.js';
import { recoverStoppedResearchWorker } from '../src/research-recovery.js';
import { eligibleResearchKinds } from '../src/research-resources.js';

const [command, ...args] = process.argv.slice(2);
const queue = openResearchQueue(resolve(monetizationDirectory(), 'research-jobs.db'));
const execute = promisify(execFile);
let stopping = false;
const stop = () => {
  stopping = true;
};

async function runOne() {
  const gate = openResearchGate(resolve(monetizationDirectory(), 'research-gate.db'));
  try {
    recoverStoppedResearchWorker(queue, gate);
    if (gate.owner() || queue.runningClaim()) return false;
  } finally {
    gate.close();
  }
  if (!queue.hasRunnable(eligibleResearchKinds())) return false;
  const path = resolve(researchRoot, 'apps/server/tools/monetization-queue-worker.mts');
  try {
    const result = await execute(process.execPath, ['--import', 'tsx', path], {
      cwd: researchRoot,
      timeout: 20 * 60_000,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    if (result.stdout) console.log(result.stdout.trim());
    return true;
  } catch (error) {
    if ((error as { code?: number }).code === 75) return false;
    process.exitCode = 1;
    return true;
  }
}

try {
  if (command === 'enqueue' && args.length === 1) {
    const kind = args[0] as ResearchJobKind;
    if (!RESEARCH_JOB_KINDS.includes(kind)) throw new Error('Unknown stage');
    console.log(JSON.stringify(queue.enqueue([kind])));
  } else if (command === 'pipeline' && args.length === 0) {
    console.log(JSON.stringify(queue.enqueue(['scripts', 'media-review', 'benchmark'])));
  } else if (command === 'status' && args.length === 0) {
    console.log(JSON.stringify(queue.list(), null, 2));
  } else if (command === 'run' && args.length <= 1) {
    const limit = Number(args[0] ?? 10);
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error('Invalid run limit');
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    for (let i = 0; i < limit && !stopping; i++) {
      if (!(await runOne())) break;
    }
  } else if (command === 'watch' && args.length === 0) {
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    while (!stopping) {
      if (!(await runOne())) await sleep(5000);
    }
  } else if (command === 'recover' && args.length === 3 && args[2] === '--worker-stopped') {
    if (!queue.recoverStopped(args[0] ?? '', args[1] ?? '')) throw new Error('Recovery rejected');
  } else if (command === 'retry' && args.length === 1) {
    if (!queue.retry(args[0] ?? '')) throw new Error('Retry rejected');
  } else if (command === 'cancel' && args.length === 1) {
    if (!queue.cancel(args[0] ?? '')) throw new Error('Cancellation rejected');
  } else {
    throw new Error(
      'Usage: monetization:queue enqueue <stage> | pipeline | status | run [1-20] | watch | retry <id> | cancel <id> | recover <id> <token> --worker-stopped',
    );
  }
} finally {
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
  queue.close();
}
