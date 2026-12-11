import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openReadOnlyDatabase } from '@hype/db';
import { buildResearchPack } from '../src/research-pack.js';
import { buildReviewPack } from '../src/review-pack.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const handle = openReadOnlyDatabase(process.env.HYPE_DB ?? resolve(root, 'data/hype.db'));
try {
  const review = buildReviewPack(buildResearchPack(handle.raw), Number(process.argv[2] ?? '12'));
  const directory = resolve(root, 'exports');
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, 'kanal-inceleme.json');
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(review, null, 2), 'utf8');
  renameSync(temp, path);
  console.log(JSON.stringify(review.scope, null, 2));
  console.log(path);
} finally {
  handle.close();
}
