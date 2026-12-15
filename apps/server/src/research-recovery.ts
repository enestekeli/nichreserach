import { hostname } from 'node:os';
import type { openResearchGate, openResearchQueue } from '@hype/db';

export function processDefinitelyStopped(pid: number) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

/** Only dedicated in-process queue stages have a persisted worker identity. */
export function recoverStoppedResearchWorker(
  queue: ReturnType<typeof openResearchQueue>,
  gate: ReturnType<typeof openResearchGate>,
  host = hostname(),
  stopped = processDefinitelyStopped,
) {
  const claim = queue.runningClaim();
  if (!claim?.worker || !claim.job.token || claim.worker.host !== host) return false;
  if (!stopped(claim.worker.pid)) return false;
  const owner = gate.owner();
  if (owner?.pid === claim.worker.pid && owner.stage === claim.job.kind) {
    if (!gate.release(owner.token)) return false;
  }
  return queue.recoverStopped(claim.job.id, claim.job.token);
}
