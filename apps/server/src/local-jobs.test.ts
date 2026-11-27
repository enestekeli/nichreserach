import type { LocalJobStep } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import { LocalJobManager } from './local-jobs.js';

describe('local job manager', () => {
  it('runs a bounded pipeline sequentially without the market probe', async () => {
    const steps: LocalJobStep[] = [];
    const manager = new LocalJobManager(async (step, _signal, output) => {
      steps.push(step);
      output(step);
    });
    expect(manager.start('pipeline')?.state).toBe('running');
    expect(manager.start('cluster')).toBeNull();
    await new Promise<void>((done) => setImmediate(done));
    expect(steps).toEqual(['inputs', 'classify', 'cluster', 'prepare', 'draft']);
    expect(manager.snapshot()?.state).toBe('succeeded');
    expect(manager.snapshot()?.completedSteps).toBe(5);
    await manager.close();
  });

  it('stops subsequent steps on failure and allows a retry', async () => {
    const steps: LocalJobStep[] = [];
    const manager = new LocalJobManager(async (step) => {
      steps.push(step);
      if (step === 'classify') throw new Error('Model offline');
    });
    manager.start('pipeline');
    await new Promise<void>((done) => setImmediate(done));
    expect(steps).toEqual(['inputs', 'classify']);
    expect(manager.snapshot()?.state).toBe('failed');
    expect(manager.snapshot()?.completedSteps).toBe(1);
    expect(manager.start('cluster')).not.toBeNull();
    await manager.close();
  });

  it('holds the lock until cancelled work has settled', async () => {
    let release: (() => void) | undefined;
    const manager = new LocalJobManager(
      () =>
        new Promise<void>((done) => {
          release = done;
        }),
    );
    manager.start('pipeline');
    await Promise.resolve();
    expect(manager.cancel()).toBe(true);
    expect(manager.snapshot()?.state).toBe('cancelling');
    expect(manager.start('score')).toBeNull();
    release?.();
    await new Promise<void>((done) => setImmediate(done));
    expect(manager.snapshot()?.state).toBe('cancelled');
    expect(manager.snapshot()?.completedSteps).toBe(0);
    await manager.close();
  });

  it('bounds logs and does not expose a mutable snapshot', async () => {
    const manager = new LocalJobManager(async (_step, _signal, output) => {
      for (let index = 0; index < 120; index++) output('x'.repeat(600));
    });
    manager.start('score');
    await new Promise<void>((done) => setImmediate(done));
    const snapshot = manager.snapshot();
    expect(snapshot?.log).toHaveLength(100);
    expect(snapshot?.log[0]).toHaveLength(500);
    snapshot?.log.pop();
    expect(manager.snapshot()?.log).toHaveLength(100);
    await manager.close();
  });
});
