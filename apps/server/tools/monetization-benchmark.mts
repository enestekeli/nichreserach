import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, totalmem } from 'node:os';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { benchmarkMedia } from '../src/media-benchmark.js';
import { buildMediaReview } from '../src/media-review.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const directory = resolve(root, 'exports', 'monetization');
function read(name: string, fallback: unknown): unknown {
  const path = resolve(directory, name);
  if (!existsSync(path)) return fallback;
  if (statSync(path).size > 16 * 1024 * 1024) throw new Error('Report exceeds 16 MiB');
  return JSON.parse(readFileSync(path, 'utf8'));
}
const now = Date.now();
const readStart = performance.now();
const input = {
  thumbnails: read('visual-fingerprints.json', null),
  frames: read('video-frame-research.json', null),
  semantic: read('case-semantic.json', null),
};
const labels = read('media-benchmark-labels.json', []);
const inputReadMs = performance.now() - readStart;
const result = benchmarkMedia({ ...input, labels }, now);
const durations: number[] = [];
const available = Object.values(input).some((value) => value !== null);
if (available) {
  buildMediaReview(input, now);
  for (let i = 0; i < 10; i++) {
    const start = performance.now();
    buildMediaReview(input, now);
    durations.push(performance.now() - start);
  }
}
durations.sort((a, b) => a - b);
const report = {
  ...result,
  createdAt: new Date(now).toISOString(),
  performance: {
    scope: 'local_report_aggregation_only',
    logicalWorkers: availableParallelism(),
    systemMemoryBytes: totalmem(),
    inputReadMs,
    iterations: durations.length,
    medianMs: durations.length ? ((durations[4] ?? 0) + (durations[5] ?? 0)) / 2 : null,
    p95Ms: durations.at(-1) ?? null,
    rssBytes: process.memoryUsage().rss,
  },
};
mkdirSync(directory, { recursive: true });
const path = resolve(directory, 'media-benchmark.json');
const temp = `${path}.${process.pid}.tmp`;
writeFileSync(temp, JSON.stringify(report, null, 2), { encoding: 'utf8', flag: 'wx' });
renameSync(temp, path);
console.log(JSON.stringify(report, null, 2));
