import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { openTranscriptStore } from '@hype/db';
import { researchTranscriptsDb } from '../src/research-io.js';
import { acquireResearchStage } from '../src/research-stage.js';
import { normalizeJson3 } from '../src/transcript-normalize.js';

const executable = process.env.HYPE_YTDLP ?? 'yt-dlp';
const [command, ...args] = process.argv.slice(2);
const validId = (id: string) => /^[A-Za-z0-9_-]{11}$/.test(id);
const validLanguage = (language: string) => /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(language);
const source = 'yt-dlp: requested-language manual-or-auto captions';

function download(videoId: string, language: string) {
  const temp = mkdtempSync(join(tmpdir(), 'hype-transcript-'));
  try {
    const result = spawnSync(
      executable,
      [
        '--ignore-config',
        '--no-playlist',
        '--skip-download',
        '--write-subs',
        '--write-auto-subs',
        '--sub-langs',
        `^${language}$`,
        '--sub-format',
        'json3',
        '--retries',
        '0',
        '--extractor-retries',
        '0',
        '--socket-timeout',
        '20',
        '-o',
        join(temp, '%(id)s.%(ext)s'),
        `https://www.youtube.com/watch?v=${videoId}`,
      ],
      { encoding: 'utf8', timeout: 90_000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
    );
    if (result.error || result.status !== 0) {
      throw new Error(
        (result.error?.message ?? result.stderr ?? 'yt-dlp failed').trim().slice(-1000),
      );
    }
    const path = readdirSync(temp).find((name) => name === `${videoId}.${language}.json3`);
    if (!path) return null;
    return normalizeJson3(JSON.parse(readFileSync(join(temp, path), 'utf8')));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

async function main() {
  const admission = command === 'status' ? null : acquireResearchStage('transcripts');
  const store = openTranscriptStore(researchTranscriptsDb());
  try {
    switch (command) {
      case 'enqueue': {
        const [language, ...items] = args;
        const ids = items.filter((value) => value !== '--authorized');
        if (
          !args.includes('--authorized') ||
          !language ||
          !validLanguage(language) ||
          !ids.length ||
          ids.some((id) => !validId(id))
        ) {
          throw new Error('Usage: enqueue <language> <videoId...> --authorized');
        }
        let count = 0;
        for (const id of ids) count += store.enqueue(id, language);
        console.log(`Queued ${count} new video/language jobs.`);
        break;
      }
      case 'status':
        console.table(store.status());
        break;
      case 'retry': {
        const [videoId, language] = args;
        if (!videoId || !language || !validId(videoId) || !validLanguage(language)) {
          throw new Error('Usage: retry <videoId> <language> (only when worker is stopped)');
        }
        console.log(`Requeued: ${store.retry(videoId, language)}`);
        break;
      }
      case 'run': {
        const limit = Number(args[0] ?? 3);
        if (!Number.isInteger(limit) || limit < 1 || limit > 5) {
          throw new Error('Usage: run [1-5]');
        }
        const check = spawnSync(executable, ['--version'], { encoding: 'utf8', timeout: 10_000 });
        if (check.error || check.status !== 0) {
          throw new Error('yt-dlp is not available on PATH.');
        }
        for (let index = 0; index < limit; index++) {
          const job = store.claim();
          if (!job) break;
          try {
            try {
              admission?.reserve('external_job');
            } catch (error) {
              store.retry(job.videoId, job.language);
              throw error;
            }
            const segments = download(job.videoId, job.language);
            const ready = Boolean(segments?.length);
            store.finish(job, ready ? 'ready' : 'unavailable', ready ? segments : null, source);
            console.log(`${job.videoId} ${job.language}: ${ready ? 'ready' : 'unavailable'}`);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            store.finish(job, 'error', null, source, message);
            console.error(message);
            process.exitCode = 1;
            break;
          }
          if (index + 1 < limit) await sleep(10_000);
        }
        break;
      }
      default:
        console.log(
          'Commands: enqueue <language> <videoId...> --authorized | status | run [1-5] | retry <videoId> <language>',
        );
    }
  } finally {
    store.close();
  }
}

await main();
