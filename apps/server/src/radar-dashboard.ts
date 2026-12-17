import type { DbHandle } from '@hype/db';
import type { DashboardGrowth, DashboardMomentum, RadarDashboardData } from '@hype/shared';
import { buildResearchPack } from './research-pack.js';

export function buildRadarDashboard(raw: DbHandle['raw']): RadarDashboardData {
  const pack = buildResearchPack(raw);
  const channels = pack.channels;
  const now = Date.parse(pack.createdAt);
  const languages = new Map<string, number>();
  for (const channel of channels) {
    const sorted = Object.entries(channel.titleLanguages).sort((a, b) => b[1] - a[1]);
    const first = sorted[0];
    const language = first && first[1] > (sorted[1]?.[1] ?? 0) ? first[0] : 'unknown';
    languages.set(language, (languages.get(language) ?? 0) + 1);
  }

  const rising = (window: 'h24' | 'd7'): DashboardGrowth[] => {
    const result: DashboardGrowth[] = [];
    for (const channel of channels) {
      if (channel.ownChannel) continue;
      let best: DashboardGrowth | null = null;
      for (const video of channel.videoGrowth) {
        const growth = video[window];
        if (!growth || growth.deltaViews <= 0) continue;
        const sample = channel.recentVideos.find((row) => row[0] === video.id);
        if (typeof sample?.[4] !== 'number' || sample[4] < 480) continue;
        const row = {
          channelId: channel.id,
          name: channel.name || channel.id,
          videoId: video.id,
          title: typeof sample[1] === 'string' ? sample[1] : video.id,
          deltaViews: growth.deltaViews,
          elapsedHours: growth.elapsedHours,
          viewsPerDay: growth.viewsPerDay,
          measuredAt: growth.to,
        };
        if (!best || row.viewsPerDay > best.viewsPerDay) best = row;
      }
      if (best) result.push(best);
    }
    return result.sort((a, b) => b.viewsPerDay - a.viewsPerDay).slice(0, 30);
  };
  const momentum: DashboardMomentum[] = [];
  for (const channel of channels) {
    if (channel.ownChannel || channel.researchFit.tier === 'excluded') continue;
    let best: DashboardMomentum | null = null;
    for (const video of channel.videoGrowth) {
      const signal = video.momentum;
      if (signal?.state !== 'breakout') continue;
      const sample = channel.recentVideos.find((row) => row[0] === video.id);
      const row = {
        channelId: channel.id,
        name: channel.name || channel.id,
        videoId: video.id,
        title: typeof sample?.[1] === 'string' ? sample[1] : video.id,
        previousViewsPerDay: signal.previous.viewsPerDay,
        recentViewsPerDay: signal.recent.viewsPerDay,
        changeViewsPerDay: signal.changeViewsPerDay,
        ratio: signal.ratio,
        measuredAt: signal.recent.to,
      };
      if (!best || row.changeViewsPerDay > best.changeViewsPerDay) best = row;
    }
    if (best) momentum.push(best);
  }
  momentum.sort((a, b) => b.changeViewsPerDay - a.changeViewsPerDay);
  const tracking = raw
    .prepare(
      `select count(*) as enrolled,
              count(case when last_success_at is not null then 1 end) as measured,
              count(case when next_due_at <= ? then 1 end) as due,
              count(case when failures > 0 then 1 end) as failed
         from tracking_queue q where enabled = 1
          and exists (select 1 from videos v where v.channel_id = q.channel_id
                       and v.score_type = 'channel' and v.status != 'discarded')`,
    )
    .get(now) as { enrolled: number; measured: number; due: number; failed: number };

  return {
    createdAt: pack.createdAt,
    channels: channels.length,
    new7d: channels.filter((c) => now - Date.parse(c.firstCapturedAt) <= 7 * 86_400_000).length,
    tracking: {
      enabled: process.env.HYPE_TRACKING_ENABLED === '1',
      ...tracking,
      h24: pack.trackingSummary.channelsWithH24,
      d7: pack.trackingSummary.channelsWithD7,
    },
    quality: pack.qualitySummary,
    researchFit: pack.researchFitSummary,
    niches: {
      qualifiedChannels: pack.nicheIntelligence.qualifiedChannels,
      classifiedChannels: pack.nicheIntelligence.classifiedChannels,
      topicGroups: pack.nicheIntelligence.topicGroups,
      microNiches: pack.nicheIntelligence.microNiches.slice(0, 20),
      similarChannelCount: pack.nicheIntelligence.similarChannelCount,
    },
    languages: [...languages.entries()]
      .map(([language, count]) => ({ language, channels: count }))
      .sort((a, b) => b.channels - a.channels),
    recent: [...channels]
      .sort((a, b) => b.firstCapturedAt.localeCompare(a.firstCapturedAt))
      .slice(0, 30)
      .map((c) => ({
        id: c.id,
        name: c.name || c.id,
        firstCapturedAt: c.firstCapturedAt,
        medianViews: c.recent10MedianViews,
      })),
    rising24h: rising('h24'),
    rising7d: rising('d7'),
    momentum: {
      measuredChannels: pack.momentumSummary.measuredChannels,
      breakoutChannels: momentum.length,
      breakouts: momentum.slice(0, 30),
    },
    discovery: {
      measuredRuns: pack.discovery.measuredRuns,
      queries: pack.discovery.queries.slice(0, 50),
    },
  };
}
