import { openDatabase } from '@hype/db';
import { expect, it } from 'vitest';
import { auditDiscovery } from './discovery-audit.js';

it('reports empty windows without inventing quality rates', () => {
  const handle = openDatabase(':memory:');
  try {
    const now = 1_800_000_000_000;
    const report = auditDiscovery(handle.raw, now, 3);
    expect(report.pool.channelsWithCacheRow).toBe(0);
    expect(report.previous.to).toBe(report.recent.from);
    expect(report.recent.measuredRuns).toBe(0);
    expect(report.recent.qualityPer100BudgetRequests).toBeNull();
    expect(() => auditDiscovery(handle.raw, now, 0)).toThrow();
  } finally {
    handle.close();
  }
});
