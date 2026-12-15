import { hostname } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openResearchGate, openResearchQueue } from '@hype/db';
import { monetizationDirectory, researchRoot } from '../src/research-io.js';
import { eligibleResearchKinds } from '../src/research-resources.js';
import { bindResearchClaim, releaseActiveResearchStage } from '../src/research-stage.js';

const directory = monetizationDirectory();
const gate = openResearchGate(resolve(directory, 'research-gate.db'));
const queue = openResearchQueue(resolve(directory, 'research-jobs.db'));
try {
  const job = gate.owner()
    ? null
    : queue.claim({ pid: process.pid, host: hostname() }, eligibleResearchKinds());
  if (!job?.token) {
    process.exitCode = 75;
  } else {
    const path = resolve(researchRoot, 'apps/server/tools', `monetization-${job.kind}.mts`);
    bindResearchClaim(job.token);
    process.argv = [process.execPath, path];
    console.log(JSON.stringify({ id: job.id, kind: job.kind, attempt: job.attempts }));
    let success = false;
    try {
      // Only the four allowlisted queue stages; they never launch subprocesses.
      await import(pathToFileURL(path).href);
      success = !process.exitCode;
    } catch {
      process.exitCode = 1;
    } finally {
      releaseActiveResearchStage();
    }
    if (!queue.finish(job.id, job.token, success, 'Stage failed or was interrupted')) {
      throw new Error('Job claim no longer current');
    }
  }
} finally {
  queue.close();
  gate.close();
}
