import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EngineSnapshot } from '@hype/core';
import { DEFAULT_CRAWL_CONFIG } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import { createStorage } from './index.js';
import { createCardCheckpointPersister } from './subscriber.js';

const first: EngineSnapshot = {
  runId: 'test',
  config: DEFAULT_CRAWL_CONFIG,
  frontier: [],
  budgets: {
    videosScanned: 1,
    channelFetches: 0,
    requestsTotal: 0,
    requestsClassA: 0,
    requestsClassB: 0,
  },
  sessionSeen: ['a'],
  currentSeedId: null,
  currentDepth: 1,
};
const second = { ...first, sessionSeen: ['a', 'b'] };

describe('incremental checkpoint storage', () => {
  it('reads legacy snapshots, appends IDs and reopens with either writer mode', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'incremental-checkpoint-'));
    const path = join(dir, 'test.db');
    try {
      const legacy = createStorage({ path, appVersion: 'test' });
      await new Promise<void>((resolve) => setImmediate(resolve));
      try {
        legacy.runs.create('test', DEFAULT_CRAWL_CONFIG, null);
        legacy.runs.saveSnapshot(first);
      } finally {
        legacy.close();
      }
      const incremental = createStorage({
        path,
        appVersion: 'test',
        incrementalCheckpoints: true,
      });
      await new Promise<void>((resolve) => setImmediate(resolve));
      try {
        expect(incremental.runs.loadSnapshot('test')).toEqual(first);
        incremental.runs.saveSnapshot(first);
        incremental.runs.saveSnapshot(second);
        expect(incremental.runs.loadSnapshot('test')).toEqual(second);
      } finally {
        incremental.close();
      }
      const reopened = createStorage({ path, appVersion: 'test' });
      await new Promise<void>((resolve) => setImmediate(resolve));
      try {
        expect(reopened.runs.loadInterruptedSnapshot('test')).toEqual(second);
        reopened.runs.saveSnapshot(second);
        expect(reopened.runs.loadSnapshot('test')).toEqual(second);
      } finally {
        reopened.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rolls back appended IDs, observation and snapshot on a failed outer transaction', () => {
    const storage = createStorage({
      path: ':memory:',
      appVersion: 'test',
      incrementalCheckpoints: true,
    });
    try {
      storage.runs.create('test', DEFAULT_CRAWL_CONFIG, null);
      storage.runs.saveSnapshot(first);
      const commit = createCardCheckpointPersister(storage);
      const decisions = [
        { type: 'video_skipped', videoId: 'b', stage: 'score', reason: 'below_threshold' },
      ] as const;
      const outer = storage.handle.raw.transaction(() => {
        commit(second, decisions);
        throw new Error('injected rollback');
      });
      expect(() => outer.immediate()).toThrow('injected rollback');
      expect(storage.runs.loadSnapshot('test')).toEqual(first);
      expect(storage.observations.listForRun('test')).toEqual([]);
      commit(second, decisions);
      expect(storage.runs.loadSnapshot('test')).toEqual(second);
      expect(storage.observations.listForRun('test')).toHaveLength(1);
    } finally {
      storage.close();
    }
  });

  it('refuses a changed prefix and detects missing persisted IDs', () => {
    const storage = createStorage({
      path: ':memory:',
      appVersion: 'test',
      incrementalCheckpoints: true,
    });
    try {
      storage.runs.create('test', DEFAULT_CRAWL_CONFIG, null);
      storage.runs.saveSnapshot(second);
      expect(() => storage.runs.saveSnapshot({ ...second, sessionSeen: ['x', 'b'] })).toThrow(
        'not append-only',
      );
      expect(storage.runs.loadSnapshot('test')).toEqual(second);
      storage.handle.raw.prepare('DELETE FROM checkpoint_seen WHERE position = 0').run();
      expect(storage.runs.loadSnapshot('test')).toBeNull();
    } finally {
      storage.close();
    }
  });
});
