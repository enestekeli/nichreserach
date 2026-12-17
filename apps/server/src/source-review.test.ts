import { expect, it } from 'vitest';
import type { CaseEvent } from './monetization-cases.js';
import { buildSourceReview } from './source-review.js';

const now = Date.parse('2026-12-17T12:00:00Z');
const event: CaseEvent = {
  caseId: 'case-a',
  channelName: 'Example',
  channelId: null,
  niche: 'history',
  event: 'suspended',
  eventDate: '2026-12-01',
  sourceType: 'creator_report',
  sourceUrl: 'https://example.com/report?utm_source=seed',
  reason: 'unknown',
};
const review = {
  caseId: event.caseId,
  event: event.event,
  eventDate: event.eventDate,
  sourceUrl: 'https://example.com/report',
  reviewedAt: '2026-12-16T12:00:00Z',
  state: 'supported',
  note: 'Source describes the reported suspension.',
};

it('leaves unreviewed events pending and deduplicates tracked source URLs', () => {
  expect(buildSourceReview([event], [], now).counts.pending).toBe(1);
  const report = buildSourceReview([event], [review, review], now);
  expect(report.counts.supported).toBe(1);
  expect(report.duplicateRows).toBe(1);
  expect(report.rows[0]?.independentlyVerified).toBe(false);
});

it('preserves contradictory assessments and rejects orphan and future records', () => {
  const report = buildSourceReview(
    [event],
    [
      review,
      { ...review, state: 'contradicted' },
      { ...review, caseId: 'unknown' },
      { ...review, reviewedAt: '2027-01-01T00:00:00Z' },
    ],
    now,
  );
  expect(report.counts.conflicting).toBe(1);
  expect(report.invalidRows).toBe(2);
});
