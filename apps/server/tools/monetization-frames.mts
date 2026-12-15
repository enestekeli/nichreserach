import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { extractVideoFrames, probeVideoDuration } from '../src/local-frame-extraction.js';
import { monetizationDirectory, writeResearchJson } from '../src/research-io.js';
import { compareVideoFrames, MAX_VIDEOS, type VideoFrames } from '../src/video-frame-research.js';
import { parseVisualManifest } from '../src/visual-fingerprint.js';
import { acquireResearchStage } from '../src/research-stage.js';

const [manifestPath, ...extra] = process.argv.slice(2);
if (!manifestPath || extra.length) {
  throw new Error('Usage: pnpm monetization:frames <local-video-manifest.json>');
}
acquireResearchStage('frames');
const manifest = resolve(manifestPath);
const now = Date.now();
if (statSync(manifest).size > 1024 * 1024) throw new Error('Manifest exceeds 1 MiB');
const rows = parseVisualManifest(JSON.parse(readFileSync(manifest, 'utf8')), now);
if (rows.length > MAX_VIDEOS) throw new Error('At most 12 videos per run');
const videos: VideoFrames[] = [];
const coverage = [];
for (const row of rows) {
  if (!row.authorized) {
    coverage.push({ videoId: row.videoId, state: 'not_authorized' });
    continue;
  }
  try {
    const path = resolve(dirname(manifest), row.file);
    const info = statSync(path);
    if (!info.isFile() || info.size > 8 * 1024 ** 3) {
      throw new Error('Expected a local video file within the 8 GiB limit');
    }
    const durationSec = probeVideoDuration(path);
    const result = await extractVideoFrames(path, durationSec);
    videos.push({
      channelId: row.channelId,
      videoId: row.videoId,
      language: row.language,
      capturedAt: row.capturedAt,
      durationSec,
      frames: result.frames,
    });
    coverage.push({
      videoId: row.videoId,
      state: result.frames.length === 16 ? 'measured' : 'partial',
      extracted: result.frames.length,
      failedSlots: result.failedSlots,
      unattemptedSlots: result.unattemptedSlots,
    });
  } catch {
    coverage.push({ videoId: row.videoId, state: 'unavailable_or_invalid' });
  }
}
const directory = monetizationDirectory();
const path = resolve(directory, 'video-frame-research.json');
const report = {
  schema: 'hype-radar.video-frame-research.v1',
  createdAt: new Date(now).toISOString(),
  requestedVideos: rows.length,
  coverage,
  videos,
  ...compareVideoFrames(videos),
};
writeResearchJson(path, report);
console.log(JSON.stringify({ requested: rows.length, analyzed: videos.length, path }));
