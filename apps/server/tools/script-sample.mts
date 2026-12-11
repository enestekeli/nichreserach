import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openReadOnlyDatabase } from '@hype/db';
import { buildScriptSamplePlan } from '../src/script-sampling.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const dbPath = process.env.HYPE_DB ?? resolve(root, 'data/hype.db');
if (!existsSync(dbPath)) throw new Error(`Veritabani bulunamadi: ${dbPath}`);
const ids = process.argv.slice(2);
if (ids.some((id) => !/^UC[A-Za-z0-9_-]{22}$/.test(id))) {
  throw new Error('Usage: script:sample [channelId ...]');
}
const handle = openReadOnlyDatabase(dbPath);
try {
  const plan = handle.raw.transaction(() => buildScriptSamplePlan(handle.raw, ids))();
  const directory = resolve(root, 'exports');
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, 'senaryo-orneklem.json');
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(plan), 'utf8');
  renameSync(temp, path);
  console.log(JSON.stringify(plan.scope, null, 2));
  console.log(path);
} finally {
  handle.close();
}
