import { normalizeTopicText } from '@hype/core';

export interface QueryEvidence {
  searches: number;
  requests: number;
  reward: number;
}

export interface DiscoveryTrial {
  query: string;
  reason: 'exploration' | 'dynamic' | 'measured' | 'fallback';
}

/** Six query slots, not six equal request-budget allocations. No permanent blacklist. */
export function selectDiscoveryTrials(
  base: readonly string[],
  dynamic: readonly string[],
  history: ReadonlyMap<string, QueryEvidence>,
  related = false,
): DiscoveryTrial[] {
  const score = (query: string) => {
    const item = history.get(query);
    return item && item.requests > 0 ? item.reward / (item.requests + 50) : 0;
  };
  const exhausted = (query: string) => {
    const item = history.get(query);
    return !!item && item.searches >= 3 && item.requests >= 100 && score(query) === 0;
  };
  const leastTried = (a: string, b: string) =>
    (history.get(a)?.searches ?? 0) - (history.get(b)?.searches ?? 0);
  const selected: DiscoveryTrial[] = [];
  const keys: string[] = [];
  const take = (
    queries: readonly string[],
    count: number,
    reason: DiscoveryTrial['reason'],
    diverse = true,
  ) => {
    let added = 0;
    for (const query of queries) {
      if (added >= count || selected.length >= 6) break;
      const key = ` ${normalizeTopicText(query)} `;
      if (key === '  ' || keys.includes(key)) continue;
      if (diverse && keys.some((other) => other.includes(key) || key.includes(other))) continue;
      selected.push({ query, reason });
      keys.push(key);
      added += 1;
    }
  };
  const eligible = [...base, ...dynamic].filter((query) => !exhausted(query));
  const exploratory = base.filter((query) => !exhausted(query) && score(query) === 0);
  exploratory.sort(leastTried);
  // Always reserve an exploration slot when an unproven eligible query exists.
  take(exploratory, related ? 1 : 2, 'exploration');
  take(
    dynamic.filter((query) => !exhausted(query) && score(query) === 0).sort(leastTried),
    2,
    'dynamic',
  );
  take(
    eligible.filter((query) => score(query) > 0).sort((a, b) => score(b) - score(a)),
    related ? 4 : 2,
    'measured',
  );
  take(eligible.sort(leastTried), 6, 'exploration');
  take(eligible, 6, 'fallback', false);
  take(base, 6, 'fallback', false);
  return selected;
}
