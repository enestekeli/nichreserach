import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reviewDraft } from '../src/draft-review.js';

const [draftPath, archivePath, ...extra] = process.argv.slice(2);
if (!draftPath || extra.length) {
  throw new Error('Usage: pnpm monetization:preflight <draft.json> [own-archive.json]');
}
function readJson(path: string): unknown {
  const input = readFileSync(resolve(path), 'utf8');
  if (Buffer.byteLength(input) > 8 * 1024 * 1024) {
    throw new Error('Input exceeds the 8 MiB limit');
  }
  return JSON.parse(input);
}

const report = reviewDraft(readJson(draftPath), archivePath ? readJson(archivePath) : []);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const directory = resolve(root, 'exports', 'monetization', 'draft-reviews');
mkdirSync(directory, { recursive: true });
const output = resolve(directory, `${report.draftId}.json`);
const temporary = `${output}.${process.pid}.tmp`;
try {
  if (existsSync(temporary)) throw new Error('Temporary review file already exists');
  writeFileSync(
    temporary,
    JSON.stringify({ ...report, createdAt: new Date().toISOString() }, null, 2),
    { encoding: 'utf8', flag: 'wx' },
  );
  renameSync(temporary, output);
} finally {
  rmSync(temporary, { force: true });
}
console.log(
  JSON.stringify({ draftId: report.draftId, findings: report.findings, output }, null, 2),
);
