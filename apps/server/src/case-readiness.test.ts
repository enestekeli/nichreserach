import { expect, it } from 'vitest';
import { buildCaseReadiness } from './case-readiness.js';
import { type CaseEvent, summarizeCases } from './monetization-cases.js';

const event: CaseEvent = {
  caseId: 'case-a',
  channelName: 'Example',
  channelId: 'UCabcdefghijklmnopqrstuv',
  niche: 'history',
  event: 'suspended',
  eventDate: '2026-11-20',
  sourceType: 'secondary_report',
  sourceUrl: 'https://example.com/report',
  reason: 'unknown',
};

it('keeps reported cases without authorized videos or controls incomplete', () => {
  const report = buildCaseReadiness(summarizeCases([event]).cases, [], []);
  expect(report.counts.comparableCases).toBe(0);
  expect(report.cases[0]?.blockers).toEqual([
    'secondary_only',
    'no_authorized_before',
    'no_matched_control',
  ]);
  expect(report.cases[0]?.independentlyVerified).toBe(false);
});

it('distinguishes missing identity and ambiguous timeline from reported outcome', () => {
  const events: CaseEvent[] = [
    { ...event, channelId: null, event: 'appeal_rejected' },
    { ...event, channelId: null, event: 'restored', eventDate: '2026-11-22' },
  ];
  const report = buildCaseReadiness(summarizeCases(events).cases, [], []);
  expect(report.counts.unresolvedCases).toBe(1);
  expect(report.cases[0]?.blockers).toContain('ambiguous_timeline');
  expect(report.cases[0]?.blockers).toContain('no_authorized_after');
  expect(report.cases[0]?.sourceCount).toBe(1);
});
