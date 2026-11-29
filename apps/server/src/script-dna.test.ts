import { expect, it } from 'vitest';
import { buildDnaBatch } from './script-dna.js';

const pack = JSON.stringify({
  schema: 'hype-radar.script-research.v1',
  createdAt: '2026-11-29',
  samplePlanCreatedAt: '2026-11-29',
  includesCaptionText: true,
  channels: [
    {
      id: 'channel',
      snapshotAt: '2026-11-29',
      stale: false,
      videos: [
        {
          videoId: '00000000001',
          durationSec: 100,
          roles: ['high_1'],
          lifetimeAverageViewsPerDay: 100,
          transcripts: [
            { language: 'en', state: 'ready', observedAt: '2026-11-29', cues: [[0, 2000, 'Test']] },
          ],
        },
      ],
    },
  ],
});

const input = (startMs: number) => ({
  schema: 'hype-radar.script-dna-analysis.v1',
  patterns: [
    {
      niche: 'history',
      category: 'hook',
      principle: 'Open with a question.',
      limitations: 'Single sample.',
      evidence: [
        {
          channelId: 'channel',
          videoId: '00000000001',
          language: 'en',
          startMs,
          endMs: startMs + 1000,
          observation: 'Question-like opening.',
          relation: 'supports',
        },
      ],
    },
  ],
});

it('stores a stable evidence-linked hypothesis without copying captions', () => {
  const result = buildDnaBatch(input(0), pack);
  expect(result.id).toBe(buildDnaBatch(input(0), pack).id);
  expect(result.patterns[0]?.coverage.distinctVideos).toBe(1);
  expect(result.patterns[0]?.status).toBe('hypothesis');
  expect(JSON.stringify(result)).not.toContain('"cues"');
});

it('rejects an unsupported evidence timestamp', () => {
  expect(() => buildDnaBatch(input(5000), pack)).toThrow('Invalid evidence');
});
