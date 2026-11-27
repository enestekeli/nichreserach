import { describe, expect, it } from 'vitest';
import type { Plan, Review, Supply } from './market-gap.js';
import { performancePoints, scoreMarkets } from './market-score.js';

const now = Date.parse('2026-11-27T12:00:00Z');
const plan: Plan = [{ anahtar: 'n', ad: 'Architecture', sorgular: { en: ['houses'] } }];
const sample: Supply = {
  nis: 'n',
  dil: 'en',
  pencere: 'bu hafta',
  sorgu: 'houses',
  observedAt: new Date(now).toISOString(),
  sonuclar: [1, 2, 3].map((n) => ({
    id: String(n),
    baslik: 'House',
    kanal_id: String(n),
    izlenme: 4000,
    yas_gun: 4,
    sure_dk: 25,
  })),
};
const yearly: Supply = { ...sample, pencere: 'bu yıl' };
const reviews: Review[] = [1, 2, 3].map((n) => ({
  nis: 'n',
  dil: 'en',
  id: String(n),
  relevant: true,
}));

describe('research priority', () => {
  it('uses bounded monotonic log anchors', () => {
    expect(performancePoints(0)).toBe(0);
    expect(performancePoints(100)).toBe(0);
    expect(performancePoints(1000)).toBeCloseTo(100 / 3);
    expect(performancePoints(100_000)).toBe(100);
    expect(performancePoints(1_000_000)).toBe(100);
    expect(() => performancePoints(-1)).toThrow();
  });

  it('ranks only ready comparable windows', () => {
    const result = scoreMarkets(plan, [sample, yearly], reviews, now);
    expect(result.ranked).toHaveLength(1);
    expect(result.ranked[0]?.score).toBe(33.3);
    expect(result.rows.find((row) => row.language === 'es')?.score).toBeNull();
    expect(result.unmeasured).toContain('competition');
  });

  it('never substitutes zero for missing or unreviewed evidence', () => {
    expect(scoreMarkets(plan, [sample], reviews, now).ranked).toEqual([]);
    expect(scoreMarkets(plan, [sample, yearly], [], now).ranked).toEqual([]);
  });

  it('rejects stale, future and legacy collection timestamps', () => {
    const { observedAt: _observedAt, ...legacy } = yearly;
    expect(scoreMarkets(plan, [sample, legacy], reviews, now).ranked).toEqual([]);
    for (const offset of [-73, 1]) {
      const row = { ...yearly, observedAt: new Date(now + offset * 3_600_000).toISOString() };
      expect(scoreMarkets(plan, [sample, row], reviews, now).ranked).toEqual([]);
    }
  });

  it('rejects individually fresh but asynchronous samples', () => {
    const old = { ...yearly, observedAt: new Date(now - 25 * 3_600_000).toISOString() };
    const result = scoreMarkets(plan, [sample, old], reviews, now);
    expect(result.ranked).toEqual([]);
    expect(result.rows[0]?.blockers).toContain('collection_times_not_comparable');
  });

  it('does not reuse an earlier success after a failed latest sample', () => {
    const result = scoreMarkets(
      plan,
      [sample, yearly, { ...yearly, hata: 'offline' }],
      reviews,
      now,
    );
    expect(result.ranked).toEqual([]);
    expect(result.rows[0]?.blockers).toContain('yearly_failed');
  });
});
