import { describe, expect, it } from 'vitest';
import { parseCaseLeads, parseGdeltArticles, pendingCaseLeads } from './monetization-leads.js';

const now = Date.parse('2026-12-15T12:00:00Z');
const lead = {
  url: 'https://example.com/report',
  title: 'Creator reports a monetization suspension',
  discoveredAt: '2026-12-15T10:00:00Z',
  indexedAt: null,
  source: 'curated',
  language: 'English',
};

describe('monetization source discovery', () => {
  it('deduplicates tracking variants while retaining meaningful query parameters', () => {
    const result = parseCaseLeads(
      [
        lead,
        { ...lead, url: 'https://example.com/report?utm_source=test#section' },
        { ...lead, url: 'https://example.com/report?id=2' },
      ],
      now,
    );
    expect(result.leads).toHaveLength(2);
    expect(result.duplicateRows).toBe(1);
  });

  it('rejects future timestamps, unsafe URLs and empty titles', () => {
    const result = parseCaseLeads(
      [
        { ...lead, discoveredAt: '2027-01-01T00:00:00Z' },
        { ...lead, url: 'http://example.com/report' },
        { ...lead, title: ' ' },
      ],
      now,
    );
    expect(result.invalidRows).toBe(3);
    expect(result.leads).toEqual([]);
  });

  it('retains the news index date without claiming it is the enforcement date', () => {
    const result = parseGdeltArticles(
      {
        articles: [
          { url: lead.url, title: lead.title, seendate: '20261214T120000Z' },
          { url: 'https://example.org/report', title: 'Another report', seendate: 'bad' },
          { title: 'Missing URL' },
        ],
      },
      now,
    );
    expect(result.invalidRows).toBe(1);
    expect(result.leads[0]?.indexedAt).toBe('2026-12-14T12:00:00Z');
    expect(result.leads[1]?.indexedAt).toBeNull();
    expect(result.leads[0]).not.toHaveProperty('eventDate');
  });

  it('does not interpret unexpected provider responses as empty search results', () => {
    expect(() => parseGdeltArticles({ error: 'rate limited' }, now)).toThrow();
  });

  it('excludes only explicitly reviewed URLs and bounds the queue', () => {
    const result = parseCaseLeads(
      [lead, { ...lead, url: 'https://example.org/report' }],
      now,
    );
    const pending = pendingCaseLeads(
      result.leads,
      new Set(['https://example.com/report?utm_source=test']),
      1,
    );
    expect(pending.pendingCount).toBe(1);
    expect(pending.items[0]?.url).toBe('https://example.org/report');
    expect(() => pendingCaseLeads(result.leads, new Set(), 0)).toThrow();
  });
});
