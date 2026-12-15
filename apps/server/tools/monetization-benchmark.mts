import { availableParallelism, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { benchmarkMedia } from '../src/media-benchmark.js';
import { buildMediaReview } from '../src/media-review.js';
import {
  monetizationDirectory,
  readOptionalResearchJson,
  writeResearchJson,
} from '../src/research-io.js';
import { acquireResearchStage } from '../src/research-stage.js';

acquireResearchStage('benchmark');
const directory = monetizationDirectory();
function read(name: string, fallback: unknown = null): unknown {
  return readOptionalResearchJson(resolve(directory, name), fallback);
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
const path = resolve(directory, 'media-benchmark.json');
writeResearchJson(path, report);
console.log(JSON.stringify(report, null, 2));
