import { detectLanguage, normalizeTopicText } from '@hype/core';
import type { RawVideoCard } from '@hype/shared';

interface Sample {
  id: string;
  videos: readonly RawVideoCard[];
  snapshotAt?: number | null;
}

// Narrow, auditable alias dictionary. Broad category terms are not anchors.
const ANCHORS = [
  ['titanic', /\btitanic\b/],
  ['pompeii', /\b(pompeii|pompeya|pompeia|pompeji|pompei)\b/],
  ['roman_soldiers', /\b(roman soldiers|soldados romanos|romische soldaten|roma askerleri)\b/],
  [
    'great_pyramid',
    /\b(great pyramid|gran piramide|grande piramide|cheops pyramide|buyuk piramit)\b/,
  ],
  ['black_death', /\b(black death|peste negra|schwarzer tod|kara olum)\b/],
  ['noahs_ark', /\b(noah s ark|noahs ark|arca de noe|arche noah|nuh un gemisi|nuhun gemisi)\b/],
  ['tower_of_babel', /\b(tower of babel|torre de babel|turmbau zu babel|babil kulesi)\b/],
  ['dead_sea', /\b(dead sea|mar muerto|mar morto|totes meer|olu deniz)\b/],
  ['berlin_wall', /\b(berlin wall|muro de berlin|berliner mauer|berlin duvari)\b/],
  ['chernobyl', /\b(chernobyl|chernobil|tchernobyl|tschernobyl|cernobil)\b/],
] as const;

const DAY = 86_400_000;
const TOLERANCE = 3;
const MAX_WINDOW = 24;

interface Entry {
  channelId: string;
  videoId: string;
  title: string;
  language: string;
  seconds: number;
  anchors: string[];
  estimatedAt: number | null;
}

function estimate(snapshot: number | null | undefined, age: number | null) {
  if (typeof snapshot !== 'number' || !Number.isFinite(snapshot) || snapshot <= 0) return null;
  if (age === null || !Number.isFinite(age) || age < 0) return null;
  const at = snapshot - age * DAY;
  return at > 0 ? at : null;
}

function makeMatch(a: Entry, b: Entry, anchors: string[]) {
  const earlier =
    a.estimatedAt !== null &&
    b.estimatedAt !== null &&
    Math.abs(a.estimatedAt - b.estimatedAt) >= 7 * DAY
      ? a.estimatedAt < b.estimatedAt
        ? a.videoId
        : b.videoId
      : null;
  return {
    videoIds: [a.videoId, b.videoId] as [string, string],
    titles: [a.title, b.title] as [string, string],
    languages: [a.language, b.language] as [string, string],
    durationSeconds: [a.seconds, b.seconds] as [number, number],
    differenceSeconds: Math.abs(a.seconds - b.seconds),
    anchors,
    estimatedPublishedAt: [a.estimatedAt, b.estimatedAt] as [number | null, number | null],
    earlierVideoId: earlier,
  };
}

type Match = ReturnType<typeof makeMatch>;

/** Strict one-to-one evidence within each channel pair, not a copying verdict. */
export function buildReeditedContentLeads(samples: readonly Sample[]) {
  const channelCounts = new Map<string, number>();
  const owners = new Map<string, Set<string>>();
  for (const sample of samples) {
    channelCounts.set(sample.id, (channelCounts.get(sample.id) ?? 0) + 1);
    for (const video of sample.videos) {
      const ids = owners.get(video.videoId) ?? new Set<string>();
      ids.add(sample.id);
      owners.set(video.videoId, ids);
    }
  }
  const buckets = new Map<number, Entry[]>();
  let eligibleVideos = 0;
  for (const sample of samples) {
    if (channelCounts.get(sample.id) !== 1) continue;
    const seen = new Set<string>();
    for (const video of sample.videos) {
      if (seen.has(video.videoId)) continue;
      seen.add(video.videoId);
      if (owners.get(video.videoId)?.size !== 1) continue;
      if (video.channelId && video.channelId !== sample.id) continue;
      const seconds = video.durationSec;
      if (
        video.kind !== 'video' ||
        seconds === null ||
        !Number.isSafeInteger(seconds) ||
        seconds < 480 ||
        seconds > 3600 ||
        seconds % 60 === 0
      ) {
        continue;
      }
      const language = detectLanguage(video.title);
      if (!language) continue;
      const normalized = normalizeTopicText(video.title);
      const anchors = ANCHORS.filter(([, pattern]) => pattern.test(normalized)).map(([id]) => id);
      if (!anchors.length) continue;
      const entry: Entry = {
        channelId: sample.id,
        videoId: video.videoId,
        title: video.title,
        language,
        seconds,
        anchors,
        estimatedAt: estimate(sample.snapshotAt, video.publishedAgeDays),
      };
      const bucket = buckets.get(seconds) ?? [];
      bucket.push(entry);
      buckets.set(seconds, bucket);
      eligibleVideos++;
    }
  }
  const dense = new Set<number>();
  for (const seconds of buckets.keys()) {
    let size = 0;
    for (let delta = -TOLERANCE; delta <= TOLERANCE; delta++) {
      size += buckets.get(seconds + delta)?.length ?? 0;
    }
    if (size > MAX_WINDOW) dense.add(seconds);
  }
  const pairs = new Map<string, { channelIds: [string, string]; matches: Match[] }>();
  for (const [seconds, entries] of buckets) {
    if (dense.has(seconds)) continue;
    for (let delta = 0; delta <= TOLERANCE; delta++) {
      if (dense.has(seconds + delta)) continue;
      const nearby = buckets.get(seconds + delta) ?? [];
      for (const a of entries) {
        for (const b of nearby) {
          if (a.channelId === b.channelId || a.language === b.language) continue;
          if (delta === 0 && a.channelId >= b.channelId) continue;
          const anchors = a.anchors.filter((anchor) => b.anchors.includes(anchor));
          if (!anchors.length) continue;
          const [left, right] = a.channelId < b.channelId ? [a, b] : [b, a];
          if (!left || !right) continue;
          const key = JSON.stringify([left.channelId, right.channelId]);
          const pair = pairs.get(key) ?? {
            channelIds: [left.channelId, right.channelId],
            matches: [],
          };
          pair.matches.push(makeMatch(left, right, anchors));
          pairs.set(key, pair);
        }
      }
    }
  }
  let ambiguousEdges = 0;
  const candidates = [];
  for (const pair of pairs.values()) {
    const degrees = new Map<string, number>();
    for (const match of pair.matches) {
      for (const id of match.videoIds) degrees.set(id, (degrees.get(id) ?? 0) + 1);
    }
    const matches = pair.matches.filter((match) =>
      match.videoIds.every((id) => degrees.get(id) === 1),
    );
    ambiguousEdges += pair.matches.length - matches.length;
    const anchorIds = [...new Set(matches.flatMap((match) => match.anchors))].sort();
    const editedMatches = matches.filter((match) => match.differenceSeconds > 0).length;
    if (matches.length < 3 || anchorIds.length < 2 || editedMatches === 0) continue;
    const earlier = [0, 0];
    for (const match of matches) {
      if (match.earlierVideoId === match.videoIds[0]) earlier[0] = (earlier[0] ?? 0) + 1;
      if (match.earlierVideoId === match.videoIds[1]) earlier[1] = (earlier[1] ?? 0) + 1;
    }
    const left = earlier[0] ?? 0;
    const right = earlier[1] ?? 0;
    const chronology =
      left > 0 && right > 0
        ? 'mixed'
        : left >= 2
          ? 'left_earlier_hint'
          : right >= 2
            ? 'right_earlier_hint'
            : 'insufficient';
    candidates.push({
      channelIds: pair.channelIds,
      matches: matches.sort((a, b) => a.videoIds[0].localeCompare(b.videoIds[0])),
      anchorIds,
      editedMatches,
      chronology,
      earlierMatchCounts: earlier,
      copyingVerified: false as const,
      ownershipVerified: false as const,
    });
  }
  candidates.sort(
    (a, b) =>
      b.matches.length - a.matches.length ||
      b.anchorIds.length - a.anchorIds.length ||
      a.channelIds.join('|').localeCompare(b.channelIds.join('|')),
  );
  return {
    eligibleVideos,
    candidateCount: candidates.length,
    ambiguousEdges,
    skippedDenseWindows: dense.size,
    pairs: candidates.slice(0, 200),
    caveat:
      'Limited multilingual anchors and near durations; verify dates and audiovisual content.',
  };
}
