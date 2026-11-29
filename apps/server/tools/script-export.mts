import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTranscriptStore } from '@hype/db';
import { buildPackagingGallery } from '../src/packaging-signals.js';
import { buildScriptResearch } from '../src/script-research.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const directory = resolve(root, 'exports');
const planPath = resolve(directory, 'senaryo-orneklem.json');
const args = process.argv.slice(2);
const includeText = args.includes('--include-text');
const ids = args.filter((arg) => arg !== '--include-text');
if (ids.some((id) => !/^UC[A-Za-z0-9_-]{22}$/.test(id))) {
  throw new Error('Usage: script:export [channelId ...] [--include-text]');
}
if (!existsSync(planPath)) throw new Error('First run pnpm.cmd script:sample');
const input: unknown = JSON.parse(readFileSync(planPath, 'utf8'));
const dbPath = resolve(root, 'data/transcripts.db');
const store = existsSync(dbPath) ? openTranscriptStore(dbPath) : null;
try {
  const pack = buildScriptResearch(input, (id) => store?.records(id) ?? [], {
    includeText,
    channelIds: ids,
  });
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, 'llm-senaryo-arastirma.json');
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(pack), 'utf8');
  renameSync(temp, path);
  console.log(JSON.stringify(pack.scope, null, 2));
  console.log(path);
  const gallery = resolve(directory, 'senaryo-kapak-karsilastirma.html');
  const galleryTemp = `${gallery}.${process.pid}.tmp`;
  writeFileSync(galleryTemp, buildPackagingGallery(pack.channels), 'utf8');
  renameSync(galleryTemp, gallery);
  console.log(gallery);
} finally {
  store?.close();
}
