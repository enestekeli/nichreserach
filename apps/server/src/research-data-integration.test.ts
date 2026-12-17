import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { authorizedCaptionRecords, withAuthorizedCaptions } from './authorized-captions.js';
import { buildMonetizationDashboard, readMonetizationReport } from './monetization-dashboard.js';

const now = Date.parse('2026-12-15T12:00:00Z');
const row = {
  videoId: 'abcdefghijk',
  language: 'en',
  authorized: true,
  observedAt: '2026-12-15T00:00:00Z',
  sourceUrl: 'https://example.com/owner-caption',
  segments: [{ startMs: 0, endMs: 1000, text: 'Original caption' }],
};

describe('research data integration', () => {
  it('rejects unauthorized or duplicate caption tracks', () => {
    expect(() => authorizedCaptionRecords([{ ...row, authorized: false }], now)).toThrow();
    expect(() => authorizedCaptionRecords([row, row], now)).toThrow();
  });

  it('reads explicitly imported caption tracks without writing the database', () => {
    const records = withAuthorizedCaptions(authorizedCaptionRecords([row], now), () => []);
    expect(records(row.videoId)[0]?.state).toBe('ready');
    expect(records('abcdefghij2')).toEqual([]);
  });

  it('shows seed cases and missing reports rather than fabricated metrics', () => {
    const directory = mkdtempSync(join(tmpdir(), 'hype-research-'));
    try {
      const status = buildMonetizationDashboard(directory, now);
      expect(status.counts.cases).toBeGreaterThan(0);
      expect(status.counts.authorizedVideos).toBe(0);
      expect(status.reports.every((report) => report.state === 'missing')).toBe(true);
      expect(readMonetizationReport(directory, '../authorized-captions', now).data).toBeNull();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
