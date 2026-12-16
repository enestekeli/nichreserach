import { DEFAULT_CRAWL_CONFIG } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import { CheckpointSchema } from './checkpoint-validation.js';
import { createStorage } from './index.js';

const snapshot = {
  runId: 'test',
  config: DEFAULT_CRAWL_CONFIG,
  frontier: [],
  budgets: {
    videosScanned: 2,
    channelFetches: 1,
    requestsTotal: 3,
    requestsClassA: 2,
    requestsClassB: 1,
  },
  sessionSeen: ['video1', 'video2'],
  currentSeedId: null,
  currentDepth: 1,
};

describe('checkpoint validation', () => {
  it('accepts the original checkpoint format and optional new fields', () => {
    expect(CheckpointSchema.safeParse(snapshot).success).toBe(true);
    expect(
      CheckpointSchema.safeParse({
        ...snapshot,
        pendingSeed: { cards: [], query: 'test', ordered: null, nextIndex: 0 },
        pendingExpansion: null,
      }).success,
    ).toBe(true);
  });

  it.each([
    { budgets: { ...snapshot.budgets, requestsTotal: 2 } },
    { budgets: { ...snapshot.budgets, requestsClassB: -1 } },
    { frontier: [null] },
    { sessionSeen: [3] },
    { sessionSeen: ['video1', 'video1'] },
    { evaluatedChannels: ['channel1', 'channel1'] },
    { seededQueries: ['q', 'q'] },
    { queryWork: [['q', { searches: 1, budgetRequests: 1 }], ['q', { searches: 2, budgetRequests: 2 }]] },
    { queryWork: [['test', { searches: -1, budgetRequests: 0 }]] },
    { pendingSeed: { cards: [], query: null, ordered: null, nextIndex: 1 } },
    { pendingExpansion: { node: null, cards: [], nextIndex: 0, explorable: [] } },
  ])('rejects malformed state %#', (patch) => {
    expect(CheckpointSchema.safeParse({ ...snapshot, ...patch }).success).toBe(false);
  });

  it('finds a valid checkpoint beyond a page of corrupt rows with tied timestamps', () => {
    const storage = createStorage({ path: ':memory:', appVersion: 'test' });
    try {
      storage.runs.create('a-valid', DEFAULT_CRAWL_CONFIG, null);
      storage.runs.saveSnapshot({ ...snapshot, runId: 'a-valid' });
      storage.runs.setStatus('a-valid', 'interrupted');
      for (let i = 0; i < 70; i++) {
        const runId = `z-broken-${i}`;
        storage.runs.create(runId, DEFAULT_CRAWL_CONFIG, null);
        storage.runs.setStatus(runId, 'interrupted');
        storage.handle.raw
          .prepare('UPDATE runs SET frontier_snapshot_json = ? WHERE run_id = ?')
          .run('{broken', runId);
      }
      storage.handle.raw.exec('UPDATE runs SET started_at = 1');
      expect(storage.runs.findResumeCandidate()).toBe('a-valid');
      expect(storage.runs.findResumable()?.runId).toBe('a-valid');
      expect(storage.runs.loadSnapshot('z-broken-0')).toBeNull();
      storage.handle.raw
        .prepare('UPDATE runs SET stats_json = ? WHERE run_id = ?')
        .run('{broken', 'a-valid');
      expect(storage.runs.get('a-valid')?.stats).toBeNull();
      storage.runs.setStatus('a-valid', 'completed');
      expect(storage.runs.findResumeCandidate()).toBeNull();
    } finally {
      storage.close();
    }
  });

  it('rejects a checkpoint belonging to another run even on a direct load', () => {
    const storage = createStorage({ path: ':memory:', appVersion: 'test' });
    try {
      storage.runs.create('test', DEFAULT_CRAWL_CONFIG, null);
      storage.handle.raw
        .prepare('UPDATE runs SET frontier_snapshot_json = ? WHERE run_id = ?')
        .run(JSON.stringify({ ...snapshot, runId: 'other' }), 'test');
      expect(storage.runs.loadSnapshot('test')).toBeNull();
    } finally {
      storage.close();
    }
  });

  it('does not advertise malformed persisted state for resume', () => {
    const storage = createStorage({ path: ':memory:', appVersion: 'test' });
    try {
      storage.runs.create('test', DEFAULT_CRAWL_CONFIG, null);
      storage.runs.saveSnapshot(snapshot);
      storage.runs.setStatus('test', 'interrupted');
      expect(storage.runs.findResumeCandidate()).toBe('test');
      storage.handle.raw
        .prepare('UPDATE runs SET frontier_snapshot_json = ? WHERE run_id = ?')
        .run(JSON.stringify({ ...snapshot, frontier: [null] }), 'test');
      expect(storage.runs.loadInterruptedSnapshot('test')).toBeNull();
      expect(storage.runs.findResumeCandidate()).toBeNull();
    } finally {
      storage.close();
    }
  });
});

describe('channel cache recovery', () => {
  it('treats malformed uploads JSON as a missing snapshot, preserving metadata', async () => {
    const storage = createStorage({ path: ':memory:', appVersion: 'test' });
    try {
      await storage.channels.putVerdict('UC_test', 'user_blocked', null);
      storage.handle.raw
        .prepare(
          'UPDATE channels SET uploads_json = ?, snapshot_fetched_at = ? WHERE channel_id = ?',
        )
        .run('{broken', 1000, 'UC_test');
      const cached = await storage.channels.get('UC_test');
      expect(cached?.snapshot).toBeNull();
      expect(cached?.verdict).toBe('user_blocked');
    } finally {
      storage.close();
    }
  });
});
