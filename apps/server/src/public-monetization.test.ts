import { describe, expect, it } from 'vitest';
import {
  inspectChannelPage,
  inspectWatchPage,
  parsePublicSignals,
  readPageJson,
  summarizePublicSignals,
} from './public-monetization.js';

const channelId = 'UCabcdefghijklmnopqrstuv';
const otherId = 'UC1234567890123456789012';
const videoId = 'abcdefghijk';
const now = Date.parse('2026-12-15T12:00:00Z');

function script(name: string, value: unknown): string {
  return `<script>var ${name} = ${JSON.stringify(value)};</script>`;
}

function channelPage(id: string, header: unknown): string {
  return script('ytInitialData', {
    metadata: { channelMetadataRenderer: { externalId: id } },
    header,
  });
}

function watchPage(id: string, owner: string, ads: unknown[], status = 'OK'): string {
  return script('ytInitialPlayerResponse', {
    videoDetails: { channelId: owner, videoId: id },
    playabilityStatus: { status },
    adPlacements: ads,
  });
}

describe('public monetization signals', () => {
  it('parses JSON without executing code or breaking on braces in strings', () => {
    const value = { title: 'a } { "quoted" title' };
    expect(readPageJson(script('ytInitialData', value), 'ytInitialData')).toEqual(value);
    expect(
      readPageJson('<script>var ytInitialData = runCode();</script>', 'ytInitialData'),
    ).toBeNull();
  });

  it('accepts only matching channel identity and structural membership evidence', () => {
    expect(
      inspectChannelPage(channelPage(channelId, { sponsorButtonRenderer: {} }), channelId),
    ).toEqual({ membershipRendererObserved: true });
    expect(
      inspectChannelPage(
        channelPage(channelId, { description: 'sponsorButtonRenderer Super Thanks Join' }),
        channelId,
      ),
    ).toEqual({ membershipRendererObserved: false });
    expect(
      inspectChannelPage(channelPage(otherId, { sponsorButtonRenderer: {} }), channelId),
    ).toBeNull();
  });

  it('rejects wrong channel, wrong video, and unplayable pages', () => {
    expect(inspectWatchPage(watchPage(videoId, otherId, [{}]), channelId, videoId)).toBeNull();
    expect(
      inspectWatchPage(watchPage('12345678901', channelId, [{}]), channelId, videoId),
    ).toBeNull();
    expect(
      inspectWatchPage(watchPage(videoId, channelId, [{}], 'LOGIN_REQUIRED'), channelId, videoId),
    ).toBeNull();
  });

  it('retains ad metadata without inferring creator revenue', () => {
    const video = inspectWatchPage(watchPage(videoId, channelId, [{}]), channelId, videoId);
    const result = parsePublicSignals(
      [
        {
          channelId,
          observedAt: '2026-12-15T10:00:00Z',
          membershipRendererObserved: true,
          requestedVideoIds: [videoId],
          videos: [video],
        },
      ],
      now,
    );
    const summary = summarizePublicSignals(result.reports.get(channelId) ?? null, now);
    expect(result.invalidRows).toBe(0);
    expect(summary.videosWithAdMetadata).toBe(1);
    expect(summary.status).toBe('unknown');
    expect(summary.adRevenueVerified).toBe(false);
  });

  it('preserves missing and stale evidence and rejects unexpected video IDs', () => {
    const record = {
      channelId,
      observedAt: '2026-12-01T10:00:00Z',
      membershipRendererObserved: false,
      requestedVideoIds: [videoId],
      videos: [],
    };
    const result = parsePublicSignals(
      [
        record,
        {
          ...record,
          videos: [
            {
              videoId: '12345678901',
              adMetadataObserved: true,
              thanksRendererObserved: true,
            },
          ],
        },
      ],
      now,
    );
    expect(result.invalidRows).toBe(1);
    const summary = summarizePublicSignals(result.reports.get(channelId) ?? null, now);
    expect(summary.stale).toBe(true);
    expect(summary.inspectedVideos).toBe(0);
    expect(summary.status).toBe('unknown');
    expect(summarizePublicSignals(null, now).videosWithAdMetadata).toBeNull();
  });
});
