import { describe, expect, it } from 'vitest';
import { benchmarkMedia } from './media-benchmark.js';

const createdAt = '2026-12-15T00:00:00.000Z';
const now = Date.parse(createdAt);
const ids = ['abcdefghijk', 'abcdefghij2', 'abcdefghij3', 'abcdefghij4'];
const thumb = {
  schema: 'hype-radar.visual-fingerprints.v1',
  createdAt,
  fingerprints: ids.slice(0, 3).map((videoId, i) => ({
    channelId: 'UCabcdefghijklmnopqrstuv',
    videoId,
    language: 'en',
    capturedAt: createdAt,
    width: 1280,
    height: 720,
    sha256: String(i).repeat(64),
    differenceHash: i === 2 ? 'ffffffffffffffff' : '0000000000000000',
  })),
};
function label(a: number, b: number, value: string) {
  return {
    leftVideoId: ids[a],
    rightVideoId: ids[b],
    modality: 'thumbnail',
    label: value,
    reviewedAt: createdAt,
    evidenceUrl: 'https://example.com/review',
  };
}

describe('visual benchmark', () => {
  it('counts false positives, false negatives and missing evidence separately', () => {
    const result = benchmarkMedia(
      {
        labels: [
          label(0, 1, 'different'),
          label(0, 2, 'similar'),
          label(1, 2, 'different'),
          label(0, 3, 'similar'),
        ],
        thumbnails: thumb,
        frames: null,
      },
      now,
    );
    const metrics = result.thumbnailThresholds.find((row) => row.threshold === 6);
    expect(metrics).toMatchObject({ fp: 1, fn: 1, tn: 1, tp: 0, missing: 1, evaluated: 3 });
    expect(metrics?.falsePositiveRate).toBe(0.5);
    expect(metrics?.recall).toBe(0);
  });

  it('does not report a perfect score for empty labels', () => {
    const result = benchmarkMedia({ labels: [], thumbnails: null, frames: null }, now);
    expect(result.thumbnailThresholds[0]?.precision).toBeNull();
    expect(result.frames.recall).toBeNull();
    expect(result.calibrated).toBe(false);
  });

  it('rejects reversed duplicate labels', () => {
    expect(() =>
      benchmarkMedia(
        {
          labels: [label(0, 1, 'similar'), label(1, 0, 'different')],
          thumbnails: thumb,
          frames: null,
        },
        now,
      ),
    ).toThrow();
  });
});
