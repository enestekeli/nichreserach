import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTranscriptStore } from '@hype/db';
import { buildCaseScriptReport, planCaseScripts } from '../src/case-script-research.js';
import { parseCaseEvents } from '../src/monetization-cases.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const directory = resolve(root, 'exports', 'monetization');
const manifest = resolve(directory, 'case-script-videos.json');
const dbPath = resolve(root, 'data/transcripts.db');
const args = process.argv.slice(2);
const enqueue = args.includes('--enqueue');
if (args.some((arg) => !['--enqueue', '--authorized'].includes(arg))) {
  throw new Error('Usage: pnpm monetization:scripts [--enqueue --authorized]');
}
if (enqueue && !args.includes('--authorized')) {
  throw new Error('Enqueue requires explicit authorization for the selected caption sources.');
}

function readArray(path: string): unknown[] {
  if (!existsSync(path)) return [];
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(value)) throw new Error(`Invalid array: ${path}`);
  return value;
}

const now = Date.now();
const parsed = parseCaseEvents(
  [
    ...readArray(resolve(root, 'apps/server/data/monetization-cases.seed.json')),
    ...readArray(resolve(directory, 'cases.json')),
  ],
  now,
);
const plan = planCaseScripts(readArray(manifest), parsed.events, now);
if (enqueue && (parsed.invalidRows || plan.invalidRows || plan.conflictingRows)) {
  throw new Error('Repair invalid or conflicting case/video records before enqueueing.');
}

const store = enqueue || existsSync(dbPath) ? openTranscriptStore(dbPath) : null;
try {
  let queued = 0;
  if (enqueue && store) {
    const jobs = new Set<string>();
    for (const video of plan.videos) {
      if (!video.authorized || video.phase === 'unknown' || video.phase === 'boundary_day') {
        continue;
      }
      const key = JSON.stringify([video.videoId, video.language]);
      if (jobs.has(key)) continue;
      jobs.add(key);
      queued += store.enqueue(video.videoId, video.language);
      if (queued >= 30) break;
    }
  }
  const report = buildCaseScriptReport(plan, (id) => store?.records(id) ?? [], now);
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, 'case-script-research.json');
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(report, null, 2), 'utf8');
  renameSync(temp, path);
  console.log(
    JSON.stringify({ ...report.scope, invalidCaseRows: parsed.invalidRows, queued }, null, 2),
  );
  console.log(path);
} finally {
  store?.close();
}
