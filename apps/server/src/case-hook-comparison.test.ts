import type { TranscriptRecord } from '@hype/db';
import { describe, expect, it } from 'vitest';
import { type ControlVideo, compareCaseHooks, parseControls } from './case-hook-comparison.js';
import { planCaseScripts } from './case-script-research.js';
import type { CaseEvent } from './monetization-cases.js';

const now = Date.parse('2026-12-15T12:00:00Z');
const owner = 'UCabcdefghijklmnopqrstuv';
const event: CaseEvent = {
  caseId: 'case-1',
  channelId: owner,
  channelName: 'Example',
  niche: 'history',
  event: 'suspended',
  eventDate: '2026-12-05',
  sourceType: 'creator_report',
  sourceUrl: 'https://example.com/case',
  reason: 'unknown',
};
const video = {
  caseId: event.caseId,
  channelId: owner,
  videoId: 'abcdefghijk',
  language: 'en',
  publishedDate: '2026-12-01',
  durationSec: 1800,
  sourceUrl: 'https://example.com/video',
  authorized: true,
};
const restored: CaseEvent = { ...event, event: 'restored', eventDate: '2026-12-10' };
const control: ControlVideo = {
  channelId: 'UC1234567890123456789012',
  videoId: 'abcdefghij2',
  language: 'en',
  niche: 'history',
  publishedDate: '2026-12-02',
  durationSec: 1700,
  authorized: true,
  sourceUrl: 'https://example.com/control',
  activeEvidence: {
    kind: 'owner_studio',
    observedDate: '2026-12-03',
    sourceUrl: 'https://example.com/evidence',
  },
};

function record(id: string): TranscriptRecord {
  return {
    videoId: id,
    language: 'en',
    state: 'ready',
    source: 'test',
    error: null,
    updatedAt: now,
    segmentsJson: JSON.stringify([
      { startMs: 0, endMs: 5000, text: 'Did you know?' },
      { startMs: 5000, endMs: 10_000, text: 'Another example' },
      { startMs: 29_000, endMs: 31_000, text: 'Next detail' },
    ]),
  };
}

describe('matched hook comparison', () => {
  it('matches same-niche controls and post-restoration videos independently', () => {
    const events = [event, restored];
    const plan = planCaseScripts(
      [video, { ...video, videoId: 'abcdefghij3', publishedDate: '2026-12-11' }],
      events,
      now,
    );
    const report = compareCaseHooks(plan.videos, [control], events, (id) => [record(id)]);
    expect(report.pairs.map((p) => p.kind)).toEqual([
      'matched_control',
      'before_after_restoration',
    ]);
    expect(report.pairsWithMeasuredHook30).toBe(2);
    expect(report.pairs[0]?.windows[1]?.wordCountDelta).toBe(0);
    expect(report.pairs[0]?.windows[2]?.wordCountDelta).toBeNull();
    expect(report.independentlyVerified).toBe(false);
  });

  it('rejects controls without contemporaneous direct evidence', () => {
    const result = parseControls(
      [
        control,
        { ...control, activeEvidence: { ...control.activeEvidence, kind: 'ads_seen' } },
        {
          ...control,
          activeEvidence: { ...control.activeEvidence, observedDate: '2026-11-01' },
        },
      ],
      now,
    );
    expect(result.videos).toHaveLength(1);
    expect(result.invalidRows).toBe(2);
  });

  it('does not use case channels, mismatched languages, or different niches as controls', () => {
    const plan = planCaseScripts([video], [event], now);
    const report = compareCaseHooks(
      plan.videos,
      [
        { ...control, channelId: owner },
        { ...control, language: 'es' },
        { ...control, niche: 'engineering' },
      ],
      [event],
      () => [],
    );
    expect(report.unmatchedControl).toBe(1);
    expect(report.pairs).toEqual([]);
  });

  it('does not reuse a control video or turn missing captions into zero differences', () => {
    const plan = planCaseScripts([video, { ...video, videoId: 'abcdefghij4' }], [event], now);
    const report = compareCaseHooks(plan.videos, [control], [event], () => []);
    expect(report.pairs).toHaveLength(1);
    expect(report.unmatchedControl).toBe(1);
    expect(report.pairs[0]?.windows.every((w) => w.wordCountDelta === null)).toBe(true);
  });
});

it('maximizes matched controls when the closest match would strand another video', () => {
  const plan = planCaseScripts(
    [
      { ...video, durationSec: 1800 },
      { ...video, videoId: 'abcdefghij4', durationSec: 1400 },
    ],
    [event],
    now,
  );
  const alternatives = [
    { ...control, durationSec: 1700 },
    { ...control, videoId: 'abcdefghij5', durationSec: 2200 },
  ];
  const report = compareCaseHooks(plan.videos, alternatives, [event], () => []);
  expect(report.unmatchedControl).toBe(0);
  expect(
    Object.fromEntries(report.pairs.map((pair) => [pair.leftVideoId, pair.rightVideoId])),
  ).toEqual({
    abcdefghijk: 'abcdefghij5',
    abcdefghij4: 'abcdefghij2',
  });
});
