import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openResearchGate, openResearchQueue } from '@hype/db';
import { recoverStoppedResearchWorker } from '../src/research-recovery.js';

function handles(directory: string) {
  return {
    queue: openResearchQueue(resolve(directory, 'jobs.db')),
    gate: openResearchGate(resolve(directory, 'gate.db')),
  };
}

const [mode, fixturePath] = process.argv.slice(2);
if (mode === '--fixture' && fixturePath) {
  const { queue, gate } = handles(fixturePath);
  const job = queue.claim({ pid: process.pid, host: hostname() });
  assert.ok(job?.token);
  assert.equal(gate.acquire(job.kind, job.token), job.token);
  // Intentionally exit without releasing the persisted claim or gate.
  process.exit(19);
}

const directory = mkdtempSync(resolve(tmpdir(), 'research-crash-smoke-'));
try {
  const { queue, gate } = handles(directory);
  try {
    const [id] = queue.enqueue(['scripts']);
    const child = spawnSync(
      process.execPath,
      ['--import', 'tsx', fileURLToPath(import.meta.url), '--fixture', directory],
      { timeout: 30_000, maxBuffer: 1024 * 1024, windowsHide: true },
    );
    assert.equal(child.status, 19, String(child.stderr));
    const abandoned = queue.runningClaim();
    assert.equal(abandoned?.job.id, id);
    assert.equal(abandoned?.job.token, gate.owner()?.token);
    assert.equal(recoverStoppedResearchWorker(queue, gate), true);
    assert.equal(gate.owner(), null);
    const next = queue.claim();
    assert.ok(next?.token);
    assert.equal(next.id, id);
    assert.equal(next.attempts, 2);
    assert.notEqual(next.token, abandoned?.job.token);
    assert.equal(queue.finish(next.id, next.token, true), true);
    assert.equal(queue.hasRunnable(), false);
  } finally {
    gate.close();
    queue.close();
  }
  console.log('PASS: recovery of a genuinely exited claim-owning process');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
