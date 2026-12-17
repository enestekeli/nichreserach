import type { RawVideoCard } from '@hype/shared';
import { expect, it } from 'vitest';
import { assessResearchFit } from './research-fit.js';
import { channelQuality } from './research-quality.js';
import { buildChannelReviewQueue } from './research-review-queue.js';

const now = 1_800_000_000_000;

function candidate(id: string, views: number, duration = 1500, count = 8, age = 0) {
  const uploads: RawVideoCard[] = Array.from({ length: count }, (_, i) => ({
    videoId: `${id}-${i}`,
    title: 'The story of ancient sailors',
    channelId: id,
    channelName: id,
    kind: 'video',
    durationSec: duration,
    viewsApprox: views,
    publishedAgeDays: 5 + i,
    thumbnailUrl: null,
    sourceNodeType: 'test',
  }));
  const quality = channelQuality(uploads, now - age, now, 0, 0);
  return {
    id,
    name: id,
    titleLanguages: { en: count },
    quality,
    fit: assessResearchFit(uploads, quality),
    h24ViewsPerDay: null,
    d7ViewsPerDay: null,
    breakout: false,
  };
}

it('assigns every pending channel exactly one action without changing its tier', () => {
  const near = candidate('near', 4500);
  const rows = [
    near,
    near,
    candidate('stale', 20000, 1500, 8, 80 * 3_600_000),
    candidate('short', 20000, 600),
    candidate('small', 10000, 1500, 2),
    candidate('low', 1000),
    candidate('strong', 20000),
  ];
  const result = buildChannelReviewQueue(rows);
  expect(result.total).toBe(5);
  expect(result.groups.reduce((sum, group) => sum + group.count, 0)).toBe(5);
  expect(result.groups.find((group) => group.action === 'near_threshold')?.rows[0]).toMatchObject({
    id: 'near',
    tier: 'review',
    productionVerified: false,
  });
  expect(result.groups.find((group) => group.action === 'refresh_snapshot')?.count).toBe(1);
  expect(result.groups.find((group) => group.action === 'inspect_duration')?.count).toBe(1);
  expect(result.groups.find((group) => group.action === 'collect_more')?.count).toBe(1);
  expect(result.groups.find((group) => group.action === 'monitor_performance')?.count).toBe(1);
});

it('ranks measured momentum ahead of otherwise identical review candidates', () => {
  const a = candidate('a', 4500);
  const b = { ...candidate('b', 4500), h24ViewsPerDay: 4000, breakout: true };
  const result = buildChannelReviewQueue([a, b]);
  const rows = result.groups.find((group) => group.action === 'near_threshold')?.rows;
  expect(rows?.map((row) => row.id)).toEqual(['b', 'a']);
  expect(rows?.every((row) => row.priority >= 0 && row.priority <= 100)).toBe(true);
});
