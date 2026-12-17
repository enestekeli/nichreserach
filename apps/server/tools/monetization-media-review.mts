import { resolve } from 'node:path';
import { buildMediaReview } from '../src/media-review.js';
import {
  monetizationDirectory,
  readOptionalResearchJson,
  writeResearchJson,
} from '../src/research-io.js';
import { acquireResearchStage } from '../src/research-stage.js';

acquireResearchStage('media-review');
const directory = monetizationDirectory();

function read(name: string, fallback: unknown = null): unknown {
  return readOptionalResearchJson(resolve(directory, name), fallback);
}

const now = Date.now();
const report = buildMediaReview(
  {
    thumbnails: read('visual-fingerprints.json'),
    frames: read('video-frame-research.json'),
    semantic: read('case-semantic.json'),
  },
  now,
);
const path = resolve(directory, 'media-review.json');
writeResearchJson(path, { ...report, createdAt: new Date(now).toISOString() });
console.log(JSON.stringify({ candidatePairs: report.candidatePairs, path }));
