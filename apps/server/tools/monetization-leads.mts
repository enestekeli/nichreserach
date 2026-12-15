import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCaseEvents } from '../src/monetization-cases.js';
import {
  parseCaseLeads,
  parseGdeltArticles,
  pendingCaseLeads,
} from '../src/monetization-leads.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const directory = resolve(root, 'exports', 'monetization');
const path = resolve(directory, 'case-leads.json');
const lock = resolve(directory, 'case-leads.lock');
const seed = resolve(root, 'apps/server/data/monetization-leads.seed.json');
const args = process.argv.slice(2);
const collect = args.includes('--collect');
if (args.some((arg) => arg !== '--collect')) {
  throw new Error('Usage: pnpm monetization:leads [--collect]');
}

function readArray(file: string): unknown[] {
  if (!existsSync(file)) return [];
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(value)) throw new Error(`Invalid array: ${file}`);
  return value;
}

function loadLeads(now: number) {
  const result = parseCaseLeads([...readArray(seed), ...readArray(path)], now);
  if (result.invalidRows) throw new Error('Invalid existing lead records; repair before collecting.');
  return result.leads;
}

function showQueue(): void {
  const now = Date.now();
  const cases = parseCaseEvents(
    [
      ...readArray(resolve(root, 'apps/server/data/monetization-cases.seed.json')),
      ...readArray(resolve(directory, 'cases.json')),
    ],
    now,
  );
  const dismissed = readArray(resolve(directory, 'dismissed-lead-urls.json'));
  const reviewed = new Set(cases.events.map((event) => event.sourceUrl));
  for (const item of dismissed) {
    if (typeof item !== 'string' || !item.startsWith('https://')) {
      throw new Error('Invalid dismissed lead URL');
    }
    reviewed.add(item);
  }
  console.log(JSON.stringify(pendingCaseLeads(loadLeads(now), reviewed), null, 2));
}

async function collectLeads(): Promise<void> {
  mkdirSync(directory, { recursive: true });
  mkdirSync(lock);
  const temp = `${path}.${process.pid}.tmp`;
  try {
    const existing = loadLeads(Date.now());
    const endpoint = new URL('https://api.gdeltproject.org/api/v2/doc/doc');
    endpoint.search = new URLSearchParams({
      query: 'YouTube (demonetization OR demonetized OR demonetised OR "monetization suspended")',
      mode: 'artlist',
      format: 'json',
      timespan: '30d',
      maxrecords: '100',
      sort: 'DateDesc',
    }).toString();
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`GDELT HTTP ${response.status}; no retry this run`);
    const now = Date.now();
    const found = parseGdeltArticles(await response.json(), now);
    const merged = parseCaseLeads([...existing, ...found.leads], now);
    writeFileSync(temp, JSON.stringify(merged.leads, null, 2), 'utf8');
    renameSync(temp, path);
    console.log(
      JSON.stringify({
        discovered: found.leads.length,
        newLeads: merged.leads.length - existing.length,
        invalidArticles: found.invalidRows,
        stored: merged.leads.length,
        path,
      }),
    );
  } finally {
    rmSync(temp, { force: true });
    rmSync(lock, { recursive: true, force: true });
  }
}

if (collect) await collectLeads();
else showQueue();
