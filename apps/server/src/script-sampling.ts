import { detectLanguage, median, titleFormatSignals } from '@hype/core';
import type { DbHandle } from '@hype/db';
import { OWN_CHANNEL_IDS, type RawVideoCard, RawVideoCardSchema } from '@hype/shared';

import { assessResearchFit } from './research-fit.js';
import { channelQuality } from './research-quality.js';

const DAY = 86_400_000;
const ID = /^[A-Za-z0-9_-]{11}$/;
type Role = 'high_1' | 'high_2' | 'median' | 'low' | 'latest';
type Eligible = RawVideoCard & {
  durationSec: number;
  viewsApprox: number;
  publishedAgeDays: number;
};

function eligible(card: RawVideoCard): card is Eligible {
  return (
    ID.test(card.videoId) &&
    card.kind === 'video' &&
    card.durationSec !== null &&
    card.durationSec >= 480 &&
    card.durationSec <= 3600 &&
    titleFormatSignals(card.title).length === 0 &&
    card.viewsApprox !== null &&
    card.publishedAgeDays !== null
  );
}

const targetLength = (video: Eligible) => video.durationSec >= 1200 && video.durationSec <= 2400;
const daily = (video: Eligible) => video.viewsApprox / Math.max(1, video.publishedAgeDays);

/** Choose a comparable age band before ranking; average views/day is not measured growth. */
export function sampleScripts(uploads: readonly RawVideoCard[]) {
  const videos = [...new Map(uploads.filter(eligible).map((v) => [v.videoId, v])).values()].sort(
    (a, b) => a.publishedAgeDays - b.publishedAgeDays || a.videoId.localeCompare(b.videoId),
  );
  const mature = videos.filter((video) => video.publishedAgeDays >= 2);
  // Prefer similar-age, target-length videos when at least four are available.
  const target = mature.filter(targetLength);
  const bands = (pool: Eligible[]) =>
    pool.map((start) =>
      pool.filter(
        (video) =>
          video.publishedAgeDays >= start.publishedAgeDays &&
          video.publishedAgeDays <= start.publishedAgeDays * 2,
      ),
    );
  const largest = (pool: Eligible[]) => bands(pool).sort((a, b) => b.length - a.length)[0] ?? [];
  const preferred = largest(target);
  const cohort = preferred.length >= 4 ? preferred : largest(mature);
  const ranked = [...cohort].sort(
    (a, b) => daily(b) - daily(a) || a.videoId.localeCompare(b.videoId),
  );
  const selections = new Map<string, { video: Eligible; roles: Role[] }>();
  function add(video: Eligible | undefined, role: Role) {
    if (!video) return;
    const current = selections.get(video.videoId) ?? { video, roles: [] };
    current.roles.push(role);
    selections.set(video.videoId, current);
  }
  if (ranked.length >= 4) {
    add(ranked[0], 'high_1');
    add(ranked[1], 'high_2');
    // For four videos the third is a lower-middle comparator, never the low endpoint.
    add(ranked[Math.max(2, Math.floor((ranked.length - 1) / 2))], 'median');
    add(ranked.at(-1), 'low');
  }
  add(videos[0], 'latest');

  return {
    eligibleVideos: videos.length,
    matureVideos: mature.length,
    cohortSize: cohort.length,
    cohortMinAgeDays: cohort[0]?.publishedAgeDays ?? null,
    cohortMaxAgeDays: cohort.at(-1)?.publishedAgeDays ?? null,
    cohortMedianViewsPerDay: median(cohort.map(daily)),
    targetLengthCohort: preferred.length >= 4,
    comparisonReady: ranked.length >= 4,
    performanceSpread:
      ranked.length >= 4 && ranked[0] && ranked.at(-1)
        ? daily(ranked[0]) - daily(ranked.at(-1) as Eligible)
        : null,
    selections: [...selections.values()].map(({ video, roles }) => ({
      videoId: video.videoId,
      url: `https://www.youtube.com/watch?v=${video.videoId}`,
      title: video.title,
      thumbnailUrl: video.thumbnailUrl,
      durationSec: video.durationSec,
      viewsAtSnapshot: video.viewsApprox,
      ageDaysAtSnapshot: video.publishedAgeDays,
      lifetimeAverageViewsPerDay: daily(video),
      titleLanguageHint: detectLanguage(video.title),
      roles,
    })),
  };
}

interface ChannelRow {
  id: string;
  name: string | null;
  snapshotAt: number | null;
  uploadsJson: string | null;
}

/** Local-only sampling plan, never starts a caption request. */
export function buildScriptSamplePlan(raw: DbHandle['raw'], selectedIds: readonly string[] = []) {
  const now = Date.now();
  const rows = raw
    .prepare(
      `select c.channel_id as id, c.name, c.snapshot_fetched_at as snapshotAt,
              c.uploads_json as uploadsJson
         from channels c
        where c.verdict not in ('user_blocked', 'blocklisted')
          and exists (select 1 from videos v where v.channel_id = c.channel_id
                       and v.score_type = 'channel' and v.status != 'discarded')
        order by c.channel_id`,
    )
    .all() as ChannelRow[];
  const filter = new Set(selectedIds);
  const evaluated = rows
    .filter((row) => !OWN_CHANNEL_IDS.includes(row.id) && (!filter.size || filter.has(row.id)))
    .map((row) => {
      const uploads: RawVideoCard[] = [];
      try {
        const list: unknown = JSON.parse(row.uploadsJson ?? '[]');
        if (Array.isArray(list)) {
          for (const item of list) {
            const parsed = RawVideoCardSchema.safeParse(item);
            if (parsed.success && (!parsed.data.channelId || parsed.data.channelId === row.id)) {
              uploads.push(parsed.data);
            }
          }
        }
      } catch {
        // Missing/invalid snapshots remain visible as channels without selections.
      }
      const unique = [...new Map(uploads.map((v) => [v.videoId, v])).values()];
      const researchFit = assessResearchFit(
        unique,
        channelQuality(unique, row.snapshotAt, now, 0, 0),
      );
      return {
        id: row.id,
        researchFit,
        name: row.name,
        snapshotAt: row.snapshotAt === null ? null : new Date(row.snapshotAt).toISOString(),
        stale: row.snapshotAt === null || now - row.snapshotAt > 3 * DAY,
        ...sampleScripts(
          filter.size
            ? unique
            : unique.filter((v) => (v.durationSec ?? 0) >= 1200 && (v.durationSec ?? 0) <= 2400),
        ),
      };
    });
  const channels = evaluated.filter(
    (c) => filter.size > 0 || c.researchFit.tier === 'strong' || c.researchFit.tier === 'promising',
  );
  return {
    schema: 'hype-radar.script-sampling.v1',
    createdAt: new Date(now).toISOString(),
    scope: {
      channels: channels.length,
      evaluatedChannels: evaluated.length,
      filteredChannels: evaluated.length - channels.length,
      explicitSelection: filter.size > 0,
      comparisonReady: channels.filter((channel) => channel.comparisonReady).length,
      stale: channels.filter((channel) => channel.stale).length,
      selectedVideos: channels.reduce((sum, channel) => sum + channel.selections.length, 0),
      unmatchedRequestedIds: selectedIds.filter((id) => !channels.some((c) => c.id === id)),
    },
    definitions: {
      cohort:
        'Largest age band (>=2 days, max/min <=2). Default strong/promising, 20-40 min only. Explicit channel IDs allow 8-60 min; explicit off-format titles excluded in both.',
      performance:
        'Relative lifetime average views/day within age cohort; not measured growth or retention.',
      roles:
        'Two high, one middle rank, one low and latest; duplicate roles share a video. With fewer than four comparable videos only latest is selected.',
      language: 'Title language hint, not confirmed caption or audio language.',
      authorization: 'Selection is metadata only. Retrieval is separate and requires permission.',
    },
    channels,
  };
}
