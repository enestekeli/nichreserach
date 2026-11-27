import { describe, expect, it } from 'vitest';
import { measureViewGrowth } from './trend-growth.js';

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
