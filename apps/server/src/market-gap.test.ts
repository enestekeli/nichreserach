import { describe, expect, it } from 'vitest';
import { type Plan, type Review, type Supply, summarizeMarkets } from './market-gap.js';

const plan: Plan = [{ anahtar: 'n', ad: 'Architecture', sorgular: { en: ['houses'] } }];
const supply: Supply = {
  nis: 'n',
  dil: 'en',
  pencere: 'bu hafta',
  sorgu: 'houses',
  sonuclar: [1, 2, 3].map((n) => ({
    id: String(n),
    baslik: 'House',
    kanal_id: String(n),
    izlenme: n * 1000,
    yas_gun: 4,
    sure_dk: 25,
  })),
};
const reviews: Review[] = [1, 2, 3].map((n) => ({
  nis: 'n',
  dil: 'en',
  id: String(n),
  relevant: true,
}));

describe('market evidence', () => {
  it('deduplicates videos and measures median channel-level daily views', () => {
    const videos = supply.sonuclar ?? [];
    const row = summarizeMarkets(
      plan,
      [{ ...supply, sonuclar: [...videos, ...videos] }],
      reviews,
    )[0];
    expect(row?.rawVideos).toBe(3);
    expect(row?.sampledChannels).toBe(3);
    expect(row?.medianChannelViewsPerDay).toBe(500);
    expect(row?.status).toBe('sample_ready');
  });

  it('never treats an unreviewed sample as demand evidence', () => {
    const row = summarizeMarkets(plan, [supply], [])[0];
    expect(row?.status).toBe('insufficient_evidence');
    expect(row?.medianChannelViewsPerDay).toBeNull();
  });

  it('distinguishes failed searches from an empty successful sample', () => {
    const row = summarizeMarkets(plan, [{ ...supply, hata: 'offline' }], reviews)[0];
    expect(row?.status).toBe('failed');
    expect(row?.sampledChannels).toBeNull();
    const empty = summarizeMarkets(plan, [{ ...supply, sonuclar: [] }], [])[0];
    expect(empty?.status).toBe('insufficient_evidence');
    expect(empty?.sampledChannels).toBe(0);
  });

  it('rejects contradictory relevance decisions', () => {
    const conflicting: Review = { nis: 'n', dil: 'en', id: '1', relevant: false };
    expect(() => summarizeMarkets(plan, [supply], [...reviews, conflicting])).toThrow(
      'Conflicting relevance review',
    );
  });

  it('ignores results from a different query', () => {
    const row = summarizeMarkets(plan, [{ ...supply, sorgu: 'different' }], reviews)[0];
    expect(row?.status).toBe('missing');
    expect(row?.rawVideos).toBeNull();
  });

  it('keeps different windows and languages separate', () => {
    const rows = summarizeMarkets(plan, [supply], reviews);
    expect(rows[1]?.status).toBe('missing');
    expect(rows.find((row) => row.language === 'es')?.status).toBe('unplanned');
  });

  it('excludes irrelevant videos and refuses sparse samples', () => {
    const partial = reviews.map((review) => ({ ...review, relevant: review.id !== '1' }));
    const row = summarizeMarkets(plan, [supply], partial)[0];
    expect(row?.sampledChannels).toBe(2);
    expect(row?.medianChannelViewsPerDay).toBeNull();
  });
});
