import { spawnSync } from 'node:child_process';
import { extname, isAbsolute } from 'node:path';
import { frameSchedule, type SampledFrame } from './video-frame-research.js';
import { fingerprintImage } from './visual-fingerprint.js';

function inputFormat(path: string) {
  if (!isAbsolute(path)) throw new Error('Expected an absolute local video path');
  switch (extname(path).toLowerCase()) {
    case '.mp4':
    case '.mov':
      return 'mov';
    case '.mkv':
    case '.webm':
      return 'matroska';
    default:
      throw new Error('Unsupported local video container');
  }
}

function run(executable: string, args: string[], timeout: number): Buffer {
  const result = spawnSync(executable, args, {
    timeout,
    killSignal: 'SIGKILL',
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error || result.status !== 0 || !result.stdout.length) {
    throw new Error(`${executable} did not return a usable result`);
  }
  return result.stdout;
}

export function frameEngineIdentity() {
  return ['ffmpeg', 'ffprobe'].map((name) => run(name, ['-version'], 5000).toString('utf8'));
}

export function probeVideoDuration(path: string): number {
  const output = run(
    'ffprobe',
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-f',
      inputFormat(path),
      '-show_entries',
      'format=duration',
      '-of',
      'json',
      path,
    ],
    10_000,
  );
  const result = JSON.parse(output.toString('utf8')) as { format?: { duration?: string } };
  const duration = Number(result.format?.duration);
  frameSchedule(duration);
  return duration;
}

export async function extractVideoFrames(path: string, durationSec: number) {
  const format = inputFormat(path);
  const frames: SampledFrame[] = [];
  const failedSlots: number[] = [];
  for (const position of frameSchedule(durationSec)) {
    try {
      const bytes = run(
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
          '2',
          '-filter_threads',
          '1',
          '-ss',
          String(position.requestedSec),
          '-i',
          path,
          '-map',
          '0:V:0',
          '-frames:v',
          '1',
          '-an',
          '-sn',
          '-dn',
          '-vf',
          'scale=320:180',
          '-threads',
          '1',
          '-c:v',
          'png',
          '-f',
          'image2pipe',
          'pipe:1',
        ],
        15_000,
      );
      const hash = await fingerprintImage(bytes);
      frames.push({
        ...position,
        sha256: hash.sha256,
        differenceHash: hash.differenceHash,
      });
    } catch {
      failedSlots.push(position.slot);
      // Stop after three failures: a damaged or unsupported file should not monopolize the worker.
      if (failedSlots.length >= 3) break;
    }
  }
  return { frames, failedSlots, unattemptedSlots: 16 - frames.length - failedSlots.length };
}
