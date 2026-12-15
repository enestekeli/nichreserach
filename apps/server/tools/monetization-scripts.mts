import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { openTranscriptStore } from '@hype/db';
import { authorizedCaptionRecords, withAuthorizedCaptions } from '../src/authorized-captions.js';
import { compareCaseHooks, parseControls } from '../src/case-hook-comparison.js';
import { buildCaseScriptReport, planCaseScripts } from '../src/case-script-research.js';
import { discoverHookPatterns } from '../src/hook-pattern-discovery.js';
import { parseCaseEvents } from '../src/monetization-cases.js';
import {
  monetizationDirectory,
  readResearchArray,
  researchRoot,
  researchTranscriptsDb,
  writeResearchJson,
} from '../src/research-io.js';
import { acquireResearchStage } from '../src/research-stage.js';

const root = researchRoot;
const directory = monetizationDirectory();
const manifest = resolve(directory, 'case-script-videos.json');
const dbPath = researchTranscriptsDb();
const args = process.argv.slice(2);
const enqueue = args.includes('--enqueue');
if (args.some((arg) => !['--enqueue', '--authorized'].includes(arg))) {
  throw new Error('Usage: pnpm monetization:scripts [--enqueue --authorized]');
}
if (enqueue && !args.includes('--authorized')) {
  throw new Error('Enqueue requires explicit authorization for the selected caption sources.');
}

acquireResearchStage('scripts');
const now = Date.now();
const parsed = parseCaseEvents(
  [
    ...readResearchArray(resolve(root, 'apps/server/data/monetization-cases.seed.json')),
    ...readResearchArray(resolve(directory, 'cases.json')),
  ],
  now,
);
const plan = planCaseScripts(
  readResearchArray(
    existsSync(manifest)
      ? manifest
      : resolve(root, 'apps/server/data/case-script-videos.seed.json'),
  ),
  parsed.events,
  now,
);
const controls = parseControls(
  readResearchArray(resolve(directory, 'control-script-videos.json')),
  now,
);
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
  readResearchArray(resolve(directory, 'authorized-captions.json')),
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
  const comparison = compareCaseHooks(plan.videos, controls.videos, parsed.events, records);
  const comparisonReport = {
    schema: 'hype-radar.case-hook-comparison.v1',
    createdAt: new Date(now).toISOString(),
    invalidControlRows: controls.invalidRows,
    conflictingControlRows: controls.conflictingRows,
    invalidCaseRows: parsed.invalidRows,
    ...comparison,
  };
  const path = resolve(directory, 'case-script-research.json');
  writeResearchJson(path, report);
  const comparisonPath = resolve(directory, 'case-hook-comparison.json');
  writeResearchJson(comparisonPath, comparisonReport);
  const patterns = discoverHookPatterns(comparison.pairs);
  const patternsPath = resolve(directory, 'hook-patterns.json');
  writeResearchJson(patternsPath, { ...patterns, createdAt: new Date(now).toISOString() });
  console.log(
    JSON.stringify({ ...report.scope, invalidCaseRows: parsed.invalidRows, queued }, null, 2),
  );
  console.log(path);
} finally {
  store?.close();
}
