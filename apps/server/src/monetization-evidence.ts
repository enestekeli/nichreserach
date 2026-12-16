import { normalizeTopicText } from '@hype/core';
import type { RawVideoCard } from '@hype/shared';

export const MONETIZATION_POLICIES = [
  {
    id: 'channel_monetization',
    url: 'https://support.google.com/youtube/answer/1311392',
  },
  {
    id: 'ads_without_ypp',
    url: 'https://support.google.com/youtube/answer/2475463',
  },
  {
    id: 'synthetic_content_disclosure',
    url: 'https://support.google.com/youtube/answer/14328491',
  },
  {
    id: 'advertiser_friendly',
    url: 'https://support.google.com/youtube/answer/6162278',
  },
] as const;

export type EvidenceKind =
  | 'official_active'
  | 'official_suspended'
  | 'creator_report_active'
  | 'creator_report_suspended'
  | 'membership_button'
  | 'ads_seen';

export interface MonetizationObservation {
  channelId: string;
  kind: EvidenceKind;
  observedAt: string;
  sourceUrl: string;
}

const KINDS = new Set<string>([
  'official_active',
  'official_suspended',
  'creator_report_active',
  'creator_report_suspended',
  'membership_button',
  'ads_seen',
]);

/** User-curated assertions, not independently authenticated by this parser. */
export function parseMonetizationObservations(input: unknown, now: number) {
  const observations: MonetizationObservation[] = [];
  let invalidRows = 0;
  let duplicateRows = 0;
  const seen = new Set<string>();
  if (!Array.isArray(input)) return { observations, invalidRows: 1, duplicateRows };
  for (const row of input) {
    if (
      !row ||
      typeof row !== 'object' ||
      typeof row.channelId !== 'string' ||
      !row.channelId.trim() ||
      !KINDS.has(row.kind) ||
      typeof row.observedAt !== 'string' ||
      !Number.isFinite(Date.parse(row.observedAt)) ||
      Date.parse(row.observedAt) > now ||
      typeof row.sourceUrl !== 'string'
    ) {
      invalidRows += 1;
      continue;
    }
    try {
      const url = new URL(row.sourceUrl);
      if (url.protocol !== 'https:' || url.username || url.password) {
        throw new Error('Public HTTPS source required');
      }
      // Fragments and equivalent timestamp representations are not new sources.
      url.hash = '';
      const channelId = row.channelId.trim();
      const observedAt = new Date(row.observedAt).toISOString();
      const key = JSON.stringify([channelId, row.kind, observedAt, url.href]);
      if (seen.has(key)) {
        duplicateRows += 1;
        continue;
      }
      seen.add(key);
      observations.push({ channelId, kind: row.kind, observedAt, sourceUrl: url.href });
    } catch {
      invalidRows += 1;
    }
  }
  return { observations, invalidRows, duplicateRows };
}

const DAY = 86_400_000;

export function summarizeMonetization(
  observations: readonly MonetizationObservation[],
  now: number,
) {
  const ordered = [...observations].sort(
    (a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt),
  );
  const direct = ordered.filter(
    (item) => item.kind.startsWith('official_') || item.kind.startsWith('creator_report_'),
  );
  const latest = direct[0];
  const fresh = latest && now - Date.parse(latest.observedAt) <= 30 * DAY;
  const conflict = latest
    ? direct.some(
        (item) =>
          item.observedAt === latest.observedAt &&
          item.kind.endsWith('_active') !== latest.kind.endsWith('_active'),
      )
    : false;
  return {
    status:
      !fresh || !latest || conflict
        ? 'unknown'
        : latest.kind.endsWith('_active')
          ? 'reported_active'
          : 'reported_suspended',
    latestDirect: latest ?? null,
    stale: !!latest && !fresh,
    conflict,
    observationCount: ordered.length,
    observations: ordered.slice(0, 20),
    independentlyVerified: false as const,
    adRevenueVerified: false as const,
  };
}

/** Titles can suggest repetitive packaging, never establish script or policy violations. */
export function titleRepetitionEvidence(uploads: readonly RawVideoCard[]) {
  const recent = [...new Map(uploads.map((video) => [video.videoId, video])).values()]
    .filter((video) => video.kind === 'video' && (video.durationSec ?? 0) >= 480)
    .sort((a, b) => (a.publishedAgeDays ?? Infinity) - (b.publishedAgeDays ?? Infinity))
    .slice(0, 15);
  const entries = recent.map((video) => ({
    id: video.videoId,
    tokens: new Set(normalizeTopicText(video.title).split(' ').filter(Boolean)),
  }));
  const matched = new Set<string>();
  const pairs: { videoIds: [string, string]; similarity: number }[] = [];
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i];
      const b = entries[j];
      if (!a || !b || a.tokens.size < 5 || b.tokens.size < 5) continue;
      const shared = [...a.tokens].filter((token) => b.tokens.has(token)).length;
      const similarity = shared / (a.tokens.size + b.tokens.size - shared);
      if (similarity < 0.8) continue;
      matched.add(a.id);
      matched.add(b.id);
      pairs.push({ videoIds: [a.id, b.id], similarity });
    }
  }
  const share = recent.length ? matched.size / recent.length : null;
  return {
    sampled: recent.length,
    matchedVideos: matched.size,
    share,
    pairs: pairs.slice(0, 20),
    reviewRequired: recent.length >= 4 && matched.size >= 3 && (share ?? 0) >= 0.5,
    contentVerified: false as const,
  };
}
