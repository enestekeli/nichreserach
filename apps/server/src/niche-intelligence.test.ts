import type { RawVideoCard } from '@hype/shared';
import { expect, it } from 'vitest';
import { buildNicheIntelligence, scoreOpportunity } from './niche-intelligence.js';

function channel(id: string, title: string, tier: 'strong' | 'off_format' = 'strong') {
  const uploads: RawVideoCard[] = Array.from({ length: 4 }, (_, i) => ({
    videoId: id + i,
    title,
    channelId: id,
    channelName: id,
    kind: 'video',
    durationSec: 1500,
    viewsApprox: 20_000,
    publishedAgeDays: 5,
    thumbnailUrl: null,
    sourceNodeType: 'test',
  }));
  return { id, name: id, tier, medianViews: 20_000, uploads, measuredH24: true, measuredD7: false };
}

it('groups repeated topic evidence across languages without counting off-format channels', () => {
  const result = buildNicheIntelligence([
    channel('a', 'How the ancient Roman soldiers built wooden bridges'),
    channel('b', 'How the ancient Roman soldiers built wooden bridges'),
    channel('c', 'La vida de los soldados del imperio romano en España'),
    channel('d', 'How the ancient Roman soldiers built wooden bridges', 'off_format'),
  ]);
  expect(result.qualifiedChannels).toBe(3);
  const topic = result.topicGroups.find((item) => item.topic === 'ancient_history');
  expect(topic?.channels).toBe(3);
  expect(topic?.languages.find((row) => row.language === 'en')?.channels).toBe(2);
  expect(topic?.exploreLanguages).not.toContain('en');
  expect(result.similarChannels[0]?.channelIds).toEqual(['a', 'b']);
});

it('keeps unknown topics visible and does not infer similarities from one title', () => {
  const item = channel('a', 'How the ancient Roman soldiers built wooden bridges');
  const result = buildNicheIntelligence([{ ...item, uploads: item.uploads.slice(0, 1) }]);
  expect(result.classifiedChannels).toBe(0);
  expect(result.unclassifiedChannels).toEqual(['a']);
  expect(result.similarChannels).toEqual([]);
});

it('ranks measured opportunity evidence without claiming competition or monetization', () => {
  const a = channel('a', 'How the ancient Roman soldiers built wooden bridges');
  const b = channel('b', 'How the ancient Roman soldiers crossed the river');
  const measured = {
    ...a,
    measuredD7: true,
    medianD7ViewsPerDay: 4000,
    ageDays: 30,
    topViewShare: 0.25,
  };
  const report = buildNicheIntelligence([measured, b]);
  const candidate = report.opportunityCandidates.find((row) => row.topic === 'ancient_history');
  expect(candidate?.measurementCoverage).toBe(0.5);
  expect(candidate?.medianD7ViewsPerDay).toBe(4000);
  expect(candidate?.components.measuredGrowth).toBe(8);
  expect(candidate?.competition).toBe('unmeasured');
  expect(candidate?.monetizationVerified).toBe(false);
  expect(scoreOpportunity([measured, b]).evidenceScore).toBeGreaterThan(
    scoreOpportunity([a, b]).evidenceScore,
  );
  expect(scoreOpportunity([a, b]).medianD7ViewsPerDay).toBeNull();
});

it('keeps cross-language topic leads separate from copying evidence', () => {
  const a = channel('a', 'How the ancient Roman soldiers built wooden bridges');
  const b = channel('b', 'La vida de los soldados del imperio romano en España');
  const report = buildNicheIntelligence([a, b]);
  expect(
    report.crossLanguageResearchLeads.find((row) => row.topic === 'ancient_history'),
  ).toMatchObject({ evidence: 'shared_topic_metadata', copyingVerified: false });
  expect(report.opportunityCandidates).toEqual([]);
  expect(buildNicheIntelligence([a, a, b]).ambiguousChannelIds).toEqual(['a']);
});
