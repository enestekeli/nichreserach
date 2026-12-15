import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { openResearchGate, openResearchQueue } from '@hype/db';
import { describe, expect, it } from 'vitest';
import { recoverStoppedResearchWorker } from './research-recovery.js';
import { eligibleResearchKinds } from './research-resources.js';

const GIB = 1024 ** 3;

describe('research resource admission', () => {
  it('preserves host memory and defers the semantic stage first', () => {
    expect(eligibleResearchKinds(GIB / 2, 16 * GIB)).toEqual([]);
    expect(eligibleResearchKinds(2 * GIB, 16 * GIB)).toEqual([
      'scripts',
      'media-review',
      'benchmark',
    ]);
    expect(eligibleResearchKinds(4 * GIB, 16 * GIB)).toContain('semantic');
  });

  it('does not claim a stage excluded by the memory budget', () => {
    const dir = mkdtempSync(resolve(tmpdir(), 'research-admission-'));
    const queue = openResearchQueue(resolve(dir, 'jobs.db'));
    try {
      queue.enqueue(['semantic']);
      expect(queue.claim(undefined, eligibleResearchKinds(2 * GIB, 16 * GIB))).toBeNull();
      expect(queue.list()[0]?.attempts).toBe(0);
    } finally {
      queue.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('research worker recovery', () => {
  it('recovers only an identified stopped local worker, invalidating its claim token', () => {
    const dir = mkdtempSync(resolve(tmpdir(), 'research-recovery-'));
    const queue = openResearchQueue(resolve(dir, 'jobs.db'));
    const gate = openResearchGate(resolve(dir, 'gate.db'));
    try {
      queue.enqueue(['scripts']);
      const old = queue.claim({ pid: process.pid, host: 'local' });
      expect(old?.token).toBeTruthy();
      const token = gate.acquire('scripts', old?.token ?? '');
      expect(token).not.toBeNull();
      expect(recoverStoppedResearchWorker(queue, gate, 'other', () => true)).toBe(false);
      expect(recoverStoppedResearchWorker(queue, gate, 'local', () => false)).toBe(false);
      expect(recoverStoppedResearchWorker(queue, gate, 'local', () => true)).toBe(true);
      expect(gate.owner()).toBeNull();
      const next = queue.claim();
      expect(next?.id).toBe(old?.id);
      expect(next?.token).not.toBe(old?.token);
      expect(queue.finish(old?.id ?? '', old?.token ?? '', true)).toBe(false);
      expect(recoverStoppedResearchWorker(queue, gate, 'local', () => true)).toBe(false);
    } finally {
      gate.close();
      queue.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
