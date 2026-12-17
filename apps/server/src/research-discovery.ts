import type { DbHandle } from '@hype/db';
import { FunnelStatsSchema } from '@hype/shared';
import { discoveryReward, type ResearchFit } from './research-fit.js';

interface RunRow {
  runId: string;
  profile: string;
  language: string | null;
  status: string;
  statsJson: string | null;
}

/** Denominator and numerator are from the same completed/aborted automatic runs. */
export function discoveryEvidence(raw: DbHandle['raw'], tiers: ReadonlyMap<string, ResearchFit>) {
  const runs = raw
    .prepare(
      `select run_id as runId, json_extract(config_json, '$.discoveryProfile') as profile,
              json_extract(config_json, '$.crawlLanguages[0]') as language, status,
              stats_json as statsJson
         from runs where json_valid(config_json)
          and json_extract(config_json, '$.discoveryProfile') is not null
          and status in ('completed', 'aborted')
         order by started_at desc limit 400`,
    )
    .all() as RunRow[];
  const captures = raw.prepare(
    `select seed_query as query, channel_id as channelId from videos
       where run_id = ? and score_type = 'channel' and status != 'discarded'`,
  );
  const totals = new Map<
    string,
    {
      query: string;
      language: string | null;
      searches: number;
      budgetRequests: number;
      scanned: number;
      runCount: number;
      ids: Set<string>;
    }
  >();
  let measuredRuns = 0;
  for (const run of runs) {
    if (run.statsJson === null) continue;
    let stats: ReturnType<typeof FunnelStatsSchema.safeParse>;
    try {
      stats = FunnelStatsSchema.safeParse(JSON.parse(run.statsJson));
    } catch {
      continue;
    }
    if (!stats.success) continue;
    const seeds = (stats.data.seedPerformance ?? []).filter((seed) => seed.searches > 0);
    if (
      new Set(seeds.map((seed) => seed.query)).size !== seeds.length ||
      seeds.every((seed) => seed.budgetRequests <= 0)
    ) {
      continue;
    }
    measuredRuns += 1;
    const cards = new Map<string, Set<string>>();
    for (const card of captures.iterate(run.runId) as IterableIterator<{
      query: string | null;
      channelId: string;
    }>) {
      if (card.query === null) continue;
      const ids = cards.get(card.query) ?? new Set<string>();
      ids.add(card.channelId);
      cards.set(card.query, ids);
    }
    for (const seed of seeds) {
      if (seed.budgetRequests <= 0) continue;
      const key = JSON.stringify([run.language, seed.query]);
      const item = totals.get(key) ?? {
        query: seed.query,
        language: run.language,
        searches: 0,
        budgetRequests: 0,
        scanned: 0,
        runCount: 0,
        ids: new Set<string>(),
      };
      item.searches += seed.searches;
      item.budgetRequests += seed.budgetRequests;
      item.scanned += seed.scanned;
      item.runCount += 1;
      for (const id of cards.get(seed.query) ?? []) item.ids.add(id);
      totals.set(key, item);
    }
  }
  return {
    eligibleRuns: runs.length,
    measuredRuns,
    maxRuns: 400,
    queries: [...totals.values()]
      .map(({ ids, ...item }) => ({
        ...item,
        uniqueRetainedChannels: ids.size,
        strongChannels: [...ids].filter((id) => tiers.get(id) === 'strong').length,
        promisingChannels: [...ids].filter((id) => tiers.get(id) === 'promising').length,
        qualityPer100BudgetRequests:
          item.budgetRequests > 0
            ? ([...ids].reduce(
                (sum, id) => sum + discoveryReward(tiers.get(id) ?? 'insufficient'),
                0,
              ) *
                100) /
              item.budgetRequests
            : null,
        channelsPer100BudgetRequests:
          item.budgetRequests > 0 ? (ids.size * 100) / item.budgetRequests : null,
      }))
      .sort((a, b) => b.uniqueRetainedChannels - a.uniqueRetainedChannels),
  };
}
