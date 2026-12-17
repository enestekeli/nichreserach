import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { openResearchGate, openResearchQueue } from '@hype/db';

const cycles = Number(process.argv[2] ?? 500);
if (!Number.isInteger(cycles) || cycles < 1 || cycles > 20_000 || process.argv.length > 3) {
  throw new Error('Usage: pnpm monetization:queue-soak [1-20000]');
}
const directory = mkdtempSync(resolve(tmpdir(), 'hype-queue-soak-'));
const queuePath = resolve(directory, 'jobs.db');
const gatePath = resolve(directory, 'gate.db');
const start = performance.now();
const initialRssBytes = process.memoryUsage().rss;
let peakRssBytes = initialRssBytes;
let completed = 0;
let recovered = 0;
let cancelled = 0;
try {
  for (let i = 0; i < cycles; i++) {
    const queue = openResearchQueue(queuePath);
    const other = openResearchQueue(queuePath);
    const gate = openResearchGate(gatePath);
    const otherGate = openResearchGate(gatePath);
    try {
      const ids = queue.enqueue(['scripts', 'media-review', 'benchmark']);
      const token = gate.acquire('soak');
      assert.ok(token);
      assert.equal(otherGate.acquire('soak'), null);
      const first = queue.claim();
      assert.ok(first?.token);
      assert.equal(first.id, ids[0]);
      assert.equal(other.claim(), null);
      if (i % 10 === 0) {
        assert.equal(queue.recoverStopped(first.id, first.token), true);
        const again = other.claim();
        assert.ok(again?.token);
        assert.equal(again.id, first.id);
        assert.notEqual(again.token, first.token);
        assert.equal(queue.finish(first.id, first.token, true), false);
        assert.equal(other.finish(again.id, again.token, true), true);
        recovered += 1;
      } else {
        assert.equal(queue.finish(first.id, first.token, true), true);
      }
      completed += 1;
      if (i % 5 === 0) {
        assert.equal(queue.cancel(ids[1] ?? ''), true);
        assert.equal(queue.get(ids[2] ?? '')?.state, 'cancelled');
        cancelled += 2;
      } else {
        for (const id of ids.slice(1)) {
          const job = other.claim();
          assert.ok(job?.token);
          assert.equal(job.id, id);
          assert.equal(other.finish(job.id, job.token, true), true);
          completed += 1;
        }
      }
      assert.equal(queue.claim(), null);
      assert.equal(gate.release(token), true);
      assert.equal(otherGate.owner(), null);
    } finally {
      otherGate.close();
      gate.close();
      other.close();
      queue.close();
    }
    peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
  }
  assert.equal(completed + cancelled, cycles * 3);
  const final = openResearchQueue(queuePath);
  try {
    assert.equal(final.claim(), null);
    assert.ok(final.list().every((job) => job.state !== 'pending' && job.state !== 'running'));
  } finally {
    final.close();
  }
  console.log(
    JSON.stringify(
      {
        cycles,
        completed,
        cancelled,
        recovered,
        elapsedMs: performance.now() - start,
        initialRssBytes,
        peakRssBytes,
        finalRssBytes: process.memoryUsage().rss,
        queueDatabaseBytes: statSync(queuePath).size,
      },
      null,
      2,
    ),
  );
  console.log('PASS: repeated queue and gate lifecycle');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
