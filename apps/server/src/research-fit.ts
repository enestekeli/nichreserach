import { median, normalizeTopicText, summarizeFormat } from '@hype/core';
import type { RawVideoCard } from '@hype/shared';
import type { channelQuality } from './research-quality.js';

export type ResearchFit =
  | 'strong'
  | 'promising'
  | 'review'
  | 'off_format'
  | 'insufficient'
  | 'excluded';

// Soft evidence only: a title can describe a topic instead of the production method.
const PHYSICAL =
  /\b(i bought|i built|i restored|full build|my daily routine|my morning routine|compramos un|restaurando mi|restaurando meu|ich kaufe|ich baue|arabami tamir|evimi yeniledim)\b/;
const PLAY =
  /\b(roblox but|minecraft but|i played|i play roblox|playing minecraft|jugando a roblox|jogando minecraft|roblox oynadim)\b/;
const NARRATIVE =
  /\b(explained|documentary|hidden history|what life was like|what if|the story of|documental|documentario|dokumentation|doku|belgesel|nasil yasiyordu|bilinmeyen tarih)\b/;

export function assessResearchFit(
  uploads: readonly RawVideoCard[],
  quality: ReturnType<typeof channelQuality>,
  excluded = false,
) {
  const videos = uploads.filter((video) => video.kind === 'video');
  const recent = [...videos]
    .filter((video) => (video.durationSec ?? 0) >= 480)
    .sort((a, b) => (a.publishedAgeDays ?? Infinity) - (b.publishedAgeDays ?? Infinity))
    .slice(0, 10);
  const evidence = { physical: 0, play: 0, narrative: 0 };
  for (const video of recent) {
    const title = normalizeTopicText(video.title);
    if (PHYSICAL.test(title)) evidence.physical += 1;
    if (PLAY.test(title)) evidence.play += 1;
    if (NARRATIVE.test(title)) evidence.narrative += 1;
  }
  const mature = videos
    .filter(
      (v) =>
        (v.durationSec ?? 0) >= 480 && v.viewsApprox !== null && (v.publishedAgeDays ?? 0) >= 2,
    )
    .sort((a, b) => (a.publishedAgeDays ?? 0) - (b.publishedAgeDays ?? 0))
    .slice(0, 10);
  const medianViews = median(mature.map((v) => v.viewsApprox ?? 0));
  const reasons: string[] = [];
  let tier: ResearchFit = 'review';
  if (excluded) {
    tier = 'excluded';
    reasons.push('own_or_blocked');
  } else if (
    quality.flags.includes('missing_snapshot') ||
    quality.flags.includes('stale_snapshot')
  ) {
    tier = 'insufficient';
    reasons.push('missing_or_stale_snapshot');
  } else if (summarizeFormat(recent).repeatedOffFormat) {
    tier = 'off_format';
    reasons.push('repeated_explicit_format');
  } else if (
    recent.length >= 4 &&
    Math.max(evidence.physical, evidence.play) / recent.length >= 0.4
  ) {
    reasons.push('possible_physical_or_gameplay_format');
  } else if (quality.matureSample < 3) {
    tier = 'insufficient';
    reasons.push('too_few_mature_videos');
  } else if (quality.flags.includes('single_video_dominance')) {
    reasons.push('single_video_dominance');
  } else if (
    quality.matureSample >= 8 &&
    (quality.targetDurationShare ?? 0) >= 0.5 &&
    (medianViews ?? 0) >= 10_000
  ) {
    tier = 'strong';
    reasons.push('consistent_target_length_and_views');
  } else if (
    quality.targetDurationVideos >= 2 &&
    (quality.targetDurationShare ?? 0) >= 0.35 &&
    (medianViews ?? 0) >= 5000
  ) {
    tier = 'promising';
    reasons.push('early_or_partial_target_length_evidence');
  } else {
    reasons.push('target_length_or_performance_unconfirmed');
  }
  return {
    tier,
    reasons,
    evidence,
    formatSampleSize: recent.length,
    narrativeTitleShare: recent.length ? evidence.narrative / recent.length : null,
    medianViews,
    productionVerified: false as const,
  };
}

export function discoveryReward(tier: ResearchFit): number {
  return tier === 'strong' ? 1 : tier === 'promising' ? 0.5 : 0;
}
