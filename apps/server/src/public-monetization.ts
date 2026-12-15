// Public UI and player metadata are indirect signals, not YPP or revenue evidence.
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const DAY = 86_400_000;

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Parse a JSON assignment at the start of a script, never evaluate JavaScript. */
export function readPageJson(html: string, name: 'ytInitialData' | 'ytInitialPlayerResponse') {
  const scripts = html.matchAll(/<script\b[^>]*>\s*([^]*?)<\/script\s*>/gi);
  for (const match of scripts) {
    const script = match[1] ?? '';
    const prefix = new RegExp(
      `^(?:(?:var|let|const)\\s+${name}|window\\[["']${name}["']\\]|window\\.${name}|${name})\\s*=\\s*`,
    ).exec(script);
    if (!prefix) continue;
    const start = prefix[0].length;
    if (script[start] !== '{') continue;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let i = start; i < script.length; i++) {
      const char = script[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') quoted = false;
        continue;
      }
      if (char === '"') quoted = true;
      else if (char === '{') depth += 1;
      else if (char === '}') {
        depth -= 1;
        if (depth === 0) {
          try {
            return object(JSON.parse(script.slice(start, i + 1)));
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

/** Inspect named structural keys only, never channel descriptions or arbitrary text. */
function hasObjectKey(root: unknown, keys: ReadonlySet<string>): boolean {
  const stack: unknown[] = [root];
  let visited = 0;
  while (stack.length && visited < 20_000) {
    const value = stack.pop();
    visited += 1;
    if (Array.isArray(value)) {
      for (const child of value) stack.push(child);
      continue;
    }
    const row = object(value);
    if (!row) continue;
    for (const [key, child] of Object.entries(row)) {
      if (keys.has(key) && object(child)) return true;
      if (child !== null && typeof child === 'object') stack.push(child);
    }
  }
  return false;
}

export function inspectChannelPage(html: string, channelId: string) {
  if (!CHANNEL_ID.test(channelId)) throw new Error('Invalid channel ID');
  const data = readPageJson(html, 'ytInitialData');
  const metadata = object(object(data?.metadata)?.channelMetadataRenderer);
  const header = object(data?.header);
  if (metadata?.externalId !== channelId || !header) return null;
  return {
    membershipRendererObserved: hasObjectKey(
      header,
      new Set(['sponsorButtonRenderer', 'sponsorshipsButtonRenderer']),
    ),
  };
}

export function inspectWatchPage(html: string, channelId: string, videoId: string) {
  if (!CHANNEL_ID.test(channelId) || !VIDEO_ID.test(videoId)) throw new Error('Invalid page ID');
  const player = readPageJson(html, 'ytInitialPlayerResponse');
  const details = object(player?.videoDetails);
  if (
    details?.channelId !== channelId ||
    details.videoId !== videoId ||
    object(player?.playabilityStatus)?.status !== 'OK'
  ) {
    return null;
  }
  const data = readPageJson(html, 'ytInitialData');
  const primary = object(object(data?.contents)?.twoColumnWatchNextResults);
  const results = object(object(primary?.results)?.results);
  const entries = Array.isArray(results?.contents) ? results.contents : [];
  const videoPrimary = entries.flatMap((entry: unknown) => {
    const node = object(object(entry)?.videoPrimaryInfoRenderer);
    return node ? [node] : [];
  });
  return {
    videoId,
    adMetadataObserved: ['adPlacements', 'playerAds', 'adSlots'].some((key) => {
      const field = player?.[key];
      return Array.isArray(field) && field.length > 0;
    }),
    thanksRendererObserved: hasObjectKey(
      videoPrimary,
      new Set(['superThanksButtonRenderer']),
    ),
  };
}

export interface PublicVideoSignal {
  videoId: string;
  adMetadataObserved: boolean;
  thanksRendererObserved: boolean;
}

export interface PublicChannelSignal {
  channelId: string;
  observedAt: string;
  membershipRendererObserved: boolean;
  requestedVideoIds: string[];
  videos: PublicVideoSignal[];
}

export function parsePublicSignals(input: unknown, now: number) {
  const reports = new Map<string, PublicChannelSignal>();
  let invalidRows = 0;
  if (!Array.isArray(input)) return { reports, invalidRows: 1 };
  for (const item of input) {
    const row = object(item);
    if (
      !row ||
      typeof row.channelId !== 'string' ||
      !CHANNEL_ID.test(row.channelId) ||
      typeof row.observedAt !== 'string' ||
      !Number.isFinite(Date.parse(row.observedAt)) ||
      Date.parse(row.observedAt) > now ||
      typeof row.membershipRendererObserved !== 'boolean' ||
      !Array.isArray(row.requestedVideoIds) ||
      row.requestedVideoIds.length > 3 ||
      !row.requestedVideoIds.every((id: unknown) => typeof id === 'string' && VIDEO_ID.test(id)) ||
      new Set(row.requestedVideoIds).size !== row.requestedVideoIds.length ||
      !Array.isArray(row.videos) ||
      row.videos.length > row.requestedVideoIds.length
    ) {
      invalidRows += 1;
      continue;
    }
    const videos: PublicVideoSignal[] = [];
    const seen = new Set<string>();
    for (const entry of row.videos) {
      const video = object(entry);
      if (
        !video ||
        typeof video.videoId !== 'string' ||
        !row.requestedVideoIds.includes(video.videoId) ||
        seen.has(video.videoId) ||
        typeof video.adMetadataObserved !== 'boolean' ||
        typeof video.thanksRendererObserved !== 'boolean'
      ) {
        break;
      }
      seen.add(video.videoId);
      videos.push({
        videoId: video.videoId,
        adMetadataObserved: video.adMetadataObserved,
        thanksRendererObserved: video.thanksRendererObserved,
      });
    }
    if (videos.length !== row.videos.length) {
      invalidRows += 1;
      continue;
    }
    const record: PublicChannelSignal = {
      channelId: row.channelId,
      observedAt: new Date(row.observedAt).toISOString(),
      membershipRendererObserved: row.membershipRendererObserved,
      requestedVideoIds: row.requestedVideoIds,
      videos,
    };
    const old = reports.get(record.channelId);
    if (!old || record.observedAt > old.observedAt) reports.set(record.channelId, record);
  }
  return { reports, invalidRows };
}

export function summarizePublicSignals(record: PublicChannelSignal | null, now: number) {
  return {
    observedAt: record?.observedAt ?? null,
    stale: record ? now - Date.parse(record.observedAt) > 7 * DAY : null,
    membershipRendererObserved: record?.membershipRendererObserved ?? null,
    requestedVideos: record?.requestedVideoIds.length ?? 0,
    inspectedVideos: record?.videos.length ?? 0,
    videosWithAdMetadata: record?.videos.filter((v) => v.adMetadataObserved).length ?? null,
    videosWithThanksRenderer: record?.videos.filter((v) => v.thanksRendererObserved).length ?? null,
    videos: record?.videos ?? [],
    status: 'unknown' as const,
    independentlyVerified: false as const,
    adRevenueVerified: false as const,
  };
}
