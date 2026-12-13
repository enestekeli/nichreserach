import { detectLanguage, normalizeTopicText } from '@hype/core';
import type { RawVideoCard } from '@hype/shared';

interface Sample {
  id: string;
  videos: readonly RawVideoCard[];
}

interface Entry {
  channelId: string;
  video: RawVideoCard;
  language: string;
  anchors: Set<string>;
}

// Identical lengths alone are weak evidence. Common words are not useful anchors.
const STOP = new Set([
  'documentary',
  'documental',
  'documentario',
  'geschichte',
  'history',
  'historia',
  'video',
  'world',
  'around',
  'porque',
  'about',
  'before',
  'after',
  'really',
  'english',
  'espanol',
  'portugues',
  'deutsch',
  'turkce',
  'official',
  'episode',
]);

function anchors(title: string) {
  return new Set(
    normalizeTopicText(title)
      .split(' ')
      .filter((word) => !STOP.has(word) && (/^\p{L}{5,}$/u.test(word) || /^\d{4}$/.test(word))),
  );
}

/** Conservative metadata leads, not translated-title, audio or ownership verification. */
export function crossLanguageEvidence(samples: readonly Sample[]) {
  const index = new Map<number, Entry[]>();
  for (const channel of samples) {
    const unique = [...new Map(channel.videos.map((v) => [v.videoId, v])).values()];
    const lengths = new Map<number, RawVideoCard[]>();
    for (const video of unique) {
      const duration = video.durationSec;
      if (video.kind !== 'video' || duration === null || duration < 480 || duration > 3600)
        continue;
      const bucket = lengths.get(duration) ?? [];
      bucket.push(video);
      lengths.set(duration, bucket);
    }
    for (const [duration, videos] of lengths) {
      // Repeated lengths inside a channel cannot identify a unique counterpart.
      if (videos.length !== 1 || duration % 60 === 0) continue;
      const video = videos[0];
      if (!video) continue;
      const language = detectLanguage(video.title);
      if (!language) continue;
      const bucket = index.get(duration) ?? [];
      bucket.push({ channelId: channel.id, video, language, anchors: anchors(video.title) });
      index.set(duration, bucket);
    }
  }
  const pairs = new Map<
    string,
    {
      channelIds: [string, string];
      matches: {
        videoIds: [string, string];
        titles: [string, string];
        languages: [string, string];
        durationSec: number;
        sharedAnchors: string[];
        publishedAgeDays: [number | null, number | null];
        earlierVideoId: string | null;
      }[];
    }
  >();
  for (const [duration, entries] of index) {
    if (entries.length < 2 || entries.length > 12) continue;
    const sorted = [...entries].sort((a, b) => a.channelId.localeCompare(b.channelId));
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        if (!a || !b || a.channelId === b.channelId || a.language === b.language) continue;
        if (a.video.videoId === b.video.videoId) continue;
        const key = JSON.stringify([a.channelId, b.channelId]);
        const pair = pairs.get(key) ?? { channelIds: [a.channelId, b.channelId], matches: [] };
        const ageA = a.video.publishedAgeDays;
        const ageB = b.video.publishedAgeDays;
        const earlierVideoId =
          typeof ageA === 'number' &&
          typeof ageB === 'number' &&
          Number.isFinite(ageA) &&
          Number.isFinite(ageB) &&
          ageA >= 0 &&
          ageB >= 0 &&
          Math.abs(ageA - ageB) >= 7
            ? ageA > ageB
              ? a.video.videoId
              : b.video.videoId
            : null;
        pair.matches.push({
          videoIds: [a.video.videoId, b.video.videoId],
          titles: [a.video.title, b.video.title],
          languages: [a.language, b.language],
          durationSec: duration,
          publishedAgeDays: [ageA ?? null, ageB ?? null],
          earlierVideoId,
          sharedAnchors: [...a.anchors].filter((word) => b.anchors.has(word)).sort(),
        });
        pairs.set(key, pair);
      }
    }
  }
  const candidates = [...pairs.values()]
    .map((pair) => ({
      ...pair,
      anchoredMatches: pair.matches.filter((match) => match.sharedAnchors.length > 0).length,
    }))
    .filter((pair) => pair.matches.length >= 3 && pair.anchoredMatches >= 2)
    .sort((a, b) => b.anchoredMatches - a.anchoredMatches || b.matches.length - a.matches.length);
  return {
    candidateCount: candidates.length,
    pairs: candidates.slice(0, 200),
    caveat:
      'Exact non-round durations and shared title tokens across differing title-language hints. Earlier-video hints require comparable observation dates and a gap of at least seven days; verify actual upload dates. Not proof of translation, copying or ownership. Edited/re-narrated copies may be missed.',
  };
}
