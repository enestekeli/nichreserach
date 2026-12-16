import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import type { EngineSnapshot } from '@hype/core';
import { createStorage } from '@hype/db';
import { DEFAULT_CRAWL_CONFIG } from '@hype/shared';

const samples = Number(process.argv[2] ?? 100);
if (!Number.isSafeInteger(samples) || samples < 10 || samples > 300) {
  throw new Error('Sample count must be an integer between 10 and 300');
}

const id = (n: number): string =>
  createHash('sha256').update(String(n)).digest('base64url').slice(0, 11);
const p95 = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1] ?? 0;
const dir = mkdtempSync(join(tmpdir(), 'radar-paired-codec-'));

type Codec = 'json' | 'deflate' | 'incremental';

async function measure(initialSeen: number, codec: Codec, round: number) {
  const path = join(dir, `${initialSeen}-${codec}-${round}.db`);
  const storage = createStorage({ path, appVersion: 'paired-benchmark' });
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    const raw = storage.handle.raw;
    // Experiment only: measure WAL bytes without automatic checkpoint reuse.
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
    const write = raw.prepare('UPDATE runs SET frontier_snapshot_json = ? WHERE run_id = ?');
    // Disposable experiment schema; no production migration or format change.
    raw.exec('CREATE TABLE pilot_seen (position INTEGER PRIMARY KEY, video_id TEXT NOT NULL)');
    const appendSeen = raw.prepare('INSERT INTO pilot_seen (position, video_id) VALUES (?, ?)');
    if (codec === 'incremental') {
      raw.transaction(() => {
        for (const [position, videoId] of snapshot.sessionSeen.entries()) {
          appendSeen.run(position, videoId);
        }
      })();
    }
    let encodedBytes = 0;
    const commit = raw.transaction((videoId: string) => {
      const json = JSON.stringify(
        codec === 'incremental' ? { ...snapshot, sessionSeen: [] } : snapshot,
      );
      const value =
        codec === 'deflate'
          ? deflateRawSync(Buffer.from(json), { level: 1 }).toString('base64')
          : json;
      if (codec === 'incremental') appendSeen.run(snapshot.sessionSeen.length - 1, videoId);
      encodedBytes = Buffer.byteLength(value);
      storage.observations.recordImmediate({
        runId,
        videoId,
        stage: 'score',
        verdict: 'below_threshold',
        depth: 1,
      });
      if (write.run(value, runId).changes !== 1) throw new Error('Missing run');
    });
    const times: number[] = [];
    for (let i = 0; i < samples + 10; i++) {
      if (i === 10) raw.pragma('wal_checkpoint(TRUNCATE)');
      const videoId = id(40_000 + i);
      snapshot.sessionSeen.push(videoId);
      snapshot.budgets.videosScanned++;
      const start = performance.now();
      commit.immediate(videoId);
      if (i >= 10) times.push(performance.now() - start);
    }
    const row = raw
      .prepare('SELECT frontier_snapshot_json FROM runs WHERE run_id = ?')
      .get(runId) as {
      frontier_snapshot_json: string;
    };
    const expected = JSON.stringify(snapshot);
    let restored = row.frontier_snapshot_json;
    if (codec === 'deflate') {
      restored = inflateRawSync(Buffer.from(restored, 'base64'), {
        maxOutputLength: Buffer.byteLength(expected),
      }).toString('utf8');
    } else if (codec === 'incremental') {
      const saved = JSON.parse(restored) as EngineSnapshot;
      const rows = raw.prepare('SELECT video_id FROM pilot_seen ORDER BY position').all() as {
        video_id: string;
      }[];
      saved.sessionSeen = rows.map((item) => item.video_id);
      restored = JSON.stringify(saved);
    }
    if (restored !== expected) throw new Error('Checkpoint roundtrip mismatch');
    if (storage.observations.listForRun(runId, samples + 10).length !== samples + 10) {
      throw new Error('Observation count mismatch');
    }
    const walBytes = statSync(`${path}-wal`).size;
    const startDrain = performance.now();
    raw.pragma('wal_checkpoint(TRUNCATE)');
    const drainMs = performance.now() - startDrain;
    console.log(
      JSON.stringify({
        fixture: 'paired-checkpoint-transaction',
        initialSeen,
        codec,
        round,
        samples,
        synchronous: raw.pragma('synchronous', { simple: true }),
        walAutocheckpoint: 0,
        encodedBytes,
        rawBytes: Buffer.byteLength(expected),
        p95Ms: p95(times),
        totalMs: times.reduce((sum, ms) => sum + ms, 0),
        walBytes,
        drainMs,
        databaseBytes: statSync(path).size,
      }),
    );
  } finally {
    storage.close();
  }
}

try {
  for (const initialSeen of [100, 1000, 10000]) {
    await measure(initialSeen, 'json', 1);
    await measure(initialSeen, 'deflate', 1);
    await measure(initialSeen, 'incremental', 1);
    await measure(initialSeen, 'incremental', 2);
    await measure(initialSeen, 'deflate', 2);
    await measure(initialSeen, 'json', 2);
  }
  console.log('PASS: paired SQLite checkpoint codec benchmark');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
