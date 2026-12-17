import { expect, it } from 'vitest';
import { buildCompetitorEvidence } from './competitor-evidence.js';
import { frameSchedule } from './video-frame-research.js';

const now = Date.parse('2026-12-17T12:00:00Z');
const capturedAt = '2026-12-17T10:00:00Z';
const a = 'UCabcdefghijklmnopqrstuv';
const b = 'UC1234567890123456789012';
const left = ['abcdefghijk', 'abcdefghij2', 'abcdefghij3'];
const right = ['12345678901', '12345678902', '12345678903'];
const pool = [
  { id: a, videos: left.map((videoId) => ({ videoId, channelId: a })) },
  { id: b, videos: right.map((videoId) => ({ videoId, channelId: b })) },
];
const metadata = [
  {
    channelIds: [a, b] as [string, string],
    matches: left.map((id, i) => ({
      videoIds: [id, right[i] ?? ''] as [string, string],
      earlierVideoId: id,
    })),
  },
];
const hash = { sha256: 'a'.repeat(64), differenceHash: 'aaaaaaaaaaaaaaaa' };
const images = {
  schema: 'hype-radar.visual-fingerprints.v1',
  createdAt: capturedAt,
  fingerprints: [
    { channelId: a, videoId: left[0], language: 'en' },
    { channelId: b, videoId: right[0], language: 'tr' },
  ].map((row) => ({ ...row, ...hash, capturedAt, width: 1280, height: 720 })),
};
const frames = {
  schema: 'hype-radar.video-frame-research.v1',
  createdAt: capturedAt,
  videos: images.fingerprints.map((row) => ({
    ...row,
    durationSec: 1500,
    frames: frameSchedule(1500).map((slot) => ({ ...slot, ...hash })),
  })),
};

it('recomputes visual matches and deduplicates exact and near metadata edges', () => {
  const report = buildCompetitorEvidence(
    pool,
    metadata,
    metadata,
    { thumbnails: images, frames },
    now,
  );
  expect(report.counts.candidatePairs).toBe(1);
  expect(report.pairs[0]).toMatchObject({
    thumbnailMeasured: 1,
    thumbnailCandidates: 1,
    frameMeasured: 1,
    frameCandidates: 1,
    copyingVerified: false,
  });
  expect(report.pairs[0]?.matches).toHaveLength(3);
});

it('keeps missing and invalid modalities separate from negative comparisons', () => {
  const report = buildCompetitorEvidence(
    pool,
    metadata,
    [],
    { thumbnails: { schema: 'invalid' }, frames: null },
    now,
  );
  expect(report.sources).toEqual({ thumbnails: 'invalid', frames: 'missing', audio: 'missing' });
  expect(report.pairs[0]?.matches.every((row) => !row.thumbnail && !row.frames)).toBe(true);
});

it('rejects conflicting ownership and ambiguous metadata counterparts', () => {
  const wrong = {
    ...images,
    fingerprints: images.fingerprints.map((row) => ({ ...row, channelId: b })),
  };
  const report = buildCompetitorEvidence(pool, metadata, [], { thumbnails: wrong, frames }, now);
  expect(report.counts.conflictingMediaRows).toBe(1);
  expect(report.pairs[0]?.thumbnailMeasured).toBe(0);
  const ambiguous = [
    {
      channelIds: [a, b] as [string, string],
      matches: [
        { videoIds: [left[0] ?? '', right[1] ?? ''] as [string, string], earlierVideoId: null },
      ],
    },
  ];
  const result = buildCompetitorEvidence(
    pool,
    metadata,
    ambiguous,
    { thumbnails: null, frames: null },
    now,
  );
  expect(result.counts.ambiguousEdges).toBe(3);
  expect(result.pairs).toEqual([]);
});

it('joins audio fingerprints only to their matching metadata identities', () => {
  const audio = {
    schema: 'hype-radar.audio-fingerprints.v1',
    createdAt: capturedAt,
    videos: images.fingerprints.map((row) => ({
      channelId: row.channelId,
      videoId: row.videoId,
      capturedAt,
      durationSec: 1500,
      samples: [0, 1, 2, 3].map((slot) => ({
        slot,
        sha256: String(slot).repeat(64),
      })),
    })),
  };
  const report = buildCompetitorEvidence(
    pool,
    metadata,
    [],
    { thumbnails: null, frames: null, audio },
    now,
  );
  expect(report.sources.audio).toBe('loaded');
  expect(report.pairs[0]?.audioMeasured).toBe(1);
  expect(report.pairs[0]?.audioCandidates).toBe(1);
});
