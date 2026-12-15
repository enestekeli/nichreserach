import type { TranscriptRecord } from '@hype/db';
import { describe, expect, it } from 'vitest';
import {
  buildCaseScriptReport,
  type CaseScriptVideo,
  hookPhraseHints,
  hookWindows,
  planCaseScripts,
} from './case-script-research.js';
import type { CaseEvent } from './monetization-cases.js';

const now = Date.parse('2026-12-15T12:00:00Z');
const channelId = 'UCabcdefghijklmnopqrstuv';
const event: CaseEvent = {
  caseId: 'example-1',
  channelName: 'Example',
  channelId,
  niche: 'history',
  event: 'suspended',
  eventDate: '2026-12-05',
  sourceType: 'creator_report',
  sourceUrl: 'https://example.com/case',
  reason: 'unknown',
};

const video: CaseScriptVideo = {
  caseId: event.caseId,
  channelId,
  videoId: 'abcdefghijk',
  language: 'en',
  publishedDate: '2026-12-01',
  durationSec: 1800,
  sourceUrl: 'https://example.com/video',
  authorized: true,
};

const restored: CaseEvent = { ...event, event: 'restored', eventDate: '2026-12-10' };

describe('case-linked script research', () => {
  it('links exact channel IDs and separates time periods without guessing boundary days', () => {
    const dates = ['2026-12-01', '2026-12-05', '2026-12-07', '2026-12-10', '2026-12-11'];
    const plan = planCaseScripts(
      dates.map((publishedDate, index) => ({
        ...video,
        videoId: `abcdefghij${index}`,
        publishedDate,
      })),
      [event, restored],
      now,
    );
    expect(plan.videos.map((item) => item.phase)).toEqual([
      'before_suspension',
      'boundary_day',
      'after_suspension',
      'boundary_day',
      'after_restoration',
    ]);
  });

  it('does not match unresolved cases or conflicting channel identities', () => {
    const plan = planCaseScripts([video], [{ ...event, channelId: null }], now);
    expect(plan.unmatchedRows).toBe(1);
    expect(plan.unresolvedCases).toBe(1);
    expect(plan.videos).toEqual([]);
    const conflict = planCaseScripts(
      [video],
      [event, { ...event, channelId: 'UC1234567890123456789012' }],
      now,
    );
    expect(conflict.unmatchedRows).toBe(1);
  });

  it('rejects conflicting duplicate metadata and marks uncertain episodes unknown', () => {
    const conflict = planCaseScripts(
      [video, { ...video, publishedDate: '2026-12-02' }],
      [event],
      now,
    );
    expect(conflict.conflictingRows).toBe(1);
    expect(conflict.videos).toEqual([]);
    const uncertain = planCaseScripts([video], [event, { ...event, eventDate: '2026-12-06' }], now);
    expect(uncertain.videos[0]?.phase).toBe('unknown');
  });

  it('rejects inconsistent metadata or permission across separate case records', () => {
    const other = { ...event, caseId: 'example-2' };
    const plan = planCaseScripts(
      [video, { ...video, caseId: other.caseId, authorized: false }],
      [event, other],
      now,
    );
    expect(plan.videos).toEqual([]);
    expect(plan.conflictingRows).toBe(2);
    const differentDate = planCaseScripts(
      [video, { ...video, language: 'es', publishedDate: '2026-12-02' }],
      [event],
      now,
    );
    expect(differentDate.videos).toEqual([]);
    const separateLanguage = planCaseScripts(
      [video, { ...video, language: 'es', authorized: false }],
      [event],
      now,
    );
    expect(separateLanguage.videos).toHaveLength(2);
  });

  it('uses actual timed cues at 15/30/60/120 seconds without counting crossing cues', () => {
    const result = hookWindows([
      { startMs: 0, endMs: 5000, text: 'Why now?' },
      { startMs: 14_000, endMs: 16_000, text: 'Next detail' },
      { startMs: 60_000, endMs: 61_000, text: 'Another' },
    ]);
    expect(result.map((window) => window.seconds)).toEqual([15, 30, 60, 120]);
    expect(result.map((window) => window.wordCount)).toEqual([2, 4, 4, 5]);
    expect(result[0]?.boundaryCuesExcluded).toBe(1);
    expect(result[0]?.questionMarks).toBe(1);
    expect(result[3]?.reachesWindow).toBe(false);
  });

  it('reports lexical hints for supported caption languages without risk verdicts', () => {
    for (const [language, text] of [
      ['en', 'Did you know'],
      ['es', 'Sabías que'],
      ['pt', 'Você sabia'],
      ['de', 'Wusstest du'],
      ['tr', 'Hiç merak ettin mi'],
    ] as const) {
      expect(hookPhraseHints(text, language)?.[0]).toEqual({
        kind: 'curiosity_phrase',
        count: 1,
      });
    }
    expect(hookPhraseHints('example', 'ja')).toBeNull();
  });

  it('does not read unauthorized captions or confuse missing records with zero risk', () => {
    const plan = planCaseScripts(
      [video, { ...video, videoId: 'abcdefghij2', authorized: false }],
      [event],
      now,
    );
    const calls: string[] = [];
    const report = buildCaseScriptReport(
      plan,
      (id) => {
        calls.push(id);
        return [];
      },
      now,
    );
    expect(calls).toEqual([video.videoId]);
    expect(report.videos.map((item) => item.captionState)).toEqual(['missing', 'not_authorized']);
    expect(report.videos.every((item) => item.hookWindows === null)).toBe(true);
  });

  it('uses cached captions in the requested language and exports metrics without raw text', () => {
    const plan = planCaseScripts([video], [event], now);
    const record: TranscriptRecord = {
      videoId: video.videoId,
      language: 'en',
      state: 'ready',
      updatedAt: now,
      source: 'authorized test',
      error: null,
      segmentsJson: JSON.stringify([{ startMs: 0, endMs: 1000, text: 'Private fixture?' }]),
    };
    const report = buildCaseScriptReport(plan, () => [record], now);
    expect(report.scope.ready).toBe(1);
    expect(report.videos[0]?.hookWindows?.[0]?.questionMarks).toBe(1);
    expect(JSON.stringify(report)).not.toContain('Private fixture');
  });
});
