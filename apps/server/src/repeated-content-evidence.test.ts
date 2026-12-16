import type { RawVideoCard } from '@hype/shared';
import { expect, it } from 'vitest';
import { repeatedContentEvidence } from './research-quality.js';

function sample(id: string) {
  return {
    id,
    videos: Array.from(
      { length: 3 },
      (_, i): RawVideoCard => ({
        videoId: id + i,
        title:
          [
            'The mysterious city beneath the ocean',
            'The story of the lost kingdom',
            'The hidden history of the ancient world',
          ][i] ?? '',
        channelId: id,
        channelName: id,
        kind: 'video',
        durationSec: 1501 + i,
        viewsApprox: 20000,
        publishedAgeDays: 5,
        thumbnailUrl: null,
        sourceNodeType: 'test',
      }),
    ),
  };
}

it('requires three distinct video counterparts', () => {
  const a = sample('a');
  const b = sample('b');
  expect(repeatedContentEvidence([a, b])[0]?.matches).toHaveLength(3);
  const shared = {
    ...b,
    videos: b.videos.map((video, i) => ({ ...video, videoId: 'a' + i })),
  };
  expect(repeatedContentEvidence([a, shared])).toEqual([]);
  const ambiguous = {
    ...a,
    videos: [...a.videos, ...a.videos.map((video) => ({ ...video, videoId: video.videoId + '2' }))],
  };
  expect(repeatedContentEvidence([ambiguous, b])).toEqual([]);
});
