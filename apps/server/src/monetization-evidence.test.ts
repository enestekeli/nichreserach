import type { RawVideoCard } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import {
  parseMonetizationObservations,
  summarizeMonetization,
  titleRepetitionEvidence,
} from './monetization-evidence.js';

const now = Date.parse('2026-12-15T00:00:00Z');
const observation = {
  channelId: 'a',
  observedAt: '2026-12-14T00:00:00Z',
  sourceUrl: 'https://example.com/report',
};

function video(id: string, title: string): RawVideoCard {
  return {
    videoId: id,
    title,
    channelId: 'a',
    channelName: 'Example',
    kind: 'video',
    durationSec: 1500,
    publishedAgeDays: 5,
    viewsApprox: 10000,
    thumbnailUrl: null,
    sourceNodeType: 'test',
  };
}

describe('monetization evidence', () => {
  it('never infers monetization from ads or membership buttons', () => {
    const result = parseMonetizationObservations(
      [
        { ...observation, kind: 'ads_seen' },
        { ...observation, kind: 'membership_button' },
      ],
      now,
    );
    const summary = summarizeMonetization(result.observations, now);
    expect(summary.status).toBe('unknown');
    expect(summary.observationCount).toBe(2);
    expect(summary.adRevenueVerified).toBe(false);
  });

  it('retains recent reports without claiming independent verification', () => {
    const result = parseMonetizationObservations(
      [{ ...observation, kind: 'creator_report_suspended' }],
      now,
    );
    const summary = summarizeMonetization(result.observations, now);
    expect(summary.status).toBe('reported_suspended');
    expect(summary.independentlyVerified).toBe(false);
  });

  it('does not treat stale or contradictory reports as current status', () => {
    const stale = parseMonetizationObservations(
      [{ ...observation, observedAt: '2026-10-01', kind: 'official_active' }],
      now,
    );
    expect(summarizeMonetization(stale.observations, now).status).toBe('unknown');
    const conflict = parseMonetizationObservations(
      [
        { ...observation, kind: 'official_active' },
        { ...observation, kind: 'creator_report_suspended' },
      ],
      now,
    );
    expect(summarizeMonetization(conflict.observations, now).conflict).toBe(true);
    expect(summarizeMonetization(conflict.observations, now).status).toBe('unknown');
  });

  it('rejects invalid dates, future observations and non-HTTPS sources', () => {
    const result = parseMonetizationObservations(
      [
        { ...observation, kind: 'official_active', observedAt: 'invalid' },
        { ...observation, kind: 'official_active', observedAt: '2027-01-01' },
        { ...observation, kind: 'official_active', sourceUrl: 'javascript:alert(1)' },
      ],
      now,
    );
    expect(result.invalidRows).toBe(3);
    expect(result.observations).toEqual([]);
  });

  it('deduplicates equivalent source observations without dropping contradictory claims', () => {
    const result = parseMonetizationObservations(
      [
        { ...observation, kind: 'official_active' },
        {
          ...observation,
          kind: 'official_active',
          observedAt: '2026-12-14T03:00:00+03:00',
          sourceUrl: observation.sourceUrl + '#details',
        },
        { ...observation, kind: 'creator_report_suspended' },
        {
          ...observation,
          kind: 'ads_seen',
          sourceUrl: 'https://user:password@example.com/report',
        },
      ],
      now,
    );
    expect(result.duplicateRows).toBe(1);
    expect(result.invalidRows).toBe(1);
    expect(result.observations).toHaveLength(2);
    expect(summarizeMonetization(result.observations, now).status).toBe('unknown');
  });

  it('flags repetitive titles for review, not policy violations', () => {
    const videos = ['a', 'b', 'c', 'd'].map((id) =>
      video(id, 'The strange secret behind the ancient lost city'),
    );
    const result = titleRepetitionEvidence(videos);
    expect(result.reviewRequired).toBe(true);
    expect(result.matchedVideos).toBe(4);
    expect(result.contentVerified).toBe(false);
  });

  it('does not mistake duplicate records or sparse samples for repetition evidence', () => {
    const item = video('a', 'The strange secret behind the ancient lost city');
    const result = titleRepetitionEvidence([item, item, item, item]);
    expect(result.sampled).toBe(1);
    expect(result.reviewRequired).toBe(false);
  });
});
