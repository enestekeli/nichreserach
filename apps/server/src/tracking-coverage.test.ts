import { expect, it } from 'vitest';
import { trackingCoverage } from './tracking-coverage.js';

it('partitions missing windows and separates qualified-channel coverage', () => {
  const now = 100 * 3_600_000;
  const job = {
    intervalHours: 12,
    lastSuccessAt: now,
    nextDueAt: now,
    failures: 0,
    enabled: 1,
  };
  const row = { tier: 'strong' as const, h24: false, d7: false, snapshotAt: now, job };
  const result = trackingCoverage(
    [
      { ...row, h24: true, d7: true },
      { ...row, job: null },
      { ...row, job: { ...job, enabled: 0 } },
      { ...row, job: { ...job, lastSuccessAt: null } },
      { ...row, snapshotAt: null },
      row,
      { ...row, tier: 'review' },
    ],
    now,
  );
  expect(result.qualified.channels).toBe(6);
  expect(result.qualified.h24Share).toBe(1 / 6);
  expect(result.qualified.missingH24).toEqual({
    notEnrolled: 1,
    disabled: 1,
    noTrackingSuccess: 1,
    staleOrMissingSnapshot: 1,
    noValidWindow: 1,
  });
  expect(result.all.channels).toBe(7);
  expect(result.all.schedules.h12).toBe(5);
  expect(result.all.due).toBe(5);
  expect(trackingCoverage([], now).all.h24Share).toBeNull();
});
