import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import type { EngineSnapshot } from '@hype/core';
import { createCardCheckpointPersister, createStorage } from '@hype/db';
import { DEFAULT_CRAWL_CONFIG } from '@hype/shared';

const samples = Number(process.argv[2] ?? 100);
if (!Number.isSafeInteger(samples) || samples < 10 || samples > 2000) {
  throw new Error('Sample count must be an integer between 10 and 2000');
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * p) - 1] ?? 0;
}

const dir = mkdtempSync(join(tmpdir(), 'radar-checkpoint-bench-'));
try {
  for (const seenCount of [100, 1000, 10000]) {
    const path = join(dir, `radar-${seenCount}.db`);
    const storage = createStorage({ path, appVersion: 'benchmark' });
    try {
      // Allow startup maintenance to finish before timing synchronous writes.
      await new Promise<void>((resolve) => setImmediate(resolve));
      const runId = `benchmark-${seenCount}`;
      const config = DEFAULT_CRAWL_CONFIG;
      storage.runs.create(runId, config, null);
      const commit = createCardCheckpointPersister(storage);
      const snapshot: EngineSnapshot = {
        runId,
        config,
        frontier: Array.from({ length: 500 }, (_, i) => ({
          videoId: `frontier-${i}`,
          depth: 1,
          vpd: 100 + i,
          parentVideoId: 'seed',
          addedSeq: i,
        })),
        budgets: {
          videosScanned: seenCount,
          channelFetches: 0,
          requestsTotal: 0,
          requestsClassA: 0,
          requestsClassB: 0,
        },
        sessionSeen: Array.from({ length: seenCount }, (_, i) => `seen-${i}`),
        currentSeedId: 'seed',
        currentDepth: 1,
      };
      const elapsed: number[] = [];
      const rssBefore = process.memoryUsage().rss;
      let sampledPeakRss = rssBefore;
      const warmup = 10;
      for (let i = 0; i < samples + warmup; i++) {
        const videoId = `fixture-${i}`;
        snapshot.sessionSeen.push(videoId);
        snapshot.budgets.videosScanned += 1;
        const start = performance.now();
        commit(snapshot, [
          { type: 'video_skipped', videoId, stage: 'score', reason: 'below_threshold' },
        ]);
        const ms = performance.now() - start;
        if (i >= warmup) elapsed.push(ms);
        sampledPeakRss = Math.max(sampledPeakRss, process.memoryUsage().rss);
      }
      const restored = storage.runs.loadSnapshot(runId);
      if (restored?.budgets.videosScanned !== seenCount + samples + warmup) {
        throw new Error('Restored scan count mismatch');
      }
      if (storage.observations.listForRun(runId, samples + warmup).length !== samples + warmup) {
        throw new Error('Observation count mismatch');
      }
      const walBytes = statSync(`${path}-wal`).size;
      // Independent codec experiment: never change the persisted checkpoint format here.
      const json = JSON.stringify(snapshot);
      const source = Buffer.from(json, 'utf8');
      const encodeMs: number[] = [];
      const decodeMs: number[] = [];
      let encodedBytes = 0;
      for (let i = 0; i < samples + warmup; i++) {
        const encodeStart = performance.now();
        const encoded = deflateRawSync(source, { level: 1 }).toString('base64');
        const encodeElapsed = performance.now() - encodeStart;
        const decodeStart = performance.now();
        const decoded = inflateRawSync(Buffer.from(encoded, 'base64'), {
          maxOutputLength: source.length,
        });
        const decodeElapsed = performance.now() - decodeStart;
        if (!decoded.equals(source)) throw new Error('Checkpoint codec roundtrip mismatch');
        encodedBytes = Buffer.byteLength(encoded);
        if (i >= warmup) {
          encodeMs.push(encodeElapsed);
          decodeMs.push(decodeElapsed);
        }
      }
      console.log(
        JSON.stringify({
          fixture: 'checkpoint-codec-experiment',
          initialSeen: seenCount,
          samples,
          rawBytes: source.length,
          encodedBytes,
          encodeMedianMs: percentile(encodeMs, 0.5),
          encodeP95Ms: percentile(encodeMs, 0.95),
          decodeMedianMs: percentile(decodeMs, 0.5),
          decodeP95Ms: percentile(decodeMs, 0.95),
        }),
      );
      console.log(
        JSON.stringify({
          fixture: 'synthetic-skip-and-checkpoint',
          initialSeen: seenCount,
          frontierSize: snapshot.frontier.length,
          samples,
          warmup,
          synchronous: storage.handle.raw.pragma('synchronous', { simple: true }),
          snapshotBytes: Buffer.byteLength(JSON.stringify(snapshot)),
          medianMs: percentile(elapsed, 0.5),
          p95Ms: percentile(elapsed, 0.95),
          maxMs: Math.max(...elapsed),
          sampledRssBeforeBytes: rssBefore,
          sampledPeakRssBytes: sampledPeakRss,
          databaseBytes: statSync(path).size,
          walBytes,
        }),
      );
    } finally {
      storage.close();
    }
  }
  console.log('PASS: synthetic SQLite card checkpoint benchmark');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
