import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { openResearchGate, openResearchQueue } from '@hype/db';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { readResearchJson, researchRoot, writeResearchJson } from '../src/research-io.js';

const workspace = mkdtempSync(resolve(tmpdir(), 'hype-research-smoke-'));
const exportsDir = resolve(workspace, 'exports');
const directory = resolve(exportsDir, 'monetization');
const env = {
  ...process.env,
  HYPE_RESEARCH_EXPORTS_DIR: exportsDir,
  HYPE_RESEARCH_TRANSCRIPTS_DB: resolve(workspace, 'transcripts.db'),
  HYPE_TRACKING_ENABLED: '0',
};

function run(name: string, args: string[] = []) {
  const path = resolve(researchRoot, 'apps/server/tools', `monetization-${name}.mts`);
  const result = spawnSync(process.execPath, ['--import', 'tsx', path, ...args], {
    cwd: researchRoot,
    env,
    timeout: 60_000,
    maxBuffer: 4 * 1024 * 1024,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`${name} failed: ${result.error ?? result.stderr}`);
  }
  console.log(`OK: ${name}`);
}

try {
  // Empty local manifest overrides seed samples. No captions or model calls are needed.
  const emptyManifest = resolve(directory, 'case-script-videos.json');
  writeResearchJson(emptyManifest, []);
  writeResearchJson(resolve(directory, 'control-script-videos.json'), []);
  writeResearchJson(resolve(directory, 'authorized-captions.json'), []);
  const gate = openResearchGate(resolve(directory, 'research-gate.db'));
  try {
    const token = gate.acquire('smoke');
    assert.ok(token);
    assert.throws(() => run('scripts'), /Research worker busy/);
    assert.equal(gate.release(token), true);
  } finally {
    gate.close();
  }
  run('scripts');
  run('semantic');
  run('frames', [emptyManifest]);
  run('media-review');
  run('benchmark');

  // Owned synthetic image fixtures; no external media, credentials or network calls.
  const images = ['ascending.png', 'descending.png'];
  for (const [index, name] of images.entries()) {
    const pixels = Buffer.alloc(72);
    for (let i = 0; i < pixels.length; i++) {
      const x = i % 9;
      pixels[i] = (index === 0 ? x : 8 - x) * 25;
    }
    await sharp(pixels, { raw: { width: 9, height: 8, channels: 1 } })
      .png()
      .toFile(resolve(directory, name));
  }
  const ids = ['abcdefghijk', 'abcdefghij2', 'abcdefghij3'];
  const capturedAt = new Date().toISOString();
  const manifest = resolve(directory, 'smoke-images.json');
  writeResearchJson(
    manifest,
    ids.map((videoId, i) => ({
      channelId: 'UCabcdefghijklmnopqrstuv',
      videoId,
      language: 'en',
      file: i === 2 ? images[1] : images[0],
      authorized: true,
      capturedAt,
    })),
  );
  run('visual', [manifest]);
  run('visual', [manifest]);
  const visual = readResearchJson(resolve(directory, 'visual-fingerprints.json')) as {
    scope: { measured: number; cache: { hits: number } };
    candidatePairs: number;
  };
  assert.equal(visual.scope.measured, 3);
  assert.equal(visual.scope.cache.hits, 3);
  assert.equal(visual.candidatePairs, 1);
  writeResearchJson(
    resolve(directory, 'media-benchmark-labels.json'),
    [1, 2].map((i) => ({
      leftVideoId: ids[0],
      rightVideoId: ids[i],
      modality: 'thumbnail',
      label: i === 1 ? 'similar' : 'different',
      reviewedAt: capturedAt,
      evidenceUrl: 'https://example.com/synthetic-smoke-fixture',
    })),
  );
  run('media-review');
  run('benchmark');
  const benchmark = readResearchJson(resolve(directory, 'media-benchmark.json')) as {
    thumbnailThresholds: { tp: number; tn: number; fp: number; fn: number }[];
  };
  for (const row of benchmark.thumbnailThresholds) {
    assert.equal(row.tp, 1);
    assert.equal(row.tn, 1);
    assert.equal(row.fp, 0);
    assert.equal(row.fn, 0);
  }

  const draft = resolve(directory, 'smoke-draft.json');
  writeResearchJson(draft, {
    id: 'smoke',
    title: 'Synthetic research fixture',
    language: 'en',
    script: 'This is an original synthetic smoke test draft.',
    sources: [],
  });
  run('preflight', [draft]);

  // Verify a persisted pipeline through independent worker processes.
  run('queue', ['pipeline']);
  run('queue', ['run', '1']);
  run('queue', ['run', '2']);
  const queue = openResearchQueue(resolve(directory, 'research-jobs.db'));
  try {
    const jobs = queue.list();
    assert.equal(jobs.length, 3);
    assert.ok(jobs.every((job) => job.state === 'succeeded' && job.attempts === 1));
  } finally {
    queue.close();
  }

  // Test the actual HTTP integration with a disposable database.
  const previousTracking = process.env.HYPE_TRACKING_ENABLED;
  process.env.HYPE_TRACKING_ENABLED = '0';
  try {
    const { app } = await createApp({
      dbPath: resolve(workspace, 'radar.db'),
      exportsDir,
      logger: false,
    });
    try {
      const status = await app.inject({ method: 'GET', url: '/api/research/monetization' });
      assert.equal(status.statusCode, 200);
      const data = status.json() as { reports: { state: string }[] };
      assert.equal(data.reports.length, 8);
      assert.ok(data.reports.every((report) => report.state === 'loaded'));
      const report = await app.inject({
        method: 'GET',
        url: '/api/research/monetization/report/media-benchmark',
      });
      assert.equal(report.statusCode, 200);
      const jobs = await app.inject({ method: 'GET', url: '/api/research/jobs' });
      assert.equal(jobs.statusCode, 200);
      assert.ok(!jobs.body.includes('"token"'));
      const forbidden = await app.inject({
        method: 'POST',
        url: '/api/research/jobs',
        payload: { action: 'pipeline' },
      });
      assert.equal(forbidden.statusCode, 403);
      const enqueue = await app.inject({
        method: 'POST',
        url: '/api/research/jobs',
        headers: { 'x-hype-local-command': '1' },
        payload: { action: 'enqueue', kind: 'semantic' },
      });
      assert.equal(enqueue.statusCode, 201);
      const { ids: queuedIds } = enqueue.json() as { ids: string[] };
      const cancel = await app.inject({
        method: 'POST',
        url: '/api/research/jobs',
        headers: { 'x-hype-local-command': '1' },
        payload: { action: 'cancel', id: queuedIds[0] },
      });
      assert.equal(cancel.statusCode, 200);
      const denied = await app.inject({
        method: 'GET',
        url: '/api/research/monetization/report/authorized-captions',
      });
      assert.equal(denied.statusCode, 404);
    } finally {
      await app.close();
    }
  } finally {
    if (previousTracking === undefined) delete process.env.HYPE_TRACKING_ENABLED;
    else process.env.HYPE_TRACKING_ENABLED = previousTracking;
  }
  console.log('PASS: isolated offline research pipeline and HTTP integration');
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
