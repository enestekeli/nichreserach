import type { RawVideoCard } from '@hype/shared';
import { expect, it } from 'vitest';
import { crossLanguageEvidence } from './cross-language-evidence.js';

function channel(id: string, titles: string[]) {
  return {
    id,
    snapshotAt: Date.parse('2026-12-16T00:00:00Z'),
    videos: titles.map(
      (title, i): RawVideoCard => ({
        videoId: id + i,
        title,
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

const en = channel('a', [
  'How the Titanic was built and why it sank',
  'What the Pompeii disaster was like for the people',
  'How the soldiers lived and worked',
]);
const tr = channel('b', [
  'Titanic nasıl inşa edildi ve neden battı',
  'Pompeii şehrinde yaşam nasıl sona erdi',
  'Askerler nasıl yaşadı ve çalıştı',
]);

it('requires three distinct duration matches and two cross-language title anchors', () => {
  const report = crossLanguageEvidence([en, tr]);
  expect(report.candidateCount).toBe(1);
  expect(report.pairs[0]?.anchoredMatches).toBe(2);
  expect(report.pairs[0]?.matches).toHaveLength(3);
  expect(crossLanguageEvidence([en, { ...tr, videos: tr.videos.slice(0, 2) }]).candidateCount).toBe(
    0,
  );
});

it('does not infer copies from durations or same-language titles alone', () => {
  const unrelated = channel('b', [
    'Şehirde yaşam nasıl değişti ve gelişti',
    'İnsanlar neden burada yaşamak istedi',
    'Askerler nasıl yaşadı ve çalıştı',
  ]);
  expect(crossLanguageEvidence([en, unrelated]).candidateCount).toBe(0);
  expect(
    crossLanguageEvidence([
      en,
      channel(
        'b',
        en.videos.map((v) => v.title),
      ),
    ]).candidateCount,
  ).toBe(0);
});

it('exposes approximate publication order only for a substantial age gap', () => {
  const older = {
    ...en,
    videos: en.videos.map((video) => ({ ...video, publishedAgeDays: 30 })),
  };
  const report = crossLanguageEvidence([older, tr]);
  expect(report.pairs[0]?.matches[0]?.earlierVideoId).toBe('a0');
  expect(report.pairs[0]?.matches[0]?.publishedAgeDays).toEqual([30, 5]);
  expect(crossLanguageEvidence([en, tr]).pairs[0]?.matches[0]?.earlierVideoId).toBeNull();
});

it('uses the observation timestamps instead of comparing raw video ages', () => {
  const laterSnapshot = {
    ...en,
    snapshotAt: en.snapshotAt + 40 * 86_400_000,
    videos: en.videos.map((video) => ({ ...video, publishedAgeDays: 30 })),
  };
  expect(crossLanguageEvidence([laterSnapshot, tr]).pairs[0]?.matches[0]?.earlierVideoId).toBe(
    'b0',
  );
  expect(
    crossLanguageEvidence([{ ...laterSnapshot, snapshotAt: null }, tr]).pairs[0]?.matches[0]
      ?.earlierVideoId,
  ).toBeNull();
});

it('does not inflate leads with duplicate channel snapshots or foreign channel videos', () => {
  expect(crossLanguageEvidence([en, en, tr]).candidateCount).toBe(0);
  const foreign = {
    ...tr,
    videos: tr.videos.map((video) => ({ ...video, channelId: 'foreign' })),
  };
  expect(crossLanguageEvidence([en, foreign]).candidateCount).toBe(0);
});
