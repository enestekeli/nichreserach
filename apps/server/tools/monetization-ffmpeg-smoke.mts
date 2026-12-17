import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { cachedVideoFrames, createFrameCache } from '../src/frame-cache.js';

const directory = mkdtempSync(resolve(tmpdir(), 'hype-ffmpeg-smoke-'));
const video = resolve(directory, 'fixture.mp4');
const cachePath = resolve(directory, 'cache.json');
try {
  const generated = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-nostdin',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=64x36:rate=1',
      '-t',
      '480',
      '-c:v',
      'mpeg4',
      '-threads',
      '1',
      video,
    ],
    { timeout: 30_000, maxBuffer: 1024 * 1024, windowsHide: true },
  );
  if (generated.error || generated.status !== 0) {
    throw new Error(`FFmpeg fixture failed: ${generated.error ?? generated.stderr}`);
  }
  const cache = createFrameCache(cachePath);
  const start = performance.now();
  const first = await cachedVideoFrames(video, cache);
  const coldMs = performance.now() - start;
  assert.equal(first.durationSec, 480);
  assert.equal(first.frames.length, 16);
  assert.equal(first.cacheHit, false);
  assert.deepEqual(first.failedSlots, []);
  cache.flush();
  const reopened = createFrameCache(cachePath);
  const warmStart = performance.now();
  const second = await cachedVideoFrames(video, reopened);
  const warmMs = performance.now() - warmStart;
  assert.equal(second.cacheHit, true);
  assert.deepEqual(second.frames, first.frames);
  assert.equal(reopened.stats().hits, 1);
  console.log(JSON.stringify({ fixture: 'synthetic', frames: 16, coldMs, warmMs }));
  console.log('PASS: real FFmpeg extraction and persistent frame cache');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
