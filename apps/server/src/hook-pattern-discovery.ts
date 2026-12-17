import type { compareCaseHooks } from './case-hook-comparison.js';

type Pair = ReturnType<typeof compareCaseHooks>['pairs'][number];
type Window = Pair['windows'][number];

const FEATURES = [
  'word_count',
  'question_marks',
  'curiosity_phrase',
  'explanation_promise',
  'sensational_phrase',
] as const;
type Feature = (typeof FEATURES)[number];

function delta(window: Window | undefined, feature: Feature): number | null {
  if (!window?.measured) return null;
  if (feature === 'word_count') return window.wordCountDelta;
  if (feature === 'question_marks') return window.questionMarkDelta;
  return window.phraseDeltas?.find((hint) => hint.kind === feature)?.delta ?? null;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const right = sorted[middle] ?? 0;
  return sorted.length % 2 ? right : ((sorted[middle - 1] ?? 0) + right) / 2;
}

interface Observation {
  leftChannelId: string;
  rightChannelId: string;
  leftVideoId: string;
  rightVideoId: string;
  delta: number;
}

interface Group {
  kind: string;
  niche: string;
  language: string;
  pairs: Pair[];
}

/** Channel-balanced exploratory summaries. No pattern becomes a policy rule. */
export function discoverHookPatterns(input: readonly Pair[]) {
  const groups = new Map<string, Group>();
  const seen = new Set<string>();
  let duplicatePairs = 0;
  for (const pair of input) {
    const key = JSON.stringify([pair.kind, pair.leftVideoId, pair.rightVideoId]);
    if (seen.has(key)) {
      duplicatePairs += 1;
      continue;
    }
    seen.add(key);
    if (pair.niche === 'unknown') continue;
    const groupKey = JSON.stringify([pair.kind, pair.niche, pair.language]);
    const group = groups.get(groupKey) ?? {
      kind: pair.kind,
      niche: pair.niche,
      language: pair.language,
      pairs: [],
    };
    group.pairs.push(pair);
    groups.set(groupKey, group);
  }
  const patterns = [];
  for (const group of groups.values()) {
    for (const seconds of [15, 30, 60, 120]) {
      for (const feature of FEATURES) {
        const measured: Observation[] = [];
        for (const pair of group.pairs) {
          const value = delta(
            pair.windows.find((w) => w.seconds === seconds),
            feature,
          );
          if (value === null || !Number.isFinite(value)) continue;
          measured.push({
            leftChannelId: pair.leftChannelId,
            rightChannelId: pair.rightChannelId,
            leftVideoId: pair.leftVideoId,
            rightVideoId: pair.rightVideoId,
            delta: value,
          });
        }
        const channelDeltas = new Map<string, number[]>();
        for (const row of measured) {
          const values = channelDeltas.get(row.leftChannelId) ?? [];
          values.push(row.delta);
          channelDeltas.set(row.leftChannelId, values);
        }
        const channelMedians = [...channelDeltas.values()].map(median);
        const positive = channelMedians.filter((value) => value > 0).length;
        const negative = channelMedians.filter((value) => value < 0).length;
        const unchanged = channelMedians.length - positive - negative;
        const rightChannels = new Set(measured.map((row) => row.rightChannelId)).size;
        const direction =
          positive > negative
            ? 'higher_on_right'
            : negative > positive
              ? 'lower_on_right'
              : 'mixed';
        const support = Math.max(positive, negative);
        const coverage = measured.length / group.pairs.length;
        const sufficient =
          channelMedians.length >= 5 &&
          rightChannels >= 5 &&
          measured.length >= 10 &&
          coverage >= 0.6;
        const consistent = sufficient && support / channelMedians.length >= 0.8;
        const contrasts = measured.filter((row) =>
          direction === 'higher_on_right'
            ? row.delta < 0
            : direction === 'lower_on_right'
              ? row.delta > 0
              : row.delta !== 0,
        );
        patterns.push({
          kind: group.kind,
          niche: group.niche,
          language: group.language,
          seconds,
          feature,
          eligiblePairs: group.pairs.length,
          measuredPairs: measured.length,
          missingPairs: group.pairs.length - measured.length,
          coverage,
          leftChannels: channelMedians.length,
          rightChannels,
          positiveChannels: positive,
          negativeChannels: negative,
          unchangedChannels: unchanged,
          medianChannelDelta: channelMedians.length ? median(channelMedians) : null,
          direction: channelMedians.length ? direction : null,
          status: !sufficient
            ? 'insufficient_evidence'
            : consistent
              ? 'exploratory_consistent_difference'
              : 'mixed_or_small_difference',
          examples: measured.slice(0, 5),
          counterexamples: contrasts.slice(0, 5),
        });
      }
    }
  }
  return {
    schema: 'hype-radar.hook-patterns.v1',
    inputPairs: input.length,
    duplicatePairs,
    groups: groups.size,
    patterns,
    calibrated: false as const,
    policyComplianceVerified: false as const,
    caveats: [
      'Right minus left. Restoration and control comparisons remain separate.',
      'Channel medians limit domination by frequent uploaders; channels may still share ownership.',
      'Five channels per side, ten pairs, 60% coverage and 80% directional agreement are provisional review gates.',
      'Overlapping time windows and multiple features are exploratory, not independent statistical tests.',
      'No causal, retention, risk probability or policy conclusions are generated.',
    ],
  };
}
