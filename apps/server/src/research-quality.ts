import { median, normalizeTopicText, summarizeFormat } from '@hype/core';
import type { RawVideoCard } from '@hype/shared';

export function channelQuality(
  uploads: readonly RawVideoCard[],
  snapshotAt: number | null,
  now: number,
  invalidRows: number,
  duplicates: number,
) {
  const videos = uploads.filter((video) => video.kind === 'video');
  const long = videos.filter((video) => (video.durationSec ?? 0) >= 480);
  const mature = long
    .filter((video) => video.viewsApprox !== null && (video.publishedAgeDays ?? 0) >= 2)
    .sort((a, b) => (a.publishedAgeDays ?? 0) - (b.publishedAgeDays ?? 0))
    .slice(0, 10);
  const views = mature.map((video) => video.viewsApprox ?? 0).sort((a, b) => b - a);
  const total = views.reduce((sum, value) => sum + value, 0);
  const format = summarizeFormat(uploads);
  return {
    snapshotAgeHours: snapshotAt === null ? null : Math.max(0, (now - snapshotAt) / 3_600_000),
    invalidRows,
    duplicateRows: duplicates,
    matureSample: mature.length,
    targetDurationVideos: mature.filter(
      (video) => (video.durationSec ?? 0) >= 1200 && (video.durationSec ?? 0) <= 2400,
    ).length,
    targetDurationShare: mature.length
      ? mature.filter(
          (video) => (video.durationSec ?? 0) >= 1200 && (video.durationSec ?? 0) <= 2400,
        ).length / mature.length
      : null,
    recentMedianWithoutTop: median(views.slice(1)),
    topViewShare: total > 0 ? (views[0] ?? 0) / total : null,
    videosAbove50k: views.filter((value) => value >= 50_000).length,
    format,
    flags: [
      ...(snapshotAt === null || videos.length === 0 ? ['missing_snapshot'] : []),
      ...(snapshotAt !== null && now - snapshotAt > 72 * 3_600_000 ? ['stale_snapshot'] : []),
      ...(mature.length < 8 ? ['small_mature_sample'] : []),
      ...(views.length >= 3 && total > 0 && (views[0] ?? 0) / total >= 0.7
        ? ['single_video_dominance']
        : []),
      ...(format.repeatedOffFormat ? ['repeated_off_format_titles'] : []),
    ],
  };
}

interface ChannelSample {
  id: string;
  videos: readonly RawVideoCard[];
}

/** Inverted index: three exact normalized title + duration matches across distinct videos. */
export function repeatedContentEvidence(samples: readonly ChannelSample[]) {
  const index = new Map<string, Map<string, Set<string>>>();
  for (const channel of samples) {
    for (const video of channel.videos) {
      if (video.channelId && video.channelId !== channel.id) continue;
      if (video.kind !== 'video' || (video.durationSec ?? 0) < 480) continue;
      const title = normalizeTopicText(video.title);
      if (title.length < 20 || title.split(' ').length < 4) continue;
      const key = JSON.stringify([title, video.durationSec]);
      const entries = index.get(key) ?? new Map<string, Set<string>>();
      const ids = entries.get(channel.id) ?? new Set<string>();
      ids.add(video.videoId);
      entries.set(channel.id, ids);
      index.set(key, entries);
    }
  }

  const pairs = new Map<string, { channelIds: [string, string]; matches: [string, string][] }>();
  for (const entries of index.values()) {
    // Very common titles are not useful evidence and may produce quadratic noise.
    if (entries.size < 2 || entries.size > 20) continue;
    const ids = [...entries.keys()]
      .filter((id) => entries.get(id)?.size === 1)
      .sort();
    for (let a = 0; a < ids.length; a++) {
      for (let b = a + 1; b < ids.length; b++) {
        const left = ids[a];
        const right = ids[b];
        if (!left || !right) continue;
        const va = entries.get(left)?.values().next().value;
        const vb = entries.get(right)?.values().next().value;
        if (!va || !vb || va === vb) continue;
        const key = JSON.stringify([left, right]);
        const pair = pairs.get(key) ?? { channelIds: [left, right], matches: [] };
        if (pair.matches.some(([a, b]) => a === va || b === vb)) continue;
        pair.matches.push([va, vb]);
        pairs.set(key, pair);
      }
    }
  }
  return [...pairs.values()]
    .filter((pair) => pair.matches.length >= 3)
    .sort((a, b) => b.matches.length - a.matches.length);
}
