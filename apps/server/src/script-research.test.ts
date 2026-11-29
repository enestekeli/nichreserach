import { expect, it } from 'vitest';
import { buildScriptResearch, captionMetrics } from './script-research.js';

it('assigns tokens by cue start and keeps actual hook windows', () => {
  const metrics = captionMetrics(
    [
      { startMs: 0, endMs: 2000, text: 'one two' },
      { startMs: 20_000, endMs: 22_000, text: 'three' },
      { startMs: 60_000, endMs: 62_000, text: 'four five' },
    ],
    120,
  );
  expect(metrics.minuteBins).toEqual([3, 2]);
  expect(metrics.hookWindows.map((hook) => hook.whitespaceTokens)).toEqual([2, 3, 3]);
});

it('reports empty coverage without creating fictitious transcript results', () => {
  const result = buildScriptResearch(
    { schema: 'hype-radar.script-sampling.v1', createdAt: '2026-11-29', channels: [] },
    () => [],
    { includeText: false },
  );
  expect(result.scope.selectedVideos).toBe(0);
  expect(result.scope.comparableChannels).toBe(0);
  expect(result.includesCaptionText).toBe(false);
});
