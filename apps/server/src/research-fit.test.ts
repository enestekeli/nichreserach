import type { RawVideoCard } from '@hype/shared';
import { expect, it } from 'vitest';
import { deriveDiscoveryQueries, diverseDiscoveryTrials } from './discovery-intelligence.js';
import { assessResearchFit, discoveryReward } from './research-fit.js';
import { channelQuality } from './research-quality.js';

const now = 1_800_000_000_000;
function video(n: number, title: string, views = 20_000): RawVideoCard {
  return {
    videoId: String(n).padStart(11, '0'),
    title,
    channelId: null,
    channelName: null,
    kind: 'video',
    durationSec: 1500,
    viewsApprox: views,
    publishedAgeDays: 5 + n,
    thumbnailUrl: null,
    sourceNodeType: 'test',
  };
}
const uploads = Array.from({ length: 8 }, (_, i) =>
  video(i, 'How the ancient sailors crossed the ocean'),
);
const quality = (items: RawVideoCard[], at = now) => channelQuality(items, at, now, 0, 0);

it('marks consistent metadata as a candidate, never verified production', () => {
  const fit = assessResearchFit(uploads, quality(uploads));
  expect(fit.tier).toBe('strong');
  expect(fit.productionVerified).toBe(false);
  expect(assessResearchFit(uploads, quality(uploads), true).tier).toBe('excluded');
  expect(assessResearchFit(uploads, quality(uploads, now - 4 * 86_400_000)).tier).toBe(
    'insufficient',
  );
});

it('does not reward repeated explicit off-format or possible physical footage', () => {
  const movies = uploads.map((v) => ({ ...v, title: 'Full Movie: The Hidden World' }));
  const physical = uploads.map((v) => ({ ...v, title: 'I restored my old car' }));
  expect(assessResearchFit(movies, quality(movies)).tier).toBe('off_format');
  expect(assessResearchFit(physical, quality(physical)).tier).toBe('review');
  expect(discoveryReward('off_format')).toBe(0);
  expect(discoveryReward('promising')).toBe(0.5);
});

it('derives bounded experimental phrases only from qualifying same-language titles', () => {
  const rows = [
    { id: 'a', tier: 'strong' as const, uploads },
    { id: 'b', tier: 'off_format' as const, uploads },
  ];
  const candidates = deriveDiscoveryQueries(rows, 'en', ['ancient sailors crossed']);
  expect(candidates.some((item) => item.query === 'ancient sailors')).toBe(true);
  expect(candidates.some((item) => item.query === 'ancient sailors crossed')).toBe(false);
  expect(candidates.every((item) => item.supportingChannels === 1)).toBe(true);
  expect(deriveDiscoveryQueries(rows, 'tr', [])).toEqual([]);
});

it('does not turn one viral upload into a strong channel', () => {
  const items = uploads.map((v, i) => ({ ...v, viewsApprox: i === 0 ? 1_000_000 : 1000 }));
  expect(assessResearchFit(items, quality(items)).tier).toBe('review');
});

it('does not reward a historical target format abandoned in recent uploads', () => {
  const recent = Array.from({ length: 10 }, (_, i) => ({
    ...video(i, 'How the ancient sailors crossed the ocean'),
    durationSec: 600,
  }));
  const historical = Array.from({ length: 20 }, (_, i) => video(i + 10, 'Ancient sailors'));
  const items = [...recent, ...historical];
  expect(quality(items).targetDurationVideos).toBe(0);
  expect(quality(items).targetDurationShare).toBe(0);
  expect(assessResearchFit(items, quality(items)).tier).toBe('review');
});

it('does not let historical short formats dilute a recent target-format cohort', () => {
  const historical = Array.from({ length: 20 }, (_, i) => ({
    ...video(i + 10, 'Ancient sailors'),
    durationSec: 600,
  }));
  const items = [...uploads, ...historical];
  expect(quality(items).targetDurationVideos).toBe(8);
  expect(quality(items).targetDurationShare).toBe(0.8);
  expect(assessResearchFit(items, quality(items)).tier).toBe('strong');
});

it('ignores historical topics outside the recent discovery cohort', () => {
  const recent = Array.from({ length: 10 }, (_, i) =>
    video(i, 'How the ancient sailors crossed the ocean'),
  );
  const old = Array.from({ length: 5 }, (_, i) =>
    video(i + 10, 'How the medieval castles were built'),
  );
  const candidates = deriveDiscoveryQueries(
    [{ id: 'a', tier: 'strong', uploads: [...recent, ...old] }],
    'en',
    [],
  );
  expect(candidates.some((item) => item.query === 'ancient sailors')).toBe(true);
  expect(candidates.some((item) => item.query.includes('castles'))).toBe(false);
});

it('does not inflate phrase support with repeated channel or video rows', () => {
  const duplicate = video(0, 'How the ancient sailors crossed the ocean');
  const row = { id: 'a', tier: 'strong' as const, uploads: [duplicate, duplicate] };
  expect(deriveDiscoveryQueries([row, row, row], 'en', [])).toEqual([]);
});

it('evaluates current long-form format rather than abandoned historical formats', () => {
  const current = uploads.map((v) => ({ ...v, title: 'The story of ancient sailors' }));
  const old = Array.from({ length: 20 }, (_, i) => video(i + 10, 'Full Movie: The Hidden World'));
  const items = [...current, ...old];
  const fit = assessResearchFit(items, quality(items));
  expect(fit.tier).toBe('strong');
  expect(fit.formatSampleSize).toBe(10);
  expect(fit.narrativeTitleShare).toBe(0.8);
  expect(fit.productionVerified).toBe(false);
});

it('keeps recent explicit off-format evidence despite historical narrative uploads', () => {
  const current = uploads.map((v) => ({ ...v, title: 'Full Movie: The Hidden World' }));
  const old = Array.from({ length: 20 }, (_, i) => video(i + 10, 'The story of ancient sailors'));
  const items = [...current, ...old];
  expect(assessResearchFit(items, quality(items)).tier).toBe('off_format');
});

it('ranks varied multi-channel title evidence above single-channel repeated titles', () => {
  const same = Array.from({ length: 8 }, (_, i) =>
    video(i + 100, 'How the ancient sailors crossed the ocean'),
  );
  function* rows() {
    yield { id: 'a', tier: 'strong' as const, uploads: same };
    yield {
      id: 'b',
      tier: 'strong' as const,
      uploads: [video(200, 'How medieval castles were defended')],
    };
    yield {
      id: 'c',
      tier: 'promising' as const,
      uploads: [video(201, 'Why medieval castles had towers')],
    };
  }
  const result = deriveDiscoveryQueries(rows(), 'en', []);
  expect(result[0]).toMatchObject({
    query: 'medieval castles',
    supportingChannels: 2,
    supportingVideos: 2,
    evidence: 'multi_channel_varied_titles',
  });
  expect(result.find((item) => item.query === 'ancient sailors')?.evidence).toBe('single_channel');
});

it('does not count the same video ID twice across cached channels', () => {
  const shared = video(100, 'How the ancient sailors crossed the ocean');
  const result = deriveDiscoveryQueries(
    [
      { id: 'a', tier: 'strong', uploads: [shared] },
      { id: 'b', tier: 'strong', uploads: [shared] },
    ],
    'en',
    [],
  );
  expect(result).toEqual([]);
});

it('labels matching titles across different video IDs as same-title evidence', () => {
  const result = deriveDiscoveryQueries(
    [
      {
        id: 'a',
        tier: 'strong',
        uploads: [video(100, 'How the ancient sailors crossed the ocean')],
      },
      {
        id: 'b',
        tier: 'strong',
        uploads: [video(101, 'How the ancient sailors crossed the ocean')],
      },
    ],
    'en',
    [],
  );
  expect(result.find((item) => item.query === 'ancient sailors')?.evidence).toBe(
    'multi_channel_same_title',
  );
});

it('selects separate lexical trials without claiming proven markets', () => {
  expect(
    diverseDiscoveryTrials(['ancient sailors', 'ancient sailors crossed', 'medieval castles'], 2),
  ).toEqual(['ancient sailors', 'medieval castles']);
  expect(diverseDiscoveryTrials(['ancient sailors'], 0)).toEqual([]);
});
