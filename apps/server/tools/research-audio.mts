import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import {
  AUDIO_RATE,
  AUDIO_SECONDS,
  audioReportSchema,
  audioSchedule,
  type AudioVideo,
  fingerprintPcm,
} from '../src/audio-fingerprint.js';
import { probeVideoDuration } from '../src/local-frame-extraction.js';
import { monetizationDirectory, readResearchJson, writeResearchJson } from '../src/research-io.js';
import { acquireResearchStage } from '../src/research-stage.js';
import { parseVisualManifest } from '../src/visual-fingerprint.js';

const [manifestPath, ...extra] = process.argv.slice(2);
if (!manifestPath || extra.length) throw new Error('Usage: pnpm research:audio <manifest.json>');
acquireResearchStage('audio');
const manifest = resolve(manifestPath);
const now = Date.now();
const rows = parseVisualManifest(readResearchJson(manifest, 1024 * 1024), now);
if (rows.length > 12) throw new Error('At most 12 videos');
const videos: AudioVideo[] = [];
const unavailable: { videoId: string; reason: string }[] = [];
for (const row of rows) {
  if (!row.authorized) {
    unavailable.push({ videoId: row.videoId, reason: 'not_authorized' });
    continue;
  }
  try {
    const path = resolve(dirname(manifest), row.file);
    const info = statSync(path);
    if (!info.isFile() || info.size > 8 * 1024 ** 3) throw new Error('Invalid local file');
    const durationSec = probeVideoDuration(path);
    const format = ['.mp4', '.mov'].includes(extname(path).toLowerCase()) ? 'mov' : 'matroska';
    const samples: AudioVideo['samples'] = [];
    let failures = 0;
    for (const position of audioSchedule(durationSec)) {
      const result = spawnSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-nostdin',
          '-protocol_whitelist',
          'file',
          '-f',
          format,
          '-threads',
          '1',
          '-ss',
          String(position.startSec),
          '-i',
          path,
          '-map',
          '0:a:0',
          '-t',
          String(AUDIO_SECONDS),
          '-vn',
          '-sn',
          '-dn',
          '-ac',
          '1',
          '-ar',
          String(AUDIO_RATE),
          '-c:a',
          'pcm_s16le',
          '-f',
          's16le',
          'pipe:1',
        ],
        {
          timeout: 15000,
          killSignal: 'SIGKILL',
          maxBuffer: 1024 * 1024,
          windowsHide: true,
          shell: false,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      if (result.error || result.status !== 0) {
        if (++failures >= 3) break;
        continue;
      }
      const sha256 = fingerprintPcm(result.stdout);
      if (sha256) samples.push({ slot: position.slot, sha256 });
    }
    videos.push({
      channelId: row.channelId,
      videoId: row.videoId,
      capturedAt: row.capturedAt,
      durationSec,
      samples,
    });
  } catch {
    unavailable.push({ videoId: row.videoId, reason: 'unavailable_or_invalid' });
  }
}
const report = audioReportSchema.parse({
  schema: 'hype-radar.audio-fingerprints.v1',
  createdAt: new Date(now).toISOString(),
  videos,
});
const path = resolve(monetizationDirectory(), 'audio-fingerprints.json');
writeResearchJson(path, { ...report, requested: rows.length, unavailable });
console.log(JSON.stringify({ requested: rows.length, measured: videos.length, path }));
