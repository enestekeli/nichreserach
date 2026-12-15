import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMediaReview } from '../src/media-review.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const directory = resolve(root, 'exports', 'monetization');

function read(name: string): unknown {
  const path = resolve(directory, name);
  if (!existsSync(path)) return null;
  if (statSync(path).size > 16 * 1024 * 1024) throw new Error('Report exceeds 16 MiB');
  const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (data === null) throw new Error('Invalid report');
  return data;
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
mkdirSync(directory, { recursive: true });
const path = resolve(directory, 'media-review.json');
const temp = `${path}.${process.pid}.tmp`;
writeFileSync(
  temp,
  JSON.stringify({ ...report, createdAt: new Date(now).toISOString() }, null, 2),
  {
    encoding: 'utf8',
    flag: 'wx',
  },
);
renameSync(temp, path);
console.log(JSON.stringify({ candidatePairs: report.candidatePairs, path }));
