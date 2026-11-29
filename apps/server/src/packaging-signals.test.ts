import { expect, it } from 'vitest';
import { packagingPairs, titleHookSignals, titleSignals } from './packaging-signals.js';

it('measures title tokens only within observed hook windows', () => {
  const cues = [
    { startMs: 0, endMs: 1000, text: 'Hidden' },
    { startMs: 20_000, endMs: 21_000, text: 'History' },
  ];
  expect(titleHookSignals('Hidden History?', cues).map((row) => row.overlap)).toEqual([
    0.5, 1, 1,
  ]);
  expect(titleSignals('Hidden History?').questionMark).toBe(true);
});

it('does not invent a ratio with zero low-video views', () => {
  const sample = { url: '', title: '', thumbnailUrl: null };
  const rows = packagingPairs([
    { ...sample, videoId: 'high', roles: ['high_1'], lifetimeAverageViewsPerDay: 50 },
    { ...sample, videoId: 'low', roles: ['low'], lifetimeAverageViewsPerDay: 0 },
  ]);
  expect(rows[0]?.lifetimeDailyViewRatio).toBeNull();
});
