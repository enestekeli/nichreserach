import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  type VisualFingerprint,
  compareVisualFingerprints,
  fingerprintImage,
  hammingDistance,
  parseVisualManifest,
} from './visual-fingerprint.js';

const now = Date.parse('2026-12-15T12:00:00Z');
const sample = {
  channelId: 'UCabcdefghijklmnopqrstuv',
  videoId: 'abcdefghijk',
  file: 'thumbnail.png',
  authorized: true,
  capturedAt: '2026-12-15T10:00:00Z',
  language: 'en',
};

async function gradient(reverse = false) {
  const pixels = Buffer.alloc(72);
  for (let i = 0; i < pixels.length; i++) {
    const x = i % 9;
    pixels[i] = (reverse ? 8 - x : x) * 25;
  }
  return sharp(pixels, { raw: { width: 9, height: 8, channels: 1 } })
    .png()
    .toBuffer();
}

describe('thumbnail fingerprinting', () => {
  it('produces stable byte hashes and 64-bit directional image hashes', async () => {
    const bytes = await gradient();
    const first = await fingerprintImage(bytes);
    expect(await fingerprintImage(bytes)).toEqual(first);
    expect(first.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(first.differenceHash).toBe('0000000000000000');
    const reverse = await fingerprintImage(await gradient(true));
    expect(hammingDistance(first.differenceHash, reverse.differenceHash)).toBe(64);
  });

  it('distinguishes exact bytes from structurally similar image hashes', async () => {
    const original = await gradient();
    const resized = await sharp(original).resize(90, 80).png().toBuffer();
    const a = await fingerprintImage(original);
    const b = await fingerprintImage(resized);
    expect(a.sha256).not.toBe(b.sha256);
    expect(hammingDistance(a.differenceHash, b.differenceHash)).toBeLessThanOrEqual(6);
  });

  it('handles RGB and transparent PNG images without channel-count confusion', async () => {
    const bytes = await sharp({
      create: { width: 20, height: 20, channels: 4, background: '#ff000080' },
    })
      .png()
      .toBuffer();
    expect((await fingerprintImage(bytes)).differenceHash).toMatch(/^[a-f0-9]{16}$/);
  });

  it('rejects malformed images and invalid hash strings', async () => {
    await expect(fingerprintImage(Buffer.from('not an image'))).rejects.toThrow();
    expect(() => hammingDistance('invalid', '0000000000000000')).toThrow();
    expect(hammingDistance('0000000000000000', '0000000000000001')).toBe(1);
  });

  it('requires unique video identity and valid capture time', () => {
    expect(parseVisualManifest([sample], now)).toHaveLength(1);
    expect(() => parseVisualManifest([sample, sample], now)).toThrow();
    expect(() =>
      parseVisualManifest([{ ...sample, capturedAt: '2027-01-01T00:00:00Z' }], now),
    ).toThrow();
  });

  it('reports candidate pairs and separates cross-channel evidence from verdicts', async () => {
    const hash = await fingerprintImage(await gradient());
    const a: VisualFingerprint = {
      channelId: sample.channelId,
      videoId: sample.videoId,
      capturedAt: sample.capturedAt,
      language: 'en',
      ...hash,
    };
    const result = compareVisualFingerprints([
      a,
      {
        ...a,
        channelId: 'UC1234567890123456789012',
        videoId: 'abcdefghij2',
        language: 'es',
      },
      {
        ...a,
        videoId: 'abcdefghij3',
        differenceHash: 'ffffffffffffffff',
        sha256: 'f'.repeat(64),
      },
    ]);
    expect(result.comparedPairs).toBe(3);
    expect(result.candidatePairs).toBe(1);
    expect(result.pairs[0]?.exactBytes).toBe(true);
    expect(result.pairs[0]?.sameChannel).toBe(false);
    expect(result.pairs[0]?.differentLanguageTags).toBe(true);
    expect(result.policyComplianceVerified).toBe(false);
  });
});
