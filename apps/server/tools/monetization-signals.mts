import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  inspectChannelPage,
  inspectWatchPage,
  type PublicChannelSignal,
  parsePublicSignals,
} from '../src/public-monetization.js';
import { monetizationDirectory } from '../src/research-io.js';
import { acquireResearchStage } from '../src/research-stage.js';

const directory = monetizationDirectory();
const output = resolve(directory, 'public-signals.json');
const lock = resolve(directory, 'public-signals.lock');
const [channelId, ...videoIds] = process.argv.slice(2);

if (
  !channelId ||
  !/^UC[A-Za-z0-9_-]{22}$/.test(channelId) ||
  videoIds.length > 3 ||
  !videoIds.every((id) => /^[A-Za-z0-9_-]{11}$/.test(id)) ||
  new Set(videoIds).size !== videoIds.length
) {
  throw new Error('Usage: pnpm monetization:signals UC_CHANNEL_ID [VIDEO_ID ... up to 3]');
}

const MAX_BYTES = 8 * 1024 * 1024;
const pause = () => new Promise<void>((done) => setTimeout(done, 3000));

async function readPublicPage(url: URL): Promise<string> {
  admission.reserve('public_request');
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: { 'Accept-Language': 'en-US,en;q=0.9' },
  });
  if (!response.ok) throw new Error(`YouTube HTTP ${response.status}; stopping without retry`);
  if (!response.headers.get('content-type')?.includes('text/html') || !response.body) {
    throw new Error('Expected an HTML page');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_BYTES) throw new Error('Page exceeds the 8 MiB capture limit');
      text += decoder.decode(chunk.value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function readPrevious(): unknown[] {
  if (!existsSync(output)) return [];
  const input: unknown = JSON.parse(readFileSync(output, 'utf8'));
  if (!Array.isArray(input) || parsePublicSignals(input, Date.now()).invalidRows > 0) {
    throw new Error('Invalid existing public signals file; repair before collecting');
  }
  return input;
}

const admission = acquireResearchStage('signals');
mkdirSync(directory, { recursive: true });
mkdirSync(lock);
const temp = `${output}.${process.pid}.tmp`;
try {
  const previous = readPrevious();
  const channelUrl = new URL(`https://www.youtube.com/channel/${channelId}`);
  channelUrl.searchParams.set('hl', 'en');
  const channel = inspectChannelPage(await readPublicPage(channelUrl), channelId);
  if (!channel) throw new Error('Channel identity/header not confirmed; no evidence recorded');
  const record: PublicChannelSignal = {
    channelId,
    observedAt: new Date().toISOString(),
    ...channel,
    requestedVideoIds: videoIds,
    videos: [],
  };
  for (const videoId of videoIds) {
    await pause();
    try {
      const videoUrl = new URL('https://www.youtube.com/watch');
      videoUrl.searchParams.set('v', videoId);
      videoUrl.searchParams.set('hl', 'en');
      const signal = inspectWatchPage(await readPublicPage(videoUrl), channelId, videoId);
      if (!signal) throw new Error('Video identity or playability not confirmed');
      record.videos.push(signal);
    } catch (error) {
      console.error('Partial observation; stopping:', error);
      process.exitCode = 1;
      break;
    }
  }
  const records = [...previous, record];
  if (parsePublicSignals(records, Date.now()).invalidRows) {
    throw new Error('New observation did not pass validation');
  }
  writeFileSync(temp, JSON.stringify(records, null, 2), 'utf8');
  renameSync(temp, output);
  console.log(JSON.stringify({ ...record, status: 'unknown', adRevenueVerified: false }, null, 2));
} finally {
  rmSync(temp, { force: true });
  rmSync(lock, { recursive: true, force: true });
}
