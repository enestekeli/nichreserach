import { describe, expect, it, vi } from 'vitest';
import { LocalJobManager } from './local-jobs.js';
import { LocalSchedule } from './local-schedule.js';

const settle = () => new Promise<void>((done) => setImmediate(done));

describe('local-only scheduling', () => {
  it('is off by default and starts only the local pipeline after opt-in', async () => {
    const run = vi.fn(async () => {});
    const jobs = new LocalJobManager(run);
    const schedule = new LocalSchedule(jobs);
    schedule.tick();
    expect(jobs.snapshot()).toBeNull();
    schedule.setEnabled(true);
    schedule.tick();
    expect(jobs.snapshot()?.kind).toBe('pipeline');
    await settle();
    expect(run.mock.calls).toHaveLength(5);
    schedule.close();
    await jobs.close();
  });

  it('defers while manual work is active and waits 30 minutes after scheduled work', async () => {
    let now = Date.now();
    const jobs = new LocalJobManager(async () => {});
    const schedule = new LocalSchedule(jobs, () => now);
    jobs.start('classify');
    schedule.setEnabled(true);
    schedule.tick();
    expect(jobs.snapshot()?.kind).toBe('classify');
    await settle();
    schedule.tick();
    const id = jobs.snapshot()?.id;
    await settle();
    schedule.tick();
    expect(jobs.snapshot()?.id).toBe(id);
    const next = Date.parse(schedule.snapshot().nextRunAt ?? '');
    now = next - 1;
    schedule.tick();
    expect(jobs.snapshot()?.id).toBe(id);
    now = next;
    schedule.tick();
    expect(jobs.snapshot()?.id).not.toBe(id);
    schedule.close();
    await jobs.close();
  });

  it('disabling prevents future runs without cancelling the current job', async () => {
    const jobs = new LocalJobManager(async () => {});
    const schedule = new LocalSchedule(jobs);
    schedule.setEnabled(true);
    schedule.tick();
    const id = jobs.snapshot()?.id;
    schedule.setEnabled(false);
    expect(jobs.snapshot()?.state).toBe('running');
    await settle();
    schedule.tick();
    expect(jobs.snapshot()?.id).toBe(id);
    expect(schedule.snapshot().nextRunAt).toBeNull();
    await jobs.close();
  });
});
