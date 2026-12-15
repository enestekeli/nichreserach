import { describe, expect, it } from 'vitest';
import { type AuditCandidate, buildAuditQueue } from './monetization-queue.js';

const now = Date.parse('2026-12-15T00:00:00Z');
const day = 86_400_000;

function candidate(n: number, overrides: Partial<AuditCandidate> = {}): AuditCandidate {
  return {
    id: `UC${String(n).padStart(22, '0')}`,
    name: `Channel ${n}`,
    ownChannel: false,
    recent10MedianViews: 10000,
    researchFit: { tier: 'strong' },
    monetization: {
      externalAudit: null,
      titleRepetition: { reviewRequired: false },
    },
    ...overrides,
  };
}

function audited(n: number, age: number, incomplete: boolean, stale = false) {
  return candidate(n, {
    monetization: {
      externalAudit: {
        observedAt: new Date(now - age * day).toISOString(),
        incomplete,
        stale,
      },
      titleRepetition: { reviewRequired: false },
    },
  });
}

describe('monetization audit queue', () => {
  it('prioritizes strong candidates and missing audits with a bounded batch', () => {
    const strong = candidate(1);
    const promising = candidate(2, {
      researchFit: { tier: 'promising' },
      recent10MedianViews: 1000000,
    });
    const stale = audited(3, 15, false, true);
    const result = buildAuditQueue([promising, stale, strong], new Map(), now, 2);
    expect(result.eligible).toBe(3);
    expect(result.jobs.map((job) => job.channelId)).toEqual([strong.id, stale.id]);
  });

  it('excludes own channels, weak candidates, invalid IDs and duplicates', () => {
    const valid = candidate(1);
    const result = buildAuditQueue(
      [
        valid,
        valid,
        candidate(2, { ownChannel: true }),
        candidate(3, { researchFit: { tier: 'review' } }),
        candidate(4, { id: '@not-a-channel-id' }),
      ],
      new Map(),
      now,
    );
    expect(result.jobs.map((job) => job.channelId)).toEqual([valid.id]);
  });

  it('retries incomplete reports only after the cooldown and skips fresh complete audits', () => {
    const complete = audited(1, 2, false);
    const recentIncomplete = audited(2, 0.5, true);
    const due = audited(3, 2, true);
    const result = buildAuditQueue([complete, recentIncomplete, due], new Map(), now);
    expect(result.jobs.map((job) => job.channelId)).toEqual([due.id]);
    expect(result.jobs[0]?.reason).toBe('incomplete');
  });

  it('respects attempt cooldown even when a previous run produced no report', () => {
    const recent = candidate(1);
    const due = candidate(2);
    const attempts = new Map([
      [recent.id, now - day / 2],
      [due.id, now - day],
    ]);
    expect(buildAuditQueue([recent, due], attempts, now).jobs.map((job) => job.channelId)).toEqual([
      due.id,
    ]);
  });

  it('rejects invalid queue limits', () => {
    expect(() => buildAuditQueue([], new Map(), now, 0)).toThrow();
    expect(() => buildAuditQueue([], new Map(), now, 101)).toThrow();
  });
});
