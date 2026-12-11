import type { RawVideoCard } from '@hype/shared';
import { expect, it } from 'vitest';
import { crossLanguageEvidence } from './cross-language-evidence.js';

function channel(id: string, titles: string[]) {
  return {
    id,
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
