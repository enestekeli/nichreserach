import { describe, expect, it } from 'vitest';
import { buildMediaReview } from './media-review.js';

const now = Date.parse('2026-12-15T12:00:00Z');
const createdAt = '2026-12-15T10:00:00Z';
const a = { channelId: 'UCabcdefghijklmnopqrstuv', videoId: 'abcdefghijk', language: 'en' };
const b = { channelId: 'UC1234567890123456789012', videoId: 'abcdefghij2', language: 'es' };
const hash = { sha256: 'a'.repeat(64), differenceHash: 'aaaaaaaaaaaaaaaa' };
const thumb = {
  schema: 'hype-radar.visual-fingerprints.v1',
  createdAt,
  fingerprints: [a, b].map((row) => ({
    ...row,
    ...hash,
    capturedAt: createdAt,
    width: 1280,
    height: 720,
  })),
};
const script = {
  schema: 'hype-radar.case-semantic.v1',
  createdAt,
  model: 'bge-m3',
  pairs: [
    {
      left: b,
      right: a,
      hook30Cosine: 0.8,
      hook60Cosine: 0.7,
      bodyMeanCosine: 0.9,
      bodyWindowsCompared: 4,
    },
  ],
};

describe('combined media review', () => {
  it('joins reversed pairs by exact IDs and attaches caption track evidence', () => {
    const report = buildMediaReview({ thumbnails: thumb, frames: null, semantic: script }, now);
    expect(report.candidatePairs).toBe(1);
    expect(report.pairs[0]?.crossChannel).toBe(true);
    expect(report.pairs[0]?.crossLanguageCaptionTracks).toBe(true);
    expect(report.pairs[0]?.scriptTracks[0]?.bodyMeanCosine).toBe(0.9);
    expect(report.pairs[0]?.video).toBeNull();
    expect(report.policyComplianceVerified).toBe(false);
  });

  it('keeps absent reports and unknown similarities explicit', () => {
    const report = buildMediaReview({ thumbnails: thumb, frames: null, semantic: null }, now);
    expect(report.sources.semantic).toBeNull();
    expect(report.pairs[0]?.scriptTracks).toEqual([]);
    expect(report.pairs[0]?.reviewType).toBe('thumbnail_only');
  });

  it('excludes IDs with inconsistent ownership across reports', () => {
    const wrong = {
      ...script,
      pairs: [{ ...script.pairs[0], left: b, right: { ...a, channelId: b.channelId } }],
    };
    const report = buildMediaReview({ thumbnails: thumb, frames: null, semantic: wrong }, now);
    expect(report.conflictingVideoIds).toEqual([a.videoId]);
    expect(report.candidatePairs).toBe(0);
  });

  it('counts distinct matched thumbnails within a channel', () => {
    const same = {
      ...thumb,
      fingerprints: thumb.fingerprints.map((row) => ({ ...row, channelId: a.channelId })),
    };
    const report = buildMediaReview({ thumbnails: same, frames: null, semantic: null }, now);
    expect(report.channelThumbnailPatterns[0]?.sampled).toBe(2);
    expect(report.channelThumbnailPatterns[0]?.matchedVideos).toBe(2);
    expect(report.channelThumbnailPatterns[0]?.observedMatchedShare).toBe(1);
  });

  it('rejects a future report and malformed hashes', () => {
    expect(() =>
      buildMediaReview(
        {
          thumbnails: { ...thumb, createdAt: '2027-01-01T00:00:00Z' },
          frames: null,
          semantic: null,
        },
        now,
      ),
    ).toThrow();
    const malformed = {
      ...thumb,
      fingerprints: thumb.fingerprints.map((row) => ({ ...row, differenceHash: 'invalid' })),
    };
    expect(() =>
      buildMediaReview({ thumbnails: malformed, frames: null, semantic: null }, now),
    ).toThrow();
  });
});
