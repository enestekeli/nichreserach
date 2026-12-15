import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTranscriptStore } from '@hype/db';
import { authorizedCaptionRecords, withAuthorizedCaptions } from '../src/authorized-captions.js';
import { compareCaseHooks, parseControls } from '../src/case-hook-comparison.js';
import { planCaseScripts, readCaseCues } from '../src/case-script-research.js';
import {
  cachedEmbeddings,
  createEmbeddingCache,
  localModelIdentity,
} from '../src/embedding-cache.js';
import { parseCaseEvents } from '../src/monetization-cases.js';
import {
  compareSemanticSamples,
  type EmbeddedSample,
  embedSample,
} from '../src/script-semantic.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const directory = resolve(root, 'exports', 'monetization');
const model = 'bge-m3';
const limit = Number(process.argv[2] ?? 20);
if (!Number.isInteger(limit) || limit < 1 || limit > 50 || process.argv.length > 3) {
  throw new Error('Usage: pnpm monetization:semantic [1-50]');
}

function readArray(path: string): unknown[] {
  if (!existsSync(path)) return [];
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(value)) throw new Error(`Invalid array: ${path}`);
  return value;
}

async function requestEmbeddings(texts: string[]): Promise<unknown> {
  const response = await fetch('http://127.0.0.1:11434/api/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input: texts, truncate: false }),
    signal: AbortSignal.timeout(120_000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`Local Ollama HTTP ${response.status}`);
  const result: unknown = await response.json();
  if (!result || typeof result !== 'object' || !('embeddings' in result)) {
    throw new Error('Ollama response missing embeddings');
  }
  return result.embeddings;
}

const cache = createEmbeddingCache(resolve(directory, 'embedding-cache.json'));
let modelIdentity: string | null = null;
async function embed(texts: string[]) {
  const identity = await localModelIdentity();
  if (modelIdentity !== null && identity !== modelIdentity) {
    throw new Error('Local model changed during analysis');
  }
  modelIdentity = identity;
  return cachedEmbeddings(texts, identity, cache, async (missing) => {
    const values = await requestEmbeddings(missing);
    if ((await localModelIdentity()) !== identity) {
      throw new Error('Local model changed during embedding');
    }
    return values;
  });
}

const now = Date.now();
const cases = parseCaseEvents(
  [
    ...readArray(resolve(root, 'apps/server/data/monetization-cases.seed.json')),
    ...readArray(resolve(directory, 'cases.json')),
  ],
  now,
);
const plan = planCaseScripts(
  readArray(
    existsSync(resolve(directory, 'case-script-videos.json'))
      ? resolve(directory, 'case-script-videos.json')
      : resolve(root, 'apps/server/data/case-script-videos.seed.json'),
  ),
  cases.events,
  now,
);
if (cases.invalidRows || plan.invalidRows || plan.conflictingRows) {
  throw new Error('Repair invalid or conflicting case records before semantic analysis.');
}
const controls = parseControls(readArray(resolve(directory, 'control-script-videos.json')), now);
if (controls.invalidRows || controls.conflictingRows) throw new Error('Invalid control manifest');
const matched = compareCaseHooks(plan.videos, controls.videos, cases.events, () => []);
const controlKeys = new Set(
  matched.pairs
    .filter((pair) => pair.kind === 'matched_control')
    .map((pair) => JSON.stringify([pair.rightVideoId, pair.language])),
);
const candidates = [
  ...plan.videos.filter((v) => v.phase !== 'unknown' && v.phase !== 'boundary_day'),
  ...controls.videos.filter((v) => controlKeys.has(JSON.stringify([v.videoId, v.language]))),
];
const imported = authorizedCaptionRecords(
  readArray(resolve(directory, 'authorized-captions.json')),
  now,
);
const dbPath = resolve(root, 'data/transcripts.db');
const store = existsSync(dbPath) ? openTranscriptStore(dbPath) : null;
const records = withAuthorizedCaptions(imported, (id) => store?.records(id) ?? []);
const embedded: EmbeddedSample[] = [];
const selected = new Set<string>();
const available = new Set<string>();
let missingCaptions = 0;
let failure: string | null = null;
try {
  for (const video of candidates) {
    if (!video.authorized) continue;
    const key = JSON.stringify([video.videoId, video.language]);
    if (available.has(key)) continue;
    available.add(key);
    const record = records(video.videoId).find((row) => row.language === video.language);
    const cues = readCaseCues(record, video.durationSec);
    if (!cues) {
      missingCaptions += 1;
      continue;
    }
    if (selected.size >= limit || failure) continue;
    selected.add(key);
    try {
      embedded.push(await embedSample({ ...video, cues }, embed));
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      process.exitCode = 1;
    }
  }
} finally {
  store?.close();
  cache.flush();
}
const report = {
  schema: 'hype-radar.case-semantic.v1',
  createdAt: new Date().toISOString(),
  model,
  modelIdentity,
  scope: {
    eligibleVideoLanguages: available.size,
    missingCaptions,
    selected: selected.size,
    unprocessedReady: available.size - missingCaptions - selected.size,
    failure,
    cache: cache.stats(),
    unresolvedCases: plan.unresolvedCases,
  },
  ...compareSemanticSamples(embedded),
};
mkdirSync(directory, { recursive: true });
const path = resolve(directory, 'case-semantic.json');
const temp = `${path}.${process.pid}.tmp`;
writeFileSync(temp, JSON.stringify(report, null, 2), 'utf8');
renameSync(temp, path);
console.log(
  JSON.stringify({ ...report.scope, comparedPairs: report.comparedPairs, path }, null, 2),
);
