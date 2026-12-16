import type { DbHandle } from '@hype/db';
import { FunnelStatsSchema } from '@hype/shared';
import { iterateDiscoveryChannels } from './discovery-intelligence.js';
import { discoveryReward, type ResearchFit } from './research-fit.js';

const DAY = 86_400_000;

interface RunRow {
  id: string;
  statsJson: string | null;
}

/** Compare equal, fully elapsed windows; quality is always evaluated at audit time. */
export function auditDiscovery(
  raw: DbHandle['raw'],
  now: number,
  days = 3,
  qualityAt = now,
) {
  if (!Number.isInteger(days) || days < 1 || days > 30) throw new Error('Invalid window days');
  const tiers = new Map<string, ResearchFit>();
  for (const channel of iterateDiscoveryChannels(raw, qualityAt)) {
    tiers.set(channel.id, channel.tier);
  }
  const runs = raw.prepare(
    `select run_id as id, stats_json as statsJson from runs
       where json_valid(config_json)
         and json_extract(config_json, '$.discoveryProfile') is not null
         and status in ('completed', 'aborted')
         and started_at >= ? and ended_at < ? and ended_at >= started_at`,
  );
  const captures = raw.prepare(
    `select distinct channel_id as id, seed_query as query from videos
       where run_id = ? and score_type = 'channel' and status != 'discarded'`,
  );
  const firstCaptures = raw.prepare(
    `select min(caught_at) as firstAt from videos
       where channel_id = ? and score_type = 'channel' and status != 'discarded'`,
  );
  function window(from: number, to: number) {
    const rows = runs.all(from, to) as RunRow[];
    const ids = new Set<string>();
    let measuredRuns = 0;
    let missingStatsRuns = 0;
    let invalidStatsRuns = 0;
    let noSearchRuns = 0;
    let duplicateSeedRuns = 0;
    let zeroBudgetRuns = 0;
    let searches = 0;
    let budgetRequests = 0;
    let scanned = 0;
    const queries = new Set<string>();
    for (const row of rows) {
      if (row.statsJson === null) {
        missingStatsRuns += 1;
        continue;
      }
      let parsed: ReturnType<typeof FunnelStatsSchema.safeParse>;
      try {
        parsed = FunnelStatsSchema.safeParse(JSON.parse(row.statsJson));
      } catch {
        invalidStatsRuns += 1;
        continue;
      }
      if (!parsed.success) {
        invalidStatsRuns += 1;
        continue;
      }
      const seeds = (parsed.data.seedPerformance ?? []).filter((s) => s.searches > 0);
      if (!seeds.length) {
        noSearchRuns += 1;
        continue;
      }
      const searched = new Set(seeds.map((s) => s.query));
      if (searched.size !== seeds.length) {
        duplicateSeedRuns += 1;
        continue;
      }
      if (seeds.reduce((sum, seed) => sum + seed.budgetRequests, 0) === 0) {
        zeroBudgetRuns += 1;
        continue;
      }
      measuredRuns += 1;
      for (const seed of seeds) {
        queries.add(seed.query);
        searches += seed.searches;
        budgetRequests += seed.budgetRequests;
        scanned += seed.scanned;
      }
      for (const card of captures.all(row.id) as { id: string; query: string | null }[]) {
        if (card.query && searched.has(card.query)) ids.add(card.id);
      }
    }
    const newIds = [...ids].filter((id) => {
      const row = firstCaptures.get(id) as { firstAt: number | null };
      return row.firstAt !== null && row.firstAt >= from && row.firstAt < to;
    });
    const strong = [...ids].filter((id) => tiers.get(id) === 'strong').length;
    const promising = [...ids].filter((id) => tiers.get(id) === 'promising').length;
    const reward = [...ids].reduce(
      (sum, id) => sum + discoveryReward(tiers.get(id) ?? 'insufficient'),
      0,
    );
    return {
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      eligibleRuns: rows.length,
      measuredRuns,
      coverage: {
        measuredShare: rows.length ? measuredRuns / rows.length : null,
        missingStatsRuns,
        invalidStatsRuns,
        noSearchRuns,
        duplicateSeedRuns,
        zeroBudgetRuns,
        retainedChannelsMissingCache: [...ids].filter((id) => !tiers.has(id)).length,
      },
      searches,
      distinctQueries: queries.size,
      budgetRequests,
      scanned,
      retainedChannels: ids.size,
      newlyRetainedChannels: newIds.length,
      newlyRetainedStrongNow: newIds.filter((id) => tiers.get(id) === 'strong').length,
      strongNow: strong,
      promisingNow: promising,
      qualityPer100BudgetRequests: budgetRequests ? (reward * 100) / budgetRequests : null,
      retainedPer100BudgetRequests: budgetRequests ? (ids.size * 100) / budgetRequests : null,
    };
  }
  const counts: Record<ResearchFit, number> = {
    strong: 0,
    promising: 0,
    review: 0,
    off_format: 0,
    insufficient: 0,
    excluded: 0,
  };
  for (const tier of tiers.values()) counts[tier] += 1;
  return {
    schema: 'hype-radar.discovery-audit.v1',
    createdAt: new Date(qualityAt).toISOString(),
    windowEnd: new Date(now).toISOString(),
    windowDays: days,
    pool: { channelsWithCacheRow: tiers.size, tiers: counts },
    previous: window(now - 2 * days * DAY, now - days * DAY),
    recent: window(now - days * DAY, now),
    caveats: [
      'Coverage includes fully contained completed/aborted automatic runs even without stats.',
      'Retained captures and quality tiers are current; not historical quality at capture.',
      'Newly retained means earliest surviving channel card is in the window, not first ever seen.',
      'Windows can contain different discovery strategies. Not a controlled causal experiment.',
      'Budget requests are internal accounting, not exact HTTP counts.',
      'Coverage excludes duplicate seed records and runs without a measured request denominator.',
    ],
  };
}
