import { describe, expect, it } from 'vitest';
import { type CaseEvent, parseCaseEvents, summarizeCases } from './monetization-cases.js';

const now = Date.parse('2026-12-15T00:00:00Z');

function event(overrides: Partial<CaseEvent> = {}): CaseEvent {
  return {
    caseId: 'example-1',
    channelName: 'Example Channel',
    channelId: null,
    niche: 'history',
    event: 'suspended',
    eventDate: '2026-12-01',
    sourceType: 'creator_report',
    sourceUrl: 'https://example.com/report',
    reason: 'repetitive',
    ...overrides,
  };
}

describe('historical monetization cases', () => {
  it('counts multiple events as one case and preserves the restoration history', () => {
    const rows = [
      event(),
      event({ event: 'appeal_rejected', eventDate: '2026-12-02' }),
      event({ event: 'restored', eventDate: '2026-12-04' }),
    ];
    const result = summarizeCases(parseCaseEvents(rows, now).events);
    expect(result.caseCount).toBe(1);
    expect(result.eventCount).toBe(3);
    expect(result.cases[0]?.outcome).toBe('reported_restored');
    expect(result.byNiche[0]?.reportedRestored).toBe(1);
    expect(result.resolvedChannelIds).toBe(0);
  });

  it('rejects impossible dates, future events, invalid IDs and unsafe URLs', () => {
    const rows = [
      event({ eventDate: '2026-02-30' }),
      event({ eventDate: '2027-01-01' }),
      event({ channelId: '@example' }),
      event({ sourceUrl: 'http://example.com' }),
    ];
    const result = parseCaseEvents(rows, now);
    expect(result.events).toEqual([]);
    expect(result.invalidRows).toBe(4);
  });

  it('deduplicates the same source event but preserves separate source reports', () => {
    const first = event();
    const second = event({ sourceUrl: 'https://example.org/other-report' });
    const result = parseCaseEvents([first, first, second], now);
    expect(result.duplicateRows).toBe(1);
    expect(result.events).toHaveLength(2);
    expect(summarizeCases(result.events).caseCount).toBe(1);
  });

  it('allows null identity enrichment but rejects conflicting duplicate identities', () => {
    const first = event();
    const linked = event({ channelId: 'UCabcdefghijklmnopqrstuv' });
    const enriched = parseCaseEvents([first, linked], now);
    expect(enriched.events).toEqual([linked]);
    expect(enriched.invalidRows).toBe(0);
    const conflicting = parseCaseEvents(
      [linked, event({ channelId: 'UC1234567890123456789012' })],
      now,
    );
    expect(conflicting.events).toEqual([]);
    expect(conflicting.invalidRows).toBe(1);
  });

  it('does not resolve contradictory same-day decisions or conflicting channel IDs', () => {
    const result = summarizeCases([
      event(),
      event({ event: 'restored' }),
      event({ caseId: 'example-2', channelId: 'UCabcdefghijklmnopqrstuv' }),
      event({ caseId: 'example-2', channelId: 'UC1234567890123456789012' }),
    ]);
    expect(result.cases.every((item) => item.conflict && item.outcome === 'unknown')).toBe(true);
    expect(result.resolvedChannelIds).toBe(0);
  });

  it('does not infer suspension or restoration from appeal submission alone', () => {
    const result = summarizeCases([event({ event: 'appeal_submitted' })]);
    expect(result.cases[0]?.outcome).toBe('unknown');
    expect(result.byNiche[0]?.unknown).toBe(1);
  });
});
