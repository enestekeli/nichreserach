import { expect, it } from 'vitest';
import { type QueryEvidence, selectDiscoveryTrials } from './discovery-policy.js';

it('reserves exploration and prioritizes measured efficiency rather than raw capture count', () => {
  const history = new Map<string, QueryEvidence>([
    ['expensive', { searches: 4, requests: 1000, reward: 10 }],
    ['efficient', { searches: 2, requests: 50, reward: 3 }],
    ['exhausted', { searches: 3, requests: 100, reward: 0 }],
  ]);
  const trials = selectDiscoveryTrials(
    ['expensive', 'efficient', 'exhausted', 'new topic', 'other topic', 'third topic'],
    ['dynamic phrase'],
    history,
    true,
  );
  expect(trials[0]?.reason).toBe('exploration');
  expect(trials.filter((trial) => trial.reason === 'measured')[0]?.query).toBe('efficient');
  expect(trials.some((trial) => trial.query === 'exhausted')).toBe(false);
  expect(trials.length).toBeLessThanOrEqual(6);
});

it('avoids redundant phrases and allows exhausted queries only as fallback', () => {
  const trials = selectDiscoveryTrials(
    ['ancient sailors', 'ANCIENT SAILORS', 'ancient sailors crossed', 'medieval castles'],
    [],
    new Map(),
  );
  expect(trials.slice(0, 2).map((trial) => trial.query)).toEqual([
    'ancient sailors',
    'medieval castles',
  ]);
  expect(trials.filter((trial) => trial.query.toLowerCase() === 'ancient sailors')).toHaveLength(1);
  expect(
    selectDiscoveryTrials(
      ['old query'],
      [],
      new Map([['old query', { searches: 3, requests: 100, reward: 0 }]]),
    ),
  ).toEqual([{ query: 'old query', reason: 'fallback' }]);
});
