import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Plan } from './market-gap.js';

const MetricSchema = z.number().finite().nonnegative().nullable();
export const LeaderSchema = z.object({
  id: z.string().min(1),
  ad: z.string().nullable(),
  abone: MetricSchema,
  son10_medyan: MetricSchema,
  son30_uzun_yukleme: MetricSchema,
  medyan_sure_dk: MetricSchema,
  son_basliklar: z.array(z.string()),
  yas_gun: MetricSchema,
  ulke: z.string().nullable().optional(),
});
export const LeaderSamplesSchema = z.record(z.string(), z.array(LeaderSchema));
export const LeaderReviewSchema = z.array(
  z.object({
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    relevant: z.boolean(),
  }),
);
type Leader = z.infer<typeof LeaderSchema>;
type Samples = z.infer<typeof LeaderSamplesSchema>;
type Reviews = z.infer<typeof LeaderReviewSchema>;

export function leaderFingerprint(niche: Plan[number], channel: Leader): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        'leaders-en-v1',
        niche.anahtar,
        niche.ad,
        (niche.sorgular.en ?? []).slice(0, 2),
        channel.id,
        channel.ad,
        channel.son_basliklar,
      ]),
    )
    .digest('hex');
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.floor(sorted.length / 2);
  const middle = sorted[index];
  if (middle === undefined) return null;
  return sorted.length % 2 ? middle : ((sorted[index - 1] ?? middle) + middle) / 2;
}

export function summarizeLeaders(plan: Plan, samples: Samples, reviews: Reviews) {
  const decisions = new Map<string, boolean>();
  for (const review of reviews) {
    if (
      decisions.has(review.fingerprint) &&
      decisions.get(review.fingerprint) !== review.relevant
    ) {
      throw new Error('Conflicting leader review');
    }
    decisions.set(review.fingerprint, review.relevant);
  }
  const template = [];
  const report = [];
  for (const niche of plan) {
    const planned = Boolean(niche.sorgular.en?.[0]);
    const sample = planned ? samples[niche.anahtar] : undefined;
    const channels = [...new Map((sample ?? []).map((channel) => [channel.id, channel])).values()];
    const reviewed = [];
    const relevant = [];
    for (const channel of channels) {
      const fingerprint = leaderFingerprint(niche, channel);
      const decision = decisions.get(fingerprint);
      template.push({
        niche: niche.anahtar,
        name: niche.ad,
        language: 'en',
        channel,
        fingerprint,
        relevant: decision ?? null,
      });
      if (decision !== undefined) reviewed.push(channel);
      if (decision === true) relevant.push(channel);
    }
    const knownSubs = relevant.flatMap((channel) =>
      channel.abone === null ? [] : [channel.abone],
    );
    const coverage = channels.length ? reviewed.length / channels.length : null;
    const ready = coverage !== null && coverage >= 0.8 && knownSubs.length >= 3;
    const knownAges = relevant.flatMap((channel) =>
      channel.yas_gun === null ? [] : [channel.yas_gun],
    );
    const knownViews = relevant.flatMap((channel) =>
      channel.son10_medyan === null ? [] : [channel.son10_medyan],
    );
    report.push({
      niche: niche.anahtar,
      name: niche.ad,
      language: 'en',
      status: !planned
        ? 'unplanned'
        : sample === undefined
          ? 'missing'
          : ready
            ? 'sample_ready'
            : 'insufficient_evidence',
      sampledChannels: sample === undefined ? null : channels.length,
      reviewCoverage: coverage,
      relevantChannels: sample === undefined ? null : relevant.length,
      knownSubscriberChannels: sample === undefined ? null : knownSubs.length,
      knownAgeChannels: sample === undefined ? null : knownAges.length,
      knownViewChannels: sample === undefined ? null : knownViews.length,
      largeChannels: ready ? knownSubs.filter((value) => value >= 100_000).length : null,
      establishedChannels:
        ready && knownAges.length >= 3 ? knownAges.filter((value) => value >= 365).length : null,
      medianSubscribers: ready ? median(knownSubs) : null,
      medianRecentViews: ready && knownViews.length >= 3 ? median(knownViews) : null,
      queryProvenance: 'unverified_legacy_sample',
    });
  }
  return { report, template };
}
