import { DEFAULT_CRAWL_CONFIG } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import { Budgets } from './budgets.js';

describe('transport request budget', () => {
  it('does not double-count estimated calls and rejects excess dispatches', () => {
    const budgets = new Budgets({ ...DEFAULT_CRAWL_CONFIG, requestBudget: 2 }, true);
    budgets.recordChannelFetch();
    budgets.recordClassA(2);
    budgets.recordClassB();
    expect(budgets.snapshot.requestsTotal).toBe(0);
    expect(budgets.admitTransportAttempt('A')).toBe(true);
    expect(budgets.admitTransportAttempt('B')).toBe(true);
    expect(budgets.admitTransportAttempt('B')).toBe(false);
    expect(budgets.snapshot).toEqual({
      videosScanned: 0,
      channelFetches: 1,
      requestsTotal: 2,
      requestsClassA: 1,
      requestsClassB: 1,
    });
  });
});
