import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { EngineSnapshot } from '@hype/core';
import { createCardCheckpointPersister, createStorage } from '@hype/db';
import { DEFAULT_CRAWL_CONFIG } from '@hype/shared';

const samples = Number(process.argv[2] ?? 100);
if (!Number.isSafeInteger(samples) || samples < 10 || samples > 300) {
  throw new Error('Sample count must be an integer between 10 and 300');
}

const id = (n: number): string =>
  createHash('sha256').update(String(n)).digest('base64url').slice(0, 11);
const p95 = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1] ?? 0;
const dir = mkdtempSync(join(tmpdir(), 'radar-production-checkpoint-'));

async function measure(initialSeen: number, incremental: boolean, round: number) {
  const mode = incremental ? 'incremental' : 'json';
  const path = join(dir, `${initialSeen}-${mode}-${round}.db`);
  const storage = createStorage({
    path,
    appVersion: 'production-checkpoint-benchmark',
    incrementalCheckpoints: incremental,
  });
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    const raw = storage.handle.raw;
    raw.pragma('wal_autocheckpoint = 0');
    const runId = 'benchmark';
    storage.runs.create(runId, DEFAULT_CRAWL_CONFIG, null);
    const snapshot: EngineSnapshot = {
      runId,
      config: DEFAULT_CRAWL_CONFIG,
      frontier: Array.from({ length: 500 }, (_, i) => ({
        videoId: id(20_000 + i),
        depth: 1,
        vpd: i + 100,
        parentVideoId: id(30_000),
        addedSeq: i,
      })),
      budgets: {
        videosScanned: initialSeen,
        channelFetches: 0,
        requestsTotal: 0,
        requestsClassA: 0,
        requestsClassB: 0,
      },
      sessionSeen: Array.from({ length: initialSeen }, (_, i) => id(i)),
      currentSeedId: id(30_000),
      currentDepth: 1,
    };
    const commit = createCardCheckpointPersister(storage);
    const initStart = performance.now();
    storage.runs.saveSnapshot(snapshot);
    const initialWriteMs = performance.now() - initStart;
    const times: number[] = [];
    for (let i = 0; i < samples + 10; i++) {
      if (i === 10) raw.pragma('wal_checkpoint(TRUNCATE)');
      const videoId = id(40_000 + i);
      snapshot.sessionSeen.push(videoId);
      snapshot.budgets.videosScanned++;
      const start = performance.now();
      commit(snapshot, [
        { type: 'video_skipped', videoId, stage: 'score', reason: 'below_threshold' },
      ]);
      if (i >= 10) times.push(performance.now() - start);
    }
    const startRestore = performance.now();
    const restored = storage.runs.loadSnapshot(runId);
    const restoreMs = performance.now() - startRestore;
    const expected = JSON.stringify(snapshot);
    if (JSON.stringify(restored) !== expected) throw new Error('Checkpoint roundtrip mismatch');
    if (storage.observations.listForRun(runId, samples + 10).length !== samples + 10) {
      throw new Error('Observation count mismatch');
    }
    const walBytes = statSync(`${path}-wal`).size;
    const startDrain = performance.now();
    raw.pragma('wal_checkpoint(TRUNCATE)');
    const drainMs = performance.now() - startDrain;
    console.log(
      JSON.stringify({
        fixture: 'production-checkpoint-transaction',
        initialSeen,
        mode,
        round,
        samples,
        initialWriteMs,
        restoreMs,
        p95Ms: p95(times),
        totalMs: times.reduce((sum, ms) => sum + ms, 0),
        walBytes,
        drainMs,
        databaseBytes: statSync(path).size,
        synchronous: raw.pragma('synchronous', { simple: true }),
        walAutocheckpoint: 0,
      }),
    );
  } finally {
    storage.close();
  }
}

try {
  for (const initialSeen of [100, 1000, 10000]) {
    await measure(initialSeen, false, 1);
    await measure(initialSeen, true, 1);
    await measure(initialSeen, true, 2);
    await measure(initialSeen, false, 2);
  }
  console.log('PASS: production checkpoint writer benchmark');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
