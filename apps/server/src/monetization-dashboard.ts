import { resolve } from 'node:path';
import { z } from 'zod';
import { compareCaseHooks, parseControls } from './case-hook-comparison.js';
import { buildCaseReadiness } from './case-readiness.js';
import { planCaseScripts } from './case-script-research.js';
import { parseCaseEvents, summarizeCases } from './monetization-cases.js';
import { readResearchJson } from './research-io.js';
import { buildSourceReview } from './source-review.js';

const REPORTS = [
  ['case-script-research', 'Senaryo kapsamı', 'hype-radar.case-script-research.v1'],
  ['case-hook-comparison', 'Hook karşılaştırmaları', 'hype-radar.case-hook-comparison.v1'],
  ['hook-patterns', 'Hook kalıpları', 'hype-radar.hook-patterns.v1'],
  ['case-semantic', 'Anlamsal karşılaştırma', 'hype-radar.case-semantic.v1'],
  ['visual-fingerprints', 'Thumbnail analizi', 'hype-radar.visual-fingerprints.v1'],
  ['video-frame-research', 'Video kareleri', 'hype-radar.video-frame-research.v1'],
  ['media-review', 'Birleşik görsel ve senaryo analizi', 'hype-radar.media-review.v1'],
  ['media-benchmark', 'Doğruluk ve yerel benchmark', 'hype-radar.media-benchmark.v1'],
] as const;

function localArray(directory: string | undefined, name: string, fallback: unknown[]) {
  if (!directory) return { rows: fallback, invalid: false };
  try {
    const rows = readResearchJson(resolve(directory, 'monetization', name));
    if (!Array.isArray(rows)) throw new Error('Invalid array');
    return { rows: rows as unknown[], invalid: false };
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    return { rows: missing ? fallback : [], invalid: !missing };
  }
}

function seed(name: string): unknown[] {
  return z.array(z.unknown()).parse(readResearchJson(new URL(`../data/${name}`, import.meta.url)));
}

export function readMonetizationReport(directory: string | undefined, id: string, now: number) {
  const descriptor = REPORTS.find((row) => row[0] === id);
  if (!descriptor || !directory) return { state: 'missing' as const, data: null };
  try {
    const value = readResearchJson(resolve(directory, 'monetization', `${descriptor[0]}.json`));
    const data = z
      .object({ schema: z.literal(descriptor[2]), createdAt: z.iso.datetime() })
      .passthrough()
      .parse(value);
    if (Date.parse(data.createdAt) > now) throw new Error('Future report');
    return { state: 'loaded' as const, data };
  } catch (error) {
    return {
      state: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'invalid',
      data: null,
    } as const;
  }
}

export function buildMonetizationDashboard(directory: string | undefined, now = Date.now()) {
  const local = localArray(directory, 'cases.json', []);
  const parsed = parseCaseEvents([...seed('monetization-cases.seed.json'), ...local.rows], now);
  const summary = summarizeCases(parsed.events);
  const manifest = localArray(
    directory,
    'case-script-videos.json',
    seed('case-script-videos.seed.json'),
  );
  const control = localArray(directory, 'control-script-videos.json', []);
  const plan = planCaseScripts(manifest.rows, parsed.events, now);
  const controls = parseControls(control.rows, now);
  const matched = compareCaseHooks(plan.videos, controls.videos, parsed.events, () => []);
  const sourceReviews = localArray(directory, 'case-source-reviews.json', []);
  const sourceReview = buildSourceReview(
    parsed.events,
    [...seed('case-source-reviews.seed.json'), ...sourceReviews.rows],
    now,
  );
  const reports = REPORTS.map(([id, title]) => {
    const report = readMonetizationReport(directory, id, now);
    return {
      id,
      title,
      state: report.state,
      createdAt: report.data?.createdAt ?? null,
    };
  });
  return {
    createdAt: new Date(now).toISOString(),
    cases: summary.cases,
    readiness: buildCaseReadiness(summary.cases, plan.videos, matched.pairs),
    sourceReview,
    counts: {
      cases: summary.caseCount,
      events: summary.eventCount,
      linkedCases: summary.resolvedChannelIds,
      videoCandidates: plan.videos.length,
      authorizedVideos: plan.videos.filter((row) => row.authorized).length,
      controlCandidates: controls.videos.length,
      plannedPairs: matched.pairs.length,
      invalidInputs:
        parsed.invalidRows +
        plan.invalidRows +
        plan.conflictingRows +
        controls.invalidRows +
        controls.conflictingRows +
        Number(local.invalid) +
        Number(manifest.invalid) +
        Number(control.invalid) +
        Number(sourceReviews.invalid) +
        sourceReview.invalidRows,
    },
    reports,
    caveat: 'Bildirilmiş vakalar ve yerel raporlar; güncel YPP durumu veya risk oranı değildir.',
  };
}
