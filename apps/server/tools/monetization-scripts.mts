import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTranscriptStore } from '@hype/db';
import { authorizedCaptionRecords, withAuthorizedCaptions } from '../src/authorized-captions.js';
import { compareCaseHooks, parseControls } from '../src/case-hook-comparison.js';
import { buildCaseScriptReport, planCaseScripts } from '../src/case-script-research.js';
import { discoverHookPatterns } from '../src/hook-pattern-discovery.js';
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
const plan = planCaseScripts(
  readArray(
    existsSync(manifest)
      ? manifest
      : resolve(root, 'apps/server/data/case-script-videos.seed.json'),
  ),
  parsed.events,
  now,
);
const controls = parseControls(readArray(resolve(directory, 'control-script-videos.json')), now);
if (
  enqueue &&
  (parsed.invalidRows ||
    plan.invalidRows ||
    plan.conflictingRows ||
    controls.invalidRows ||
    controls.conflictingRows)
) {
  throw new Error('Repair invalid or conflicting case/video records before enqueueing.');
}

const imported = authorizedCaptionRecords(
  readArray(resolve(directory, 'authorized-captions.json')),
  now,
);
const store = enqueue || existsSync(dbPath) ? openTranscriptStore(dbPath) : null;
const records = withAuthorizedCaptions(imported, (id) => store?.records(id) ?? []);
try {
  let queued = 0;
  if (enqueue && store) {
    const jobs = new Set<string>();
    const comparison = compareCaseHooks(plan.videos, controls.videos, parsed.events, () => []);
    const matchedControlIds = new Set(
      comparison.pairs
        .filter((p) => p.kind === 'matched_control')
        .map((p) => JSON.stringify([p.rightVideoId, p.language])),
    );
    const candidates = [
      ...plan.videos.filter((v) => v.phase !== 'unknown' && v.phase !== 'boundary_day'),
      ...controls.videos.filter((v) =>
        matchedControlIds.has(JSON.stringify([v.videoId, v.language])),
      ),
    ];
    for (const video of candidates) {
      if (!video.authorized) continue;
      const key = JSON.stringify([video.videoId, video.language]);
      if (jobs.has(key) || imported.has(key)) continue;
      jobs.add(key);
      queued += store.enqueue(video.videoId, video.language);
      if (queued >= 30) break;
    }
  }
  const report = buildCaseScriptReport(plan, records, now);
  const comparison = compareCaseHooks(
    plan.videos,
    controls.videos,
    parsed.events,
    records,
  );
  const comparisonReport = {
    schema: 'hype-radar.case-hook-comparison.v1',
    createdAt: new Date(now).toISOString(),
    invalidControlRows: controls.invalidRows,
    conflictingControlRows: controls.conflictingRows,
    invalidCaseRows: parsed.invalidRows,
    ...comparison,
  };
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, 'case-script-research.json');
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(report, null, 2), 'utf8');
  renameSync(temp, path);
  const comparisonPath = resolve(directory, 'case-hook-comparison.json');
  const comparisonTemp = `${comparisonPath}.${process.pid}.tmp`;
  writeFileSync(comparisonTemp, JSON.stringify(comparisonReport, null, 2), 'utf8');
  renameSync(comparisonTemp, comparisonPath);
  const patterns = discoverHookPatterns(comparison.pairs);
  const patternsPath = resolve(directory, 'hook-patterns.json');
  const patternsTemp = `${patternsPath}.${process.pid}.tmp`;
  writeFileSync(
    patternsTemp,
    JSON.stringify({ ...patterns, createdAt: new Date(now).toISOString() }, null, 2),
    'utf8',
  );
  renameSync(patternsTemp, patternsPath);
  console.log(
    JSON.stringify({ ...report.scope, invalidCaseRows: parsed.invalidRows, queued }, null, 2),
  );
  console.log(path);
} finally {
  store?.close();
}
