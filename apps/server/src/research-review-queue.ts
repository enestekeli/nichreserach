import type { assessResearchFit } from './research-fit.js';
import type { channelQuality } from './research-quality.js';

interface ReviewInput {
  id: string;
  name: string | null;
  titleLanguages: Record<string, number>;
  fit: ReturnType<typeof assessResearchFit>;
  quality: ReturnType<typeof channelQuality>;
  h24ViewsPerDay: number | null;
  d7ViewsPerDay: number | null;
  breakout: boolean;
}

const ACTIONS = [
  'refresh_snapshot',
  'collect_more',
  'verify_format',
  'verify_consistency',
  'near_threshold',
  'monitor_performance',
  'inspect_duration',
  'inspect_other',
] as const;
type Action = (typeof ACTIONS)[number];

function inspect(row: ReviewInput) {
  const { fit, quality } = row;
  const blockers = [...fit.reasons];
  const stale = fit.reasons.includes('missing_or_stale_snapshot');
  const format = fit.reasons.includes('possible_physical_or_gameplay_format');
  const dominant = quality.flags.includes('single_video_dominance');
  const sample = quality.matureSample;
  const share = quality.targetDurationShare;
  const views = fit.medianViews;
  if (sample < 3) blockers.push('mature_sample_below_3');
  else if (sample < 8) blockers.push('mature_sample_below_8');
  if (quality.targetDurationVideos < 2) blockers.push('target_video_count_below_2');
  if (share === null) blockers.push('target_share_unmeasured');
  else if (share < 0.35) blockers.push('target_share_below_35_percent');
  if (views === null) blockers.push('median_views_unmeasured');
  else if (views < 5000) blockers.push('median_views_below_5000');
  if (quality.invalidRows || quality.duplicateRows) blockers.push('snapshot_row_quality');
  if (dominant) blockers.push('single_video_dominance');
  let action: Action = 'inspect_other';
  if (stale) action = 'refresh_snapshot';
  else if (sample < 3) action = 'collect_more';
  else if (format) action = 'verify_format';
  else if (dominant) action = 'verify_consistency';
  else if (
    views !== null &&
    views >= 4000 &&
    share !== null &&
    share >= 0.25 &&
    quality.targetDurationVideos >= 2
  ) {
    action = 'near_threshold';
  } else if (share !== null && share < 0.35) action = 'inspect_duration';
  else if (views !== null && views < 5000) action = 'monitor_performance';

  // Priority is within an action, not promotion to a stronger research tier.
  const rate = row.h24ViewsPerDay ?? row.d7ViewsPerDay;
  const priority = Math.round(
    30 * Math.min((views ?? 0) / 10000, 1) +
      25 * Math.min((share ?? 0) / 0.5, 1) +
      15 * Math.min(sample / 8, 1) +
      20 * Math.min(Math.max(rate ?? 0, 0) / 3000, 1) +
      (row.breakout ? 10 : 0),
  );
  const ranked = Object.entries(row.titleLanguages).sort((a, b) => b[1] - a[1]);
  const first = ranked[0];
  const language = first && first[1] > (ranked[1]?.[1] ?? 0) ? first[0] : 'unknown';
  return {
    id: row.id,
    name: row.name,
    tier: fit.tier,
    action,
    language,
    priority,
    blockers: [...new Set(blockers)],
    medianViews: views,
    matureSample: sample,
    targetDurationShare: share,
    targetDurationVideos: quality.targetDurationVideos,
    topViewShare: quality.topViewShare,
    snapshotAgeHours: quality.snapshotAgeHours,
    h24ViewsPerDay: row.h24ViewsPerDay,
    d7ViewsPerDay: row.d7ViewsPerDay,
    breakout: row.breakout,
    productionVerified: false as const,
  };
}

/** One mutually exclusive action per review/insufficient channel, no database mutation. */
export function buildChannelReviewQueue(input: readonly ReviewInput[]) {
  const seen = new Set<string>();
  const rows: ReturnType<typeof inspect>[] = [];
  for (const row of input) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    if (row.fit.tier !== 'review' && row.fit.tier !== 'insufficient') continue;
    rows.push(inspect(row));
  }
  return {
    total: rows.length,
    groups: ACTIONS.map((action) => {
      const members = rows.filter((row) => row.action === action);
      members.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
      return { action, count: members.length, rows: members };
    }),
    caveat: 'Review priority only; original fit tiers and channel verdicts are unchanged.',
  };
}
