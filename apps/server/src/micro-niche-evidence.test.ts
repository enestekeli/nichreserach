import type { RawVideoCard } from '@hype/shared';
import { expect, it } from 'vitest';
import { buildMicroNicheEvidence } from './micro-niche-evidence.js';

function channel(id: string, titles: string[]) {
  const uploads: RawVideoCard[] = titles.map((title, i) => ({
    videoId: id + i,
    title,
    channelId: id,
    channelName: id,
    kind: 'video',
    durationSec: 1500,
    viewsApprox: 20000,
    publishedAgeDays: 5,
    thumbnailUrl: null,
    sourceNodeType: 'test',
  }));
  return { id, tier: 'strong', uploads };
}

it('requires repeated distinct titles and a different title on a second channel', () => {
  const a = channel('a', [
    'How the Roman soldiers built wooden bridges',
    'Why the Roman soldiers carried heavy shields',
  ]);
  const b = channel('b', ['How the Roman soldiers crossed the river']);
  const result = buildMicroNicheEvidence([a, b]);
  const row = result.candidates.find((item) => item.phrase === 'roman soldiers');
  expect(row).toMatchObject({
    channelIds: ['a', 'b'],
    distinctTitles: 3,
    competition: 'unmeasured',
    independentOwnershipVerified: false,
  });
  expect(buildMicroNicheEvidence([a]).candidates).toEqual([]);
});

it('does not turn repeated exact titles or shared video IDs into market evidence', () => {
  const title = 'How the Roman soldiers built wooden bridges';
  const a = channel('a', [title, title, title]);
  const b = channel('b', [title, title]);
  const result = buildMicroNicheEvidence([a, b]);
  expect(result.candidates).toEqual([]);
  expect(result.repeatedTitleOnly).toBeGreaterThan(0);
  const shared = channel('b', ['Why the Roman soldiers crossed the river']);
  if (shared.uploads[0] && a.uploads[0]) shared.uploads[0].videoId = a.uploads[0].videoId;
  expect(buildMicroNicheEvidence([a, shared]).candidates).toEqual([]);
});

it('ignores weak and immature video evidence and duplicate channel rows', () => {
  const a = channel('a', [
    'How the Roman soldiers built wooden bridges',
    'Why the Roman soldiers carried heavy shields',
  ]);
  const b = channel('b', ['How the Roman soldiers crossed the river']);
  expect(buildMicroNicheEvidence([a, a, b]).candidates).toEqual([]);
  expect(
    buildMicroNicheEvidence([
      a,
      { ...b, uploads: b.uploads.map((v) => ({ ...v, viewsApprox: 4999 })) },
    ]).candidates,
  ).toEqual([]);
});
