import { expect, it } from 'vitest';
import { openDatabase } from '../client.js';
import { TrackingQueueRepo } from './tracking-queue.js';

const hour = 3_600_000;
const now = 100 * hour;

it('prefers short intervals but ages severely overdue work and excludes disabled jobs', () => {
  const handle = openDatabase(':memory:');
  try {
    const repo = new TrackingQueueRepo(handle.db);
    repo.enroll('slow', 72, now - 4 * hour);
    repo.enroll('fast', 6, now - hour);
    repo.enroll('disabled', 6, now - 50 * hour);
    repo.disable('disabled');
    expect(repo.next(now)?.channelId).toBe('fast');
    repo.enroll('aged', 72, now - 25 * hour);
    expect(repo.next(now)?.channelId).toBe('aged');
    expect(repo.pressure(now)).toEqual({
      enabled: 3,
      due: 3,
      duePriority: 1,
      overdue24h: 1,
      failed: 0,
    });
    repo.failure('aged', 1, now, 'timeout');
    expect(repo.next(now)?.channelId).toBe('fast');
    expect(repo.pressure(now).failed).toBe(1);
  } finally {
    handle.close();
  }
});

it('does not let a late success overwrite a changed interval or a newer observation', () => {
  const handle = openDatabase(':memory:');
  try {
    const repo = new TrackingQueueRepo(handle.db);
    repo.enroll('channel', 24, now);
    const snapshot = {
      channelId: 'channel',
      name: 'Channel',
      handle: null,
      subsApprox: 100,
      subsText: null,
      subsHidden: false,
      country: null,
      fetchedAt: now,
      recentUploads: [],
    };
    repo.success(snapshot, 24);
    repo.success({ ...snapshot, fetchedAt: now - hour }, 24);
    expect(repo.list()[0]?.lastSuccessAt).toBe(now);
    repo.enroll('channel', 12, now + hour);
    repo.success({ ...snapshot, fetchedAt: now + hour }, 24);
    expect(repo.list()[0]?.nextDueAt).toBe(now + hour);
    expect(repo.list()[0]?.intervalHours).toBe(12);
  } finally {
    handle.close();
  }
});
