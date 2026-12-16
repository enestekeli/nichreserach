import { DEFAULT_CRAWL_CONFIG } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import { createStorage } from './index.js';

describe('prepared observation batches', () => {
  it('rolls back the whole batch and retries without losing first observations', () => {
    const storage = createStorage({ path: ':memory:', appVersion: 'test' });
    try {
      storage.runs.create('run', DEFAULT_CRAWL_CONFIG, null);
      const input = { runId: 'run', depth: 0, stage: 'caught', verdict: 'caught' } as const;
      storage.observations.record({ ...input, videoId: 'first', details: { title: 'original' } });
      storage.observations.record({ ...input, videoId: 'second' });
      storage.observations.record({ ...input, videoId: 'first', details: { title: 'duplicate' } });
      storage.handle.raw.exec(`
        CREATE TRIGGER fail_batch BEFORE INSERT ON observations
        WHEN NEW.video_id = 'second'
        BEGIN SELECT RAISE(ABORT, 'batch failure'); END;
      `);
      expect(() => storage.observations.flush()).toThrow('batch failure');
      expect(storage.observations.listForRun('run')).toEqual([]);
      storage.handle.raw.exec('DROP TRIGGER fail_batch');
      storage.observations.flush();
      storage.observations.flush();
      const rows = storage.observations.listForRun('run');
      expect(rows.map((row) => row.videoId)).toEqual(['first', 'second']);
      expect(rows[0]?.details?.title).toBe('original');
    } finally {
      storage.close();
    }
  });

  it('uses an ordered index for the interrupted-run keyset query', () => {
    const storage = createStorage({ path: ':memory:', appVersion: 'test' });
    try {
      const plan = storage.handle.raw
        .prepare(`
        EXPLAIN QUERY PLAN SELECT run_id, started_at FROM runs
        WHERE status = ? AND frontier_snapshot_json IS NOT NULL
          AND (started_at, run_id) < (?, ?)
        ORDER BY started_at DESC, run_id DESC LIMIT 32
      `)
        .all('interrupted', 100, 'z') as { detail: string }[];
      expect(plan.some((row) => row.detail.includes('idx_runs_resume_order'))).toBe(true);
      expect(plan.some((row) => row.detail.includes('TEMP B-TREE'))).toBe(false);
    } finally {
      storage.close();
    }
  });
});
