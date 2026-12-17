import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';

const sampleSchema = z.object({
  channelId: z.string().regex(/^UC[A-Za-z0-9_-]{22}$/),
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  file: z.string().min(1).max(1000),
  authorized: z.boolean(),
  capturedAt: z.iso.datetime(),
  language: z.string().max(32).nullable(),
});

export type VisualSample = z.infer<typeof sampleSchema>;

export function parseVisualManifest(input: unknown, now: number) {
  const rows = z.array(sampleSchema).max(200).parse(input);
  const ids = new Set<string>();
  for (const row of rows) {
    if (Date.parse(row.capturedAt) > now) throw new Error('Future capture date');
    if (ids.has(row.videoId)) throw new Error('Duplicate video identity');
    ids.add(row.videoId);
  }
  return rows;
}

export interface ImageFingerprint {
  sha256: string;
  differenceHash: string;
  width: number;
  height: number;
}

function hashGrid(pixels: Uint8Array): string {
  if (pixels.length !== 72) throw new Error('Expected 9 by 8 grayscale pixels');
  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = pixels[y * 9 + x] ?? 0;
      const right = pixels[y * 9 + x + 1] ?? 0;
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

export async function fingerprintImage(bytes: Buffer): Promise<ImageFingerprint> {
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) {
    throw new Error('Image exceeds input limits');
  }
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'error' });
  const meta = await image.metadata();
  if (
    !meta.format ||
    !['jpeg', 'png', 'webp'].includes(meta.format) ||
    !meta.width ||
    !meta.height ||
    (meta.pages ?? 1) > 1
  ) {
    throw new Error('Expected a static JPEG, PNG or WebP image');
  }
  const { data, info } = await image
    .rotate()
    .resize(9, 8, { fit: 'fill' })
    .flatten({ background: '#ffffff' })
    .toColourspace('b-w')
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 1) throw new Error('Expected grayscale image');
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    differenceHash: hashGrid(data),
    width: meta.width,
    height: meta.height,
  };
}

export function hammingDistance(a: string, b: string): number {
  if (!/^[a-f0-9]{16}$/.test(a) || !/^[a-f0-9]{16}$/.test(b)) {
    throw new Error('Invalid 64-bit image hash');
  }
  let bits = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let distance = 0;
  while (bits) {
    bits &= bits - 1n;
    distance += 1;
  }
  return distance;
}

export type VisualFingerprint = Omit<VisualSample, 'file' | 'authorized'> & ImageFingerprint;

/** Low Hamming distance is a review hint, not a duplicate-content or ownership verdict. */
export function compareVisualFingerprints(samples: readonly VisualFingerprint[]) {
  if (samples.length > 200) throw new Error('At most 200 images per report');
  const pairs = [];
  let comparedPairs = 0;
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      const left = samples[i];
      const right = samples[j];
      if (!left || !right || left.videoId === right.videoId) continue;
      comparedPairs += 1;
      const distance = hammingDistance(left.differenceHash, right.differenceHash);
      const exactBytes = left.sha256 === right.sha256;
      if (!exactBytes && distance > 6) continue;
      pairs.push({
        left: {
          channelId: left.channelId,
          videoId: left.videoId,
          capturedAt: left.capturedAt,
          language: left.language,
        },
        right: {
          channelId: right.channelId,
          videoId: right.videoId,
          capturedAt: right.capturedAt,
          language: right.language,
        },
        sameChannel: left.channelId === right.channelId,
        differentLanguageTags:
          left.language !== null && right.language !== null && left.language !== right.language,
        exactBytes,
        distance,
        reviewHint: exactBytes ? 'identical_bytes' : 'similar_difference_hash',
      });
    }
  }
  pairs.sort((a, b) => Number(b.exactBytes) - Number(a.exactBytes) || a.distance - b.distance);
  return {
    comparedPairs,
    candidatePairs: pairs.length,
    pairs: pairs.slice(0, 500),
    truncated: pairs.length > 500,
    calibrated: false as const,
    policyComplianceVerified: false as const,
    caveats: [
      'SHA-256 identifies identical files, not ownership.',
      '64-bit grayscale dHash is sensitive to layout and can collide on unrelated images.',
      'Distance <= 6 is an exploratory review threshold, not calibrated.',
      'Language tags are supplied metadata, not verified audio language.',
      'Thumbnails alone do not establish video similarity or copying.',
    ],
  };
}
