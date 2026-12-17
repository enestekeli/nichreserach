import { createHash } from 'node:crypto';
import { z } from 'zod';

export const AUDIO_SLOTS = 8;
export const AUDIO_RATE = 8000;
export const AUDIO_SECONDS = 8;

const sampleSchema = z.object({
  slot: z
    .number()
    .int()
    .min(0)
    .max(AUDIO_SLOTS - 1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

const videoSchema = z
  .object({
    channelId: z.string().regex(/^UC[A-Za-z0-9_-]{22}$/),
    videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
    capturedAt: z.iso.datetime(),
    durationSec: z.number().min(480).max(3600),
    samples: z.array(sampleSchema).max(AUDIO_SLOTS),
  })
  .refine((row) => new Set(row.samples.map((sample) => sample.slot)).size === row.samples.length);

export const audioReportSchema = z.object({
  schema: z.literal('hype-radar.audio-fingerprints.v1'),
  createdAt: z.iso.datetime(),
  videos: z.array(videoSchema).max(12),
});

export type AudioVideo = z.infer<typeof videoSchema>;

export function audioSchedule(durationSec: number) {
  if (!Number.isFinite(durationSec) || durationSec < 480 || durationSec > 3600) {
    throw new Error('Invalid audio duration');
  }
  return Array.from({ length: AUDIO_SLOTS }, (_, slot) => ({
    slot,
    startSec: Math.round(((slot + 0.5) * durationSec * 1000) / AUDIO_SLOTS) / 1000,
  }));
}

/** Exact decoded PCM only; silence and nearly constant signals are not evidence. */
export function fingerprintPcm(bytes: Buffer) {
  const n = AUDIO_RATE * AUDIO_SECONDS;
  if (bytes.length !== n * 2) return null;
  let sum = 0;
  let squares = 0;
  let changes = 0;
  let prior = bytes.readInt16LE(0);
  for (let i = 0; i < n; i++) {
    const value = bytes.readInt16LE(i * 2);
    sum += value;
    squares += value * value;
    if (Math.abs(value - prior) >= 64) changes++;
    prior = value;
  }
  const variance = squares / n - (sum / n) ** 2;
  if (variance < 256 ** 2 || changes < n / 100) return null;
  return createHash('sha256').update(bytes).digest('hex');
}

export function compareAudioSamples(left: AudioVideo, right: AudioVideo) {
  const a = new Set(left.samples.map((row) => row.sha256));
  const b = new Set(right.samples.map((row) => row.sha256));
  const sharedHashes = [...a].filter((hash) => b.has(hash)).length;
  const enoughCoverage = a.size >= 4 && b.size >= 4;
  return {
    leftDistinctSamples: a.size,
    rightDistinctSamples: b.size,
    sharedHashes,
    enoughCoverage,
    reviewCandidate: enoughCoverage && sharedHashes >= 2,
  };
}
