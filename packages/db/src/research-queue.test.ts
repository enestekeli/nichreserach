import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openResearchQueue } from './research-queue.js';

function fixture(run: (path: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'research-queue-'));
  try {
    run(join(dir, 'queue.db'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('persistent research queue', () => {
  it('serializes two workers and respects dependency order across reopen', () => {
    fixture((path) => {
      const a = openResearchQueue(path, () => 1000);
      const b = openResearchQueue(path, () => 1000);
      try {
        const [first, second] = a.enqueue(['scripts', 'media-review']);
        const claimed = a.claim();
        expect(claimed?.id).toBe(first);
        expect(b.claim()).toBeNull();
        expect(a.finish(claimed?.id ?? '', claimed?.token ?? '', true)).toBe(true);
        expect(b.claim()?.id).toBe(second);
      } finally {
        a.close();
        b.close();
      }
      const reopened = openResearchQueue(path);
      try {
        expect(reopened.list().map((job) => job.state)).toEqual(['running', 'succeeded']);
        expect(reopened.claim()).toBeNull();
      } finally {
        reopened.close();
      }
    });
  });

  it('retries with bounded backoff and blocks dependent work on terminal failure', () => {
    fixture((path) => {
      let at = 1000;
      const queue = openResearchQueue(path, () => at);
      try {
        const [id] = queue.enqueue(['scripts', 'benchmark']);
        for (let i = 0; i < 3; i++) {
          const job = queue.claim();
          expect(job?.id).toBe(id);
          expect(job?.attempts).toBe(i + 1);
          expect(queue.finish(job?.id ?? '', job?.token ?? '', false, 'failure')).toBe(true);
          expect(queue.claim()).toBeNull();
          at += 60_000 * 2 ** i;
        }
        expect(queue.get(id ?? '')?.state).toBe('failed');
        expect(queue.claim()).toBeNull();
        expect(queue.retry(id ?? '')).toBe(true);
        expect(queue.claim()?.attempts).toBe(1);
      } finally {
        queue.close();
      }
    });
  });

  it('requires the current claim token for completion and interrupted recovery', () => {
    fixture((path) => {
      const queue = openResearchQueue(path, () => 1000);
      try {
        const [id] = queue.enqueue(['semantic']);
        const old = queue.claim();
        expect(queue.recoverStopped(id ?? '', 'wrong')).toBe(false);
        expect(queue.recoverStopped(id ?? '', old?.token ?? '')).toBe(true);
        const next = queue.claim();
        expect(next?.token).not.toBe(old?.token);
        expect(queue.finish(id ?? '', old?.token ?? '', true)).toBe(false);
        expect(queue.finish(id ?? '', next?.token ?? '', true)).toBe(true);
      } finally {
        queue.close();
      }
    });
  });

  it('cancels downstream pending stages and permits a new pipeline', () => {
    fixture((path) => {
      const queue = openResearchQueue(path, () => 1000);
      try {
        const [first, second, third] = queue.enqueue(['scripts', 'media-review', 'benchmark']);
        expect(queue.cancel(second ?? '')).toBe(true);
        expect(queue.get(first ?? '')?.state).toBe('pending');
        expect(queue.get(third ?? '')?.state).toBe('cancelled');
        expect(queue.get(third ?? '')?.error).toBe('prerequisite cancelled');
        expect(queue.cancel(first ?? '')).toBe(true);
        expect(queue.enqueue(['scripts', 'media-review', 'benchmark'])).toHaveLength(3);
      } finally {
        queue.close();
      }
    });
  });

  it('permits abandoning failed prerequisites without leaving blocked pending jobs', () => {
    fixture((path) => {
      let at = 1000;
      const queue = openResearchQueue(path, () => at);
      try {
        const [first, second] = queue.enqueue(['scripts', 'benchmark']);
        for (let i = 0; i < 3; i++) {
          const job = queue.claim();
          expect(queue.finish(job?.id ?? '', job?.token ?? '', false)).toBe(true);
          at += 60_000 * 2 ** i;
        }
        expect(queue.get(first ?? '')?.state).toBe('failed');
        expect(queue.cancel(first ?? '')).toBe(true);
        expect(queue.get(second ?? '')?.state).toBe('cancelled');
        expect(queue.retry(first ?? '')).toBe(false);
      } finally {
        queue.close();
      }
    });
  });

  it('rolls back a duplicate sequence and never cancels a running job', () => {
    fixture((path) => {
      const queue = openResearchQueue(path, () => 1000);
      try {
        const [id] = queue.enqueue(['benchmark']);
        expect(() => queue.enqueue(['scripts', 'benchmark'])).toThrow();
        expect(queue.list()).toHaveLength(1);
        queue.claim();
        expect(queue.cancel(id ?? '')).toBe(false);
      } finally {
        queue.close();
      }
    });
  });
});
