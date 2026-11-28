import {
  MARKET_LANGS,
  type Plan,
  type Review,
  type Supply,
  summarizeMarkets,
} from './market-gap.js';

export const SCORE_VERSION = 'research-priority-v1';
export const SCORE_WEIGHTS = { weekly: 0.6, yearly: 0.4 } as const;
const HOUR = 3_600_000;
const MAX_AGE = 72 * HOUR;
const MAX_SKEW = 24 * HOUR;

export function performancePoints(viewsPerDay: number): number {
  if (!Number.isFinite(viewsPerDay) || viewsPerDay < 0) {
    throw new Error('Invalid views per day');
  }
  return Math.max(0, Math.min(100, (Math.log10(Math.max(1, viewsPerDay)) - 2) * (100 / 3)));
}

type MarketRow = ReturnType<typeof summarizeMarkets>[number];

function validTime(row: MarketRow | undefined, now: number): number | null {
  const time = Date.parse(row?.observedAt ?? '');
  return Number.isFinite(time) && time <= now && now - time <= MAX_AGE ? time : null;
}

export function scoreMarkets(plan: Plan, samples: Supply[], reviews: Review[], now: number) {
  if (!Number.isFinite(now)) throw new Error('Invalid scoring timestamp');
  const markets = summarizeMarkets(plan, samples, reviews);
  const rows = [];
  for (const niche of plan) {
    for (const language of MARKET_LANGS) {
      const group = markets.filter(
        (row) => row.niche === niche.anahtar && row.language === language,
      );
      const weekly = group.find((row) => row.window === 'bu hafta');
      const yearly = group.find((row) => row.window === 'bu yıl');
      const blockers: string[] = [];
      if (!niche.sorgular[language]?.[0]) {
        blockers.push('unplanned');
      } else {
        for (const [label, row] of [
          ['weekly', weekly],
          ['yearly', yearly],
        ] as const) {
          if (row?.status !== 'sample_ready') blockers.push(`${label}_${row?.status ?? 'missing'}`);
          if (validTime(row, now) === null) blockers.push(`${label}_freshness_unverified`);
        }
        if ((weekly?.region ?? null) !== (yearly?.region ?? null)) {
          blockers.push('collection_regions_not_comparable');
        }
        const w = validTime(weekly, now);
        const y = validTime(yearly, now);
        if (w !== null && y !== null && Math.abs(w - y) > MAX_SKEW) {
          blockers.push('collection_times_not_comparable');
        }
      }
      const weeklyRate = weekly?.medianChannelViewsPerDay ?? null;
      const yearlyRate = yearly?.medianChannelViewsPerDay ?? null;
      const ready = blockers.length === 0 && weeklyRate !== null && yearlyRate !== null;
      const components = ready
        ? { weekly: performancePoints(weeklyRate), yearly: performancePoints(yearlyRate) }
        : null;
      const score = components
        ? Math.round(
            (components.weekly * SCORE_WEIGHTS.weekly + components.yearly * SCORE_WEIGHTS.yearly) *
              10,
          ) / 10
        : null;
      rows.push({
        niche: niche.anahtar,
        name: niche.ad,
        language,
        score,
        components,
        blockers,
        weekly: weekly ?? null,
        yearly: yearly ?? null,
      });
    }
  }
  const ranked = rows
    .filter((row) => row.score !== null)
    .sort(
      (a, b) =>
        (b.score ?? 0) - (a.score ?? 0) ||
        a.niche.localeCompare(b.niche) ||
        a.language.localeCompare(b.language),
    );
  return {
    version: SCORE_VERSION,
    weights: SCORE_WEIGHTS,
    anchors: { minViewsPerDay: 100, maxViewsPerDay: 100_000 },
    unmeasured: [
      'market_demand',
      'competition',
      'actual_growth',
      'production_cost',
      'sustainability',
      'localization_feasibility',
      'revenue',
    ],
    ranked,
    rows,
  };
}
