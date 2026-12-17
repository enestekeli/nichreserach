import { createHash } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import sharp from 'sharp';
import { z } from 'zod';
import {
  extractVideoFrames,
  frameEngineIdentity,
  probeVideoDuration,
} from './local-frame-extraction.js';
import { ResearchCache, researchCacheKey } from './research-cache.js';
import { FRAME_SAMPLES, frameSchedule } from './video-frame-research.js';

const entry = z.object({
  durationSec: z.number().min(480).max(3600),
  frames: z
    .array(
      z.object({
        slot: z
          .number()
          .int()
          .min(0)
          .max(FRAME_SAMPLES - 1),
        requestedSec: z.number(),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
        differenceHash: z.string().regex(/^[a-f0-9]{16}$/),
      }),
    )
    .length(FRAME_SAMPLES),
});

export function createFrameCache(path: string) {
  return new ResearchCache(path, 250, (value) => {
    const data = entry.parse(value);
    const positions = frameSchedule(data.durationSec);
    if (
      data.frames.some(
        (frame, i) => frame.slot !== i || frame.requestedSec !== positions[i]?.requestedSec,
      )
    ) {
      return null;
    }
    return data;
  });
}

async function fileDigest(path: string) {
  const before = statSync(path, { bigint: true });
  if (!before.isFile() || before.size > 8n * 1024n ** 3n) throw new Error('Invalid video file');
  const hash = createHash('sha256');
  let bytes = 0n;
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) {
    bytes += BigInt(chunk.length);
    if (bytes > before.size) throw new Error('Video grew during hashing');
    hash.update(chunk);
  }
  const after = statSync(path, { bigint: true });
  if (
    bytes !== before.size ||
    before.size !== after.size ||
    before.mtimeNs !== after.mtimeNs ||
    before.ctimeNs !== after.ctimeNs ||
    before.ino !== after.ino
  ) {
    throw new Error('Video changed during hashing');
  }
  return hash.digest('hex');
}

export async function cachedVideoFrames(
  path: string,
  cache: ReturnType<typeof createFrameCache>,
  engineIdentity = frameEngineIdentity,
) {
  const namespace = JSON.stringify([
    'frame-dhash-v2',
    engineIdentity(),
    sharp.versions.sharp,
    sharp.versions.vips,
  ]);
  const digest = await fileDigest(path);
  const key = researchCacheKey(namespace, digest);
  const cached = cache.get(key);
  if (cached) {
    return { ...cached, failedSlots: [], unattemptedSlots: 0, cacheHit: true };
  }
  const durationSec = probeVideoDuration(path);
  const result = await extractVideoFrames(path, durationSec);
  if ((await fileDigest(path)) !== digest) throw new Error('Video changed during extraction');
  if (result.frames.length === FRAME_SAMPLES)
    cache.set(key, { durationSec, frames: result.frames });
  return { durationSec, ...result, cacheHit: false };
}
