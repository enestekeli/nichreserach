import { describe, expect, it } from 'vitest';
import { measureDailyMomentum, measureViewGrowth } from './trend-growth.js';

const hour = 3_600_000;

describe('measureViewGrowth', () => {
  it('uses actual elapsed time rather than inventing a 24h sample', () => {
    const result = measureViewGrowth(
      [
        { observedAt: hour, views: 100 },
        { observedAt: 24 * hour, views: 330 },
      ],
      24 * hour,
      24,
      2,
    );
    expect(result?.elapsedHours).toBe(23);
    expect(result?.deltaViews).toBe(230);
    expect(result?.viewsPerDay).toBe(240);
  });

  it('returns null when history is missing or stale', () => {
    expect(measureViewGrowth([{ observedAt: 0, views: 100 }], 0, 24, 2)).toBeNull();
    expect(
      measureViewGrowth(
        [
          { observedAt: 0, views: 100 },
          { observedAt: 24 * hour, views: 200 },
        ],
        30 * hour,
        24,
        2,
      ),
    ).toBeNull();
  });

  it('rejects counter corrections', () => {
    expect(
      measureViewGrowth(
        [
          { observedAt: 0, views: 200 },
          { observedAt: 24 * hour, views: 100 },
        ],
        24 * hour,
        24,
        2,
      ),
    ).toBeNull();
  });
});

describe('daily momentum', () => {
  const at = (hours: number, views: number) => ({ observedAt: hours * hour, views });

  it('compares adjacent measured windows at actual rates', () => {
    const result = measureDailyMomentum([at(0, 1000), at(20, 1500), at(44, 4000)], 44 * hour);
    expect(result?.previous.elapsedHours).toBe(20);
    expect(result?.previous.viewsPerDay).toBe(600);
    expect(result?.recent.viewsPerDay).toBe(2500);
    expect(result?.state).toBe('breakout');
    expect(result?.previous.to).toBe(result?.recent.from);
  });

  it('does not invent momentum from one window or a stale endpoint', () => {
    expect(measureDailyMomentum([at(0, 0), at(24, 500)], 24 * hour)).toBeNull();
    expect(measureDailyMomentum([at(0, 0), at(24, 500), at(48, 3000)], 55 * hour)).toBeNull();
  });

  it('rejects conflicting observations and intermediate counter corrections', () => {
    expect(
      measureDailyMomentum([at(0, 0), at(24, 500), at(24, 700), at(48, 3000)], 48 * hour),
    ).toBeNull();
    expect(
      measureDailyMomentum([at(0, 0), at(24, 500), at(30, 400), at(48, 3000)], 48 * hour),
    ).toBeNull();
  });

  it('labels a tiny or zero baseline without an invented acceleration ratio', () => {
    const result = measureDailyMomentum([at(0, 10), at(24, 10), at(48, 3010)], 48 * hour);
    expect(result?.ratio).toBeNull();
    expect(result?.state).toBe('low_baseline');
    expect(result?.changeViewsPerDay).toBe(3000);
  });

  it('distinguishes slowing and stable measured rates', () => {
    expect(measureDailyMomentum([at(0, 0), at(24, 1000), at(48, 1500)], 48 * hour)?.state).toBe(
      'slowing',
    );
    expect(measureDailyMomentum([at(0, 0), at(24, 1000), at(48, 2000)], 48 * hour)?.state).toBe(
      'stable',
    );
  });
});
