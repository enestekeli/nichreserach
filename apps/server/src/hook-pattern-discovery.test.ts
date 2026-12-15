import { describe, expect, it } from 'vitest';
import type { compareCaseHooks } from './case-hook-comparison.js';
import { discoverHookPatterns } from './hook-pattern-discovery.js';

type Pair = ReturnType<typeof compareCaseHooks>['pairs'][number];

function pair(n: number, delta: number | null, overrides: Partial<Pair> = {}): Pair {
  const channel = Math.floor(n / 2);
  return {
    kind: 'matched_control',
    caseId: `case-${channel}`,
    leftChannelId: `left-${channel}`,
    rightChannelId: `right-${channel}`,
    leftVideoId: `left-video-${n}`,
    rightVideoId: `right-video-${n}`,
    language: 'en',
    niche: 'history',
    publicationGapDays: 1,
    durationRatio: 1,
    activeEvidence: null,
    windows: [
      {
        seconds: 30,
        measured: delta !== null,
        wordCountDelta: delta,
        questionMarkDelta: delta,
        phraseDeltas: null,
      },
    ],
    ...overrides,
  };
}

function words(pairs: Pair[]) {
  return discoverHookPatterns(pairs).patterns.find(
    (p) => p.seconds === 30 && p.feature === 'word_count',
  );
}

describe('exploratory hook pattern discovery', () => {
  it('requires enough channels, pairs, coverage and directional agreement', () => {
    const result = words(Array.from({ length: 10 }, (_, i) => pair(i, -4)));
    expect(result?.status).toBe('exploratory_consistent_difference');
    expect(result?.direction).toBe('lower_on_right');
    expect(result?.leftChannels).toBe(5);
    expect(result?.medianChannelDelta).toBe(-4);
  });

  it('does not let one frequent uploader substitute for independent channels', () => {
    const result = words(
      Array.from({ length: 20 }, (_, i) => pair(i, 5, { leftChannelId: 'one' })),
    );
    expect(result?.status).toBe('insufficient_evidence');
    expect(result?.leftChannels).toBe(1);
  });

  it('retains contradictory observations and counts unchanged channels', () => {
    const result = words(
      Array.from({ length: 10 }, (_, i) => pair(i, i < 6 ? 4 : i < 8 ? -4 : 0)),
    );
    expect(result?.status).toBe('mixed_or_small_difference');
    expect(result?.positiveChannels).toBe(3);
    expect(result?.negativeChannels).toBe(1);
    expect(result?.unchangedChannels).toBe(1);
    expect(result?.counterexamples).toHaveLength(2);
  });

  it('preserves missing measurements and does not invent lexical observations', () => {
    const pairs = Array.from({ length: 20 }, (_, i) => pair(i, i < 10 ? 4 : null));
    const result = discoverHookPatterns(pairs);
    expect(words(pairs)?.coverage).toBe(0.5);
    expect(words(pairs)?.status).toBe('insufficient_evidence');
    const phrases = result.patterns.find(
      (p) => p.seconds === 30 && p.feature === 'curiosity_phrase',
    );
    expect(phrases?.measuredPairs).toBe(0);
    expect(phrases?.medianChannelDelta).toBeNull();
  });

  it('deduplicates pairs and separates cohorts and languages', () => {
    const a = pair(0, 4);
    const report = discoverHookPatterns([
      a,
      a,
      pair(1, 4, { language: 'es' }),
      pair(2, 4, { kind: 'before_after_restoration' }),
      pair(3, 4, { niche: 'unknown' }),
    ]);
    expect(report.duplicatePairs).toBe(1);
    expect(report.groups).toBe(3);
    expect(report.calibrated).toBe(false);
    expect(report.policyComplianceVerified).toBe(false);
  });
});
