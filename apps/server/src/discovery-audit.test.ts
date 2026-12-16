import { openDatabase } from '@hype/db';
import type { FunnelStats, RawVideoCard } from '@hype/shared';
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
    expect(report.recent.coverage.measuredShare).toBeNull();
    expect(report.recent.qualityPer100BudgetRequests).toBeNull();
    expect(() => auditDiscovery(handle.raw, now, 0)).toThrow();
  } finally {
    handle.close();
  }
});

it('compares populated windows, deduplicates channels and excludes invalid runs', () => {
  const handle = openDatabase(':memory:');
  const now = 1_800_000_000_000;
  const day = 86_400_000;
  try {
    const raw = handle.raw;
    const stats: FunnelStats = {
      scanned: 100,
      enqueued: 0,
      expanded: 0,
      matched: 2,
      depth: 0,
      maxDepth: 2,
      frontierSize: 0,
      rejects: {},
      channelCacheHits: 0,
      channelFetches: 0,
      channelNegativeHits: 0,
      requestsTotal: 100,
      requestsClassA: 100,
      requestsClassB: 0,
      http429: 0,
      emptyFeeds: 0,
      loginRequired: 0,
      parserWarnings: 0,
      channelBudgetCap: 100,
      requestBudgetCap: 100,
      startedAt: now,
      elapsedMs: 1000,
      seedPerformance: [
        { query: 'ancient sailors', searches: 1, budgetRequests: 100, scanned: 100 },
      ],
    };
    const insertRun = raw.prepare(
      `insert into runs (run_id, status, config_json, stats_json, app_version, started_at, ended_at)
       values (?, ?, ?, ?, 'test', ?, ?)`,
    );
    const config = JSON.stringify({ discoveryProfile: 'broad', crawlLanguages: ['en'] });
    insertRun.run('old', 'completed', config, JSON.stringify(stats), now - 5 * day, now - 4 * day);
    insertRun.run('new', 'completed', config, JSON.stringify(stats), now - 2 * day, now - day);
    insertRun.run('broken', 'completed', config, '{', now - day, now - day + 1000);
    insertRun.run('manual', 'completed', '{}', JSON.stringify(stats), now - day, now - day + 1000);
    const uploads: RawVideoCard[] = Array.from({ length: 8 }, (_, i) => ({
      videoId: String(i).padStart(11, '0'),
      title: 'How the ancient sailors crossed the ocean',
      channelId: 'a',
      channelName: 'A',
      kind: 'video',
      durationSec: 1500,
      viewsApprox: 20_000,
      publishedAgeDays: 5 + i,
      thumbnailUrl: null,
      sourceNodeType: 'test',
    }));
    const addChannel = raw.prepare(
      `insert into channels
       (channel_id, name, uploads_json, snapshot_fetched_at, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?)`,
    );
    addChannel.run('a', 'A', JSON.stringify(uploads), now, now, now);
    addChannel.run('b', 'B', '[]', now, now, now);
    const addCard = raw.prepare(
      `insert into videos (video_id, run_id, channel_id, title, duration_sec, views, vpd,
       projected_views, published_age_days, score_type, vsr, depth, seed_query, status, status_changed_at, caught_at)
       values (?, ?, ?, 'Title', 1500, 20000, 4000, 20000, 5, 'channel', 2, 0, ?, ?, ?, ?)`,
    );
    addCard.run('old1', 'old', 'a', 'ancient sailors', 'pooled', now, now - 4.5 * day);
    addCard.run('new1', 'new', 'a', 'ancient sailors', 'pooled', now, now - 1.5 * day);
    addCard.run('new2', 'new', 'a', 'ancient sailors', 'pooled', now, now - 1.5 * day);
    addCard.run('new3', 'new', 'b', 'ancient sailors', 'pooled', now, now - 1.5 * day);
    addCard.run('new4', 'new', 'c', 'unsearched', 'pooled', now, now - 1.5 * day);
    addCard.run('new5', 'new', 'd', 'ancient sailors', 'discarded', now, now - 1.5 * day);
    const report = auditDiscovery(raw, now, 3);
    expect(report.previous.measuredRuns).toBe(1);
    expect(report.recent.eligibleRuns).toBe(2);
    expect(report.recent.measuredRuns).toBe(1);
    expect(report.recent.coverage).toMatchObject({
      measuredShare: 0.5,
      invalidStatsRuns: 1,
      retainedChannelsMissingCache: 0,
    });
    expect(report.recent.retainedChannels).toBe(2);
    expect(report.recent.newlyRetainedChannels).toBe(1);
    expect(report.recent.newlyRetainedStrongNow).toBe(0);
    expect(report.recent.strongNow).toBe(1);
    expect(report.recent.qualityPer100BudgetRequests).toBe(1);
    expect(report.previous.newlyRetainedStrongNow).toBe(1);

    const seed = { query: 'ancient sailors', searches: 1, budgetRequests: 100, scanned: 100 };
    const unmeasured = [
      { id: 'no-search', seedPerformance: [] },
      { id: 'duplicate-seed', seedPerformance: [seed, seed] },
      { id: 'zero-budget', seedPerformance: [{ ...seed, budgetRequests: 0 }] },
    ];
    for (const row of unmeasured) {
      insertRun.run(
        row.id,
        'completed',
        config,
        JSON.stringify({ ...stats, seedPerformance: row.seedPerformance }),
        now - 2 * day,
        now - day,
      );
    }
    insertRun.run('missing', 'completed', config, null, now - 2 * day, now - day);
    const updated = auditDiscovery(raw, now, 3);
    expect(updated.recent.measuredRuns).toBe(1);
    expect(updated.recent.coverage).toMatchObject({
      measuredShare: 1 / 6,
      missingStatsRuns: 1,
      invalidStatsRuns: 1,
      noSearchRuns: 1,
      duplicateSeedRuns: 1,
      zeroBudgetRuns: 1,
    });
    expect(updated.recent.qualityPer100BudgetRequests).toBe(1);
  } finally {
    handle.close();
  }
});
