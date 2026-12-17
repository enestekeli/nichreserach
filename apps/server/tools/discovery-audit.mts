import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openReadOnlyDatabase } from '@hype/db';
import { auditDiscovery } from '../src/discovery-audit.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const path = process.env.HYPE_DB ?? resolve(root, 'data/hype.db');
const days = Number(process.argv[2] ?? '3');
const asOf = process.argv[3];
const now = asOf === undefined ? Date.now() : Date.parse(asOf);
if (!Number.isFinite(now) || now > Date.now() || process.argv.length > 4) {
  throw new Error('Usage: pnpm research:audit [days] [as-of ISO timestamp, not in the future]');
}
const handle = openReadOnlyDatabase(path);
try {
  const report = handle.raw.transaction(() => auditDiscovery(handle.raw, now, days, Date.now()))();
  const directory = resolve(root, 'exports');
  mkdirSync(directory, { recursive: true });
  const stamp = report.createdAt.replace(/[:.]/g, '-');
  const output = resolve(directory, `kesif-denetimi-${stamp}.json`);
  const temp = `${output}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(report, null, 2), 'utf8');
  renameSync(temp, output);
  console.log(JSON.stringify(report, null, 2));
  console.log(output);
} finally {
  handle.close();
}
