import type { RawVideoCard } from '@hype/shared';
import { expect, it } from 'vitest';
import { sampleScripts } from './script-sampling.js';

function video(n: number, age: number, views: number): RawVideoCard {
  return {
    videoId: String(n).padStart(11, '0'),
    title: 'The hidden history of the world',
    channelId: null,
    channelName: null,
    kind: 'video',
    durationSec: 1500,
    viewsApprox: views,
    publishedAgeDays: age,
    thumbnailUrl: null,
    sourceNodeType: 'test',
  };
}

it('compares similar-age videos and keeps fresh upload separate', () => {
  const result = sampleScripts([
    video(1, 10, 100_000),
    video(2, 12, 72_000),
    video(3, 15, 30_000),
    video(4, 18, 18_000),
    video(5, 1, 100),
    video(6, 100, 1_000_000),
  ]);
  expect(result.comparisonReady).toBe(true);
  expect(result.cohortSize).toBe(4);
  expect(result.selections.map((v) => [v.videoId, v.roles])).toEqual([
    ['00000000001', ['high_1']],
    ['00000000002', ['high_2']],
    ['00000000003', ['median']],
    ['00000000004', ['low']],
    ['00000000005', ['latest']],
  ]);
});

it('does not label a weak comparator from an insufficient age cohort', () => {
  const result = sampleScripts([video(1, 2, 2000), video(2, 20, 20_000)]);
  expect(result.comparisonReady).toBe(false);
  expect(result.selections).toHaveLength(1);
  expect(result.selections[0]?.roles).toEqual(['latest']);
});

it('excludes explicit off-format and overlong videos from script sampling', () => {
  const result = sampleScripts([
    video(1, 5, 1000),
    { ...video(2, 5, 100_000), title: 'Full Movie: The Hidden World' },
    { ...video(3, 5, 100_000), durationSec: 7200 },
  ]);
  expect(result.selections.map((v) => v.videoId)).toEqual(['00000000001']);
});
