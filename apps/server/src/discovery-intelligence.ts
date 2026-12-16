import { detectLanguage, normalizeTopicText, titleFormatSignals } from '@hype/core';
import type { DbHandle } from '@hype/db';
import { OWN_CHANNEL_IDS, type RawVideoCard, RawVideoCardSchema } from '@hype/shared';
import { assessResearchFit, type ResearchFit } from './research-fit.js';
import { channelQuality } from './research-quality.js';

interface CandidateChannel {
  id: string;
  tier: ResearchFit;
  uploads: RawVideoCard[];
}

interface ChannelRow {
  id: string;
  uploadsJson: string | null;
  snapshotAt: number | null;
  verdict: string;
}

/** Re-evaluate the retained pool without changing any records or fetching videos. */
export function* iterateDiscoveryChannels(
  raw: DbHandle['raw'],
  now: number,
): Generator<CandidateChannel> {
  const rows = raw
    .prepare(
      `select c.channel_id as id, c.uploads_json as uploadsJson,
              c.snapshot_fetched_at as snapshotAt, c.verdict
         from (select distinct channel_id from videos
                where score_type = 'channel' and status != 'discarded') v
         join channels c on c.channel_id = v.channel_id
        order by c.channel_id`,
    )
    .iterate() as IterableIterator<ChannelRow>;
  for (const row of rows) {
    const uploads = new Map<string, RawVideoCard>();
    try {
      const list: unknown = JSON.parse(row.uploadsJson ?? '[]');
      if (Array.isArray(list)) {
        for (const item of list) {
          const parsed = RawVideoCardSchema.safeParse(item);
          if (parsed.success && (!parsed.data.channelId || parsed.data.channelId === row.id)) {
            uploads.set(parsed.data.videoId, parsed.data);
          }
        }
      }
    } catch {
      // Invalid snapshot has no usable evidence.
    }
    const videos = [...uploads.values()];
    const quality = channelQuality(videos, row.snapshotAt, now, 0, 0);
    const excluded =
      OWN_CHANNEL_IDS.includes(row.id) || ['user_blocked', 'blocklisted'].includes(row.verdict);
    yield {
      id: row.id,
      tier: assessResearchFit(videos, quality, excluded).tier,
      uploads: videos,
    };
  }
}

export function discoveryChannels(raw: DbHandle['raw'], now: number): CandidateChannel[] {
  return [...iterateDiscoveryChannels(raw, now)];
}

// Function words at the edges produce poor stand-alone queries.
const EDGE = new Set(
  (
    'the a an of in on at to from by with for and or is was are were what how why your my ' +
    'el la los las de del en con por para que un una y o su como ' +
    'der die das den dem des ein eine und oder mit von zu im am wie was warum ' +
    'da do dos das um uma não e sua seu como ' +
    've bir bu ile için ne nasıl neden en mı mi mu mü'
  ).split(' '),
);

/** Repeated short title phrases are experimental queries, not proven market topics. */
export function deriveDiscoveryQueries(
  channels: Iterable<CandidateChannel>,
  language: string,
  existing: readonly string[],
) {
  const blocked = new Set(existing.map(normalizeTopicText));
  const phrases = new Map<
    string,
    { query: string; channels: number; videos: number; firstTitle: string; variedTitles: boolean }
  >();
  const seenChannels = new Set<string>();
  const seenVideos = new Set<string>();
  for (const channel of channels) {
    if (channel.tier !== 'strong' && channel.tier !== 'promising') continue;
    if (seenChannels.has(channel.id)) continue;
    seenChannels.add(channel.id);
    const local = new Map<
      string,
      { query: string; videos: number; firstTitle: string; variedTitles: boolean }
    >();
    const recent = [...new Map(channel.uploads.map((video) => [video.videoId, video])).values()]
      .filter(
        (video) =>
          video.kind === 'video' &&
          (video.durationSec ?? 0) >= 480 &&
          (video.publishedAgeDays ?? 0) >= 2,
      )
      .sort((a, b) => (a.publishedAgeDays ?? 0) - (b.publishedAgeDays ?? 0))
      .slice(0, 10);
    for (const video of recent) {
      if (
        video.kind !== 'video' ||
        (video.durationSec ?? 0) < 480 ||
        (video.publishedAgeDays ?? 0) < 2 ||
        (video.viewsApprox ?? 0) < 5000 ||
        detectLanguage(video.title) !== language ||
        titleFormatSignals(video.title).length > 0
      ) {
        continue;
      }
      if (video.channelId && video.channelId !== channel.id) continue;
      if (seenVideos.has(video.videoId)) continue;
      seenVideos.add(video.videoId);
      const title = normalizeTopicText(video.title);
      const words = video.title.toLocaleLowerCase(language).match(/\p{L}+/gu) ?? [];
      const videoPhrases = new Set<string>();
      for (let i = 0; i < words.length; i++) {
        for (const size of [2, 3]) {
          const part = words.slice(i, i + size);
          const first = part[0] ?? '';
          const last = part.at(-1) ?? '';
          if (
            part.length !== size ||
            first.length < 3 ||
            last.length < 3 ||
            EDGE.has(first) ||
            EDGE.has(last)
          ) {
            continue;
          }
          const query = part.join(' ');
          const key = normalizeTopicText(query);
          if (query.length < 8 || query.length > 60 || blocked.has(key)) continue;
          if (videoPhrases.has(key)) continue;
          videoPhrases.add(key);
          const found = local.get(key) ?? {
            query,
            videos: 0,
            firstTitle: title,
            variedTitles: false,
          };
          found.videos += 1;
          found.variedTitles ||= found.firstTitle !== title;
          local.set(key, found);
        }
      }
    }
    for (const [key, found] of local) {
      const entry = phrases.get(key) ?? {
        query: found.query,
        channels: 0,
        videos: 0,
        firstTitle: found.firstTitle,
        variedTitles: false,
      };
      entry.channels += 1;
      entry.videos += found.videos;
      entry.variedTitles ||= found.variedTitles || entry.firstTitle !== found.firstTitle;
      phrases.set(key, entry);
    }
  }
  return [...phrases.values()]
    .filter((item) => item.channels >= 2 || item.videos >= 3)
    .sort(
      (a, b) =>
        Number(b.channels >= 2 && b.variedTitles) - Number(a.channels >= 2 && a.variedTitles) ||
        b.channels - a.channels ||
        b.videos - a.videos ||
        a.query.localeCompare(b.query),
    )
    .slice(0, 60)
    .map((item) => ({
      query: item.query,
      supportingChannels: item.channels,
      supportingVideos: item.videos,
      evidence:
        item.channels < 2
          ? ('single_channel' as const)
          : item.variedTitles
            ? ('multi_channel_varied_titles' as const)
            : ('multi_channel_same_title' as const),
    }));
}

// Avoid spending both dynamic trial slots on a phrase and its direct extension.
// This is lexical diversity, not semantic similarity or proof of separate markets.
export function diverseDiscoveryTrials(queries: Iterable<string>, limit: number): string[] {
  if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('Invalid trial limit');
  const selected: string[] = [];
  const keys: string[] = [];
  for (const query of queries) {
    if (selected.length >= limit) break;
    const key = ` ${normalizeTopicText(query)} `;
    if (key === '  ' || keys.some((other) => other.includes(key) || key.includes(other))) {
      continue;
    }
    keys.push(key);
    selected.push(query);
  }
  return selected;
}
