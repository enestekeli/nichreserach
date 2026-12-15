import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import { ResearchCache, researchCacheKey } from '../src/research-cache.js';
import { monetizationDirectory, writeResearchJson } from '../src/research-io.js';
import {
  compareVisualFingerprints,
  fingerprintImage,
  parseVisualManifest,
  type VisualFingerprint,
} from '../src/visual-fingerprint.js';
import { acquireResearchStage } from '../src/research-stage.js';

const [manifestPath, ...extra] = process.argv.slice(2);
if (!manifestPath || extra.length) {
  throw new Error('Usage: pnpm monetization:visual <local-manifest.json>');
}
acquireResearchStage('visual');
const manifest = resolve(manifestPath);
const now = Date.now();
if (statSync(manifest).size > 1024 * 1024) throw new Error('Manifest exceeds 1 MiB');
const rows = parseVisualManifest(JSON.parse(readFileSync(manifest, 'utf8')), now);
const directory = monetizationDirectory();
const fingerprintSchema = z.object({
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  differenceHash: z.string().regex(/^[a-f0-9]{16}$/),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
const cache = new ResearchCache(resolve(directory, 'thumbnail-cache.json'), 1000, (value) =>
  fingerprintSchema.parse(value),
);
const namespace = JSON.stringify(['dhash-v1', sharp.versions.sharp, sharp.versions.vips]);
const fingerprints: VisualFingerprint[] = [];
const unavailable: { videoId: string; reason: string }[] = [];
for (const row of rows) {
  if (!row.authorized) {
    unavailable.push({ videoId: row.videoId, reason: 'not_authorized' });
    continue;
  }
  try {
    const path = resolve(dirname(manifest), row.file);
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) {
      throw new Error('Invalid image file size or type');
    }
    const bytes = readFileSync(path);
    if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new Error('Invalid image size');
    const key = researchCacheKey(namespace, bytes);
    const digest = createHash('sha256').update(bytes).digest('hex');
    const cached = cache.get(key);
    const hash = cached?.sha256 === digest ? cached : await fingerprintImage(bytes);
    if (hash !== cached) cache.set(key, hash);
    fingerprints.push({
      channelId: row.channelId,
      videoId: row.videoId,
      language: row.language,
      capturedAt: row.capturedAt,
      ...hash,
    });
  } catch {
    unavailable.push({ videoId: row.videoId, reason: 'image_unavailable_or_invalid' });
  }
}
cache.flush();
const path = resolve(directory, 'visual-fingerprints.json');
const report = {
  schema: 'hype-radar.visual-fingerprints.v1',
  createdAt: new Date(now).toISOString(),
  scope: {
    requested: rows.length,
    measured: fingerprints.length,
    unavailable: unavailable.length,
    cache: cache.stats(),
  },
  unavailable,
  fingerprints,
  ...compareVisualFingerprints(fingerprints),
};
writeResearchJson(path, report);
console.log(JSON.stringify({ ...report.scope, candidatePairs: report.candidatePairs, path }));
