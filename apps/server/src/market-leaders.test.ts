import { describe, expect, it } from 'vitest';
import type { Plan } from './market-gap.js';
import { LeaderSamplesSchema, leaderFingerprint, summarizeLeaders } from './market-leaders.js';

const niche = { anahtar: 'n', ad: 'Architecture', sorgular: { en: ['houses'] } };
const plan: Plan = [niche];
const samples = LeaderSamplesSchema.parse({
  n: [1, 2, 3, 4].map((id) => ({
    id: String(id),
    ad: 'House channel',
    abone: id === 4 ? null : id * 100_000,
    son10_medyan: id * 1000,
    son30_uzun_yukleme: 3,
    medyan_sure_dk: 12,
    son_basliklar: ['Why houses differ'],
    yas_gun: id === 4 ? null : id * 200,
  })),
});
const reviews = (samples.n ?? []).map((channel) => ({
  fingerprint: leaderFingerprint(niche, channel),
  relevant: true,
}));

describe('large competitor evidence', () => {
  it('does not interpret unreviewed competitors as market competition', () => {
    const row = summarizeLeaders(plan, samples, []).report[0];
    expect(row?.status).toBe('insufficient_evidence');
    expect(row?.medianSubscribers).toBeNull();
  });

  it('measures only verified competitors and preserves unknown counts', () => {
    const row = summarizeLeaders(plan, samples, reviews).report[0];
    expect(row?.status).toBe('sample_ready');
    expect(row?.sampledChannels).toBe(4);
    expect(row?.knownSubscriberChannels).toBe(3);
    expect(row?.largeChannels).toBe(3);
    expect(row?.establishedChannels).toBe(2);
    expect(row?.medianSubscribers).toBe(200_000);
    expect(row?.medianRecentViews).toBe(2500);
  });

  it('invalidates old reviews after the query changes', () => {
    const changed = [{ ...niche, sorgular: { en: ['roads'] } }];
    expect(summarizeLeaders(changed, samples, reviews).report[0]?.reviewCoverage).toBe(0);
  });

  it('separates missing samples from empty results', () => {
    expect(summarizeLeaders(plan, {}, []).report[0]?.status).toBe('missing');
    expect(summarizeLeaders(plan, { n: [] }, []).report[0]?.status).toBe('insufficient_evidence');
  });

  it('rejects contradictory review entries', () => {
    const first = reviews[0];
    if (!first) throw new Error('Missing test review');
    expect(() =>
      summarizeLeaders(plan, samples, [...reviews, { ...first, relevant: false }]),
    ).toThrow('Conflicting leader review');
  });
});
