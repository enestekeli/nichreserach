import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openReadOnlyDatabase } from '@hype/db';
import { buildResearchPack } from '../src/research-pack.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const directory = resolve(root, 'exports');
const dbPath = process.env.HYPE_DB ?? resolve(root, 'data/hype.db');
if (!existsSync(dbPath)) throw new Error(`Veritabani bulunamadi: ${dbPath}`);
const handle = openReadOnlyDatabase(dbPath);
try {
  const pack = buildResearchPack(handle.raw, directory);
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, 'llm-arastirma.json');
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(pack), 'utf8');
  renameSync(temp, path);
  console.log(`LLM research pack: ${pack.scope.includedChannels} channels`);
  console.log(`24h growth: ${pack.trackingSummary.channelsWithH24} channels`);
  console.log(`7d growth: ${pack.trackingSummary.channelsWithD7} channels`);
  console.log(`Measured discovery runs: ${pack.discovery.measuredRuns}`);
  console.log(path);
} finally {
  handle.close();
}
