import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseCaseLeads, parseGdeltArticles, pendingCaseLeads } from '../src/monetization-leads.js';
import { monetizationDirectory, researchRoot } from '../src/research-io.js';
import { acquireResearchStage } from '../src/research-stage.js';

const root = researchRoot;
const directory = monetizationDirectory();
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
  if (result.invalidRows)
    throw new Error('Invalid existing lead records; repair before collecting.');
  return result.leads;
}

function showQueue(): void {
  const now = Date.now();
  // A single article can contain many cases; importing one case does not finish its review.
  const dismissed = readArray(resolve(directory, 'reviewed-lead-urls.json'));
  const reviewed = new Set<string>();
  for (const item of dismissed) {
    if (typeof item !== 'string' || !URL.canParse(item) || new URL(item).protocol !== 'https:') {
      throw new Error('Invalid reviewed lead URL');
    }
    reviewed.add(item);
  }
  console.log(JSON.stringify(pendingCaseLeads(loadLeads(now), reviewed), null, 2));
}

async function collectLeads(): Promise<void> {
  const admission = acquireResearchStage('leads');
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
    admission.reserve('public_request');
    const response = await fetch(endpoint, {
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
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
