import type { ResearchFit } from './research-fit.js';

const HOUR = 3_600_000;

export interface TrackingJobState {
  intervalHours: number;
  lastSuccessAt: number | null;
  nextDueAt: number;
  failures: number;
  enabled: number | boolean;
}

interface ChannelEvidence {
  tier: ResearchFit;
  h24: boolean;
  d7: boolean;
  snapshotAt: number | null;
  job: TrackingJobState | null;
}

function summarize(rows: readonly ChannelEvidence[], now: number) {
  const missingH24 = {
    notEnrolled: 0,
    disabled: 0,
    noTrackingSuccess: 0,
    staleOrMissingSnapshot: 0,
    noValidWindow: 0,
  };
  const schedules = { h6: 0, h12: 0, h24: 0, slower: 0 };
  let due = 0;
  let measuredH24 = 0;
  let measuredD7 = 0;
  for (const row of rows) {
    const job = row.job;
    if (job?.enabled) {
      if (job.intervalHours <= 6) schedules.h6++;
      else if (job.intervalHours <= 12) schedules.h12++;
      else if (job.intervalHours <= 24) schedules.h24++;
      else schedules.slower++;
      if (job.nextDueAt <= now) due++;
    }
    if (row.d7) measuredD7++;
    if (row.h24) {
      measuredH24++;
      continue;
    }
    // Mutually exclusive observed states, not inferred root causes.
    if (!job) missingH24.notEnrolled++;
    else if (!job.enabled) missingH24.disabled++;
    else if (job.lastSuccessAt === null) missingH24.noTrackingSuccess++;
    else if (row.snapshotAt === null || now - row.snapshotAt > 6 * HOUR) {
      missingH24.staleOrMissingSnapshot++;
    } else missingH24.noValidWindow++;
  }
  return {
    channels: rows.length,
    measuredH24,
    measuredD7,
    h24Share: rows.length ? measuredH24 / rows.length : null,
    due,
    schedules,
    missingH24,
  };
}

export function trackingCoverage(rows: readonly ChannelEvidence[], now: number) {
  return {
    all: summarize(rows, now),
    qualified: summarize(
      rows.filter((row) => row.tier === 'strong' || row.tier === 'promising'),
      now,
    ),
    caveat: 'Observed schedule and snapshot states; not causal diagnosis of missing video growth.',
  };
}
