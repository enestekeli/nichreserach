import { describe, expect, it } from 'vitest';
import { parseUnslopReports } from './unslop-evidence.js';

const now = Date.parse('2026-12-15T00:00:00Z');
const channelId = 'UCabcdefghijklmnopqrstuv';

function report(signals: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    observedAt: '2026-12-14T00:00:00Z',
    report: {
      tool: 'unslop-channel',
      type: 'channel-check',
      version: '0.6.4',
      channel: { id: channelId },
      videosAnalyzed: 15,
      transcriptsAnalyzed: 12,
      overall: { level: 'pass' },
      signals,
      ...overrides,
    },
  };
}

describe('Unslop evidence import', () => {
  it('retains externally calibrated findings separately from policy compliance', () => {
    const input = report([
      { id: 'mass-production', level: 'fail', calibration: 'backed' },
      { id: 'script-repetition', level: 'fail', calibration: 'not-yet' },
    ]);
    const result = parseUnslopReports([input], now).reports.get(channelId);
    expect(result?.status).toBe('review_findings');
    expect(result?.flags.map((flag) => flag.level)).toEqual(['fail', 'review']);
    expect(result?.policyComplianceVerified).toBe(false);
  });

  it('does not turn missing transcripts, skipped rules or partial reads into a clean audit', () => {
    const signal = { id: 'title-templating', level: 'pass' };
    for (const input of [
      report([signal], { transcriptsAnalyzed: 0 }),
      report([signal], { partial: true }),
      report([signal, { id: 'script-repetition', level: 'skipped' }]),
    ]) {
      const result = parseUnslopReports([input], now).reports.get(channelId);
      expect(result?.status).toBe('insufficient_evidence');
    }
  });

  it('retains a limited no-flags observation without declaring a safe channel', () => {
    const input = report([{ id: 'script-repetition', level: 'pass' }]);
    const result = parseUnslopReports([input], now).reports.get(channelId);
    expect(result?.status).toBe('no_flags_on_measured_rules');
    expect(result?.independentlyVerified).toBe(false);
  });

  it('rejects future dates, wrong tools, invalid IDs and unknown levels', () => {
    const signals = [{ id: 'script-repetition', level: 'pass' }];
    const inputs = [
      { ...report(signals), observedAt: '2027-01-01' },
      report(signals, { tool: 'other' }),
      report(signals, { channel: { id: '@not-a-channel-id' } }),
      report([{ id: 'script-repetition', level: 'safe' }]),
    ];
    const result = parseUnslopReports(inputs, now);
    expect(result.invalidRows).toBe(4);
    expect(result.reports.size).toBe(0);
  });

  it('prefers the latest report and marks old evidence stale', () => {
    const input = report([{ id: 'script-repetition', level: 'pass' }]);
    const old = { ...input, observedAt: '2026-11-01T00:00:00Z' };
    expect(parseUnslopReports([old], now).reports.get(channelId)?.status).toBe('stale');
    const result = parseUnslopReports([input, old], now).reports.get(channelId);
    expect(result?.observedAt).toBe('2026-12-14T00:00:00.000Z');
  });
});
