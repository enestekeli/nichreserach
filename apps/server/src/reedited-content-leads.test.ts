import type { RawVideoCard } from '@hype/shared';
import { expect, it } from 'vitest';
import { buildReeditedContentLeads } from './reedited-content-leads.js';

const now = Date.parse('2026-12-16T00:00:00Z');

function sample(id: string, titles: string[], offset: number, age: number) {
  return {
    id,
    snapshotAt: now,
    videos: titles.map(
      (title, i): RawVideoCard => ({
        videoId: id + i,
        title,
        channelId: id,
        channelName: id,
        kind: 'video',
        durationSec: 1501 + i * 20 + offset,
        viewsApprox: 20000,
        publishedAgeDays: age,
        thumbnailUrl: null,
        sourceNodeType: 'test',
      }),
    ),
  };
}

const en = sample(
  'a',
  [
    'How the Titanic was built and why it sank',
    'What the Pompeii disaster was like for the people',
    'How the Roman soldiers lived and worked',
  ],
  0,
  30,
);
const tr = sample(
  'b',
  [
    'Titanic nasıl inşa edildi ve neden battı',
    'Pompei şehrinde yaşam nasıl sona erdi',
    'Roma askerleri nasıl yaşadı ve çalıştı',
  ],
  2,
  5,
);

it('finds repeated near-duration multilingual anchor matches without asserting copying', () => {
  const report = buildReeditedContentLeads([en, tr]);
  expect(report.candidateCount).toBe(1);
  expect(report.pairs[0]).toMatchObject({
    channelIds: ['a', 'b'],
    editedMatches: 3,
    chronology: 'left_earlier_hint',
    copyingVerified: false,
  });
  expect(report.pairs[0]?.matches).toHaveLength(3);
});

it('rejects same-language or exact-only pairs and out-of-window duration differences', () => {
  const titles = en.videos.map((v) => v.title);
  expect(buildReeditedContentLeads([en, sample('b', titles, 2, 5)]).candidateCount).toBe(0);
  const translated = tr.videos.map((v) => v.title);
  expect(buildReeditedContentLeads([en, sample('b', translated, 0, 5)]).candidateCount).toBe(0);
  expect(buildReeditedContentLeads([en, sample('b', translated, 4, 5)]).candidateCount).toBe(0);
});

it('removes ambiguous counterpart edges rather than choosing the nearest match', () => {
  const first = tr.videos[0];
  if (!first) throw new Error('Missing fixture');
  const duplicate = { ...first, videoId: 'another', durationSec: 1502 };
  const report = buildReeditedContentLeads([en, { ...tr, videos: [...tr.videos, duplicate] }]);
  expect(report.ambiguousEdges).toBe(2);
  expect(report.candidateCount).toBe(0);
});

it('uses observation time, excludes shared IDs, and does not resolve mixed chronology', () => {
  const mixed = {
    ...tr,
    videos: tr.videos.map((v, i) => ({ ...v, publishedAgeDays: i === 0 ? 50 : 5 })),
  };
  expect(buildReeditedContentLeads([en, mixed]).pairs[0]?.chronology).toBe('mixed');
  const shared = {
    ...tr,
    videos: tr.videos.map((v, i) => ({ ...v, videoId: i === 0 ? 'a0' : v.videoId })),
  };
  expect(buildReeditedContentLeads([en, shared]).candidateCount).toBe(0);
  expect(buildReeditedContentLeads([en, en, tr]).candidateCount).toBe(0);
});
