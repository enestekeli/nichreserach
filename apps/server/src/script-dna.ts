import { createHash } from 'node:crypto';
import { z } from 'zod';

const evidenceSchema = z.object({
  channelId: z.string().min(1),
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  language: z.string().min(1),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().positive(),
  observation: z.string().min(1).max(800),
  relation: z.enum(['supports', 'contrasts', 'neutral']),
});

export const DnaInputSchema = z.object({
  schema: z.literal('hype-radar.script-dna-analysis.v1'),
  patterns: z
    .array(
      z.object({
        niche: z.string().min(1).max(150),
        category: z.enum(['hook', 're_hook', 'structure', 'pacing', 'payoff', 'cta', 'ending']),
        principle: z.string().min(1).max(1000),
        limitations: z.string().min(1).max(1000),
        evidence: z.array(evidenceSchema).min(1).max(40),
      }),
    )
    .min(1)
    .max(100),
});

const PackSchema = z.object({
  schema: z.literal('hype-radar.script-research.v1'),
  createdAt: z.string(),
  samplePlanCreatedAt: z.string(),
  includesCaptionText: z.boolean(),
  channels: z.array(
    z.object({
      id: z.string(),
      snapshotAt: z.string().nullable(),
      stale: z.boolean(),
      videos: z.array(
        z.object({
          videoId: z.string(),
          durationSec: z.number().positive(),
          roles: z.array(z.string()),
          lifetimeAverageViewsPerDay: z.number().nonnegative(),
          transcripts: z.array(
            z.object({
              language: z.string(),
              state: z.string(),
              observedAt: z.string(),
              cues: z.array(z.tuple([z.number(), z.number(), z.string()])).optional(),
            }),
          ),
        }),
      ),
    }),
  ),
});

const hash = (text: string) => createHash('sha256').update(text).digest('hex');

/** Validate source references, not the external model's semantic conclusions. */
export function buildDnaBatch(input: unknown, packText: string) {
  const analysis = DnaInputSchema.parse(input);
  const pack = PackSchema.parse(JSON.parse(packText));
  if (!pack.includesCaptionText)
    throw new Error('DNA import requires a text-enabled research pack.');
  const channels = new Map(pack.channels.map((channel) => [channel.id, channel]));
  const patterns = analysis.patterns.map((pattern) => {
    const evidence = pattern.evidence.map((item) => {
      const channel = channels.get(item.channelId);
      const video = channel?.videos.find((candidate) => candidate.videoId === item.videoId);
      const transcript = video?.transcripts.find(
        (candidate) => candidate.language === item.language && candidate.state === 'ready',
      );
      if (
        !channel ||
        !video ||
        !transcript ||
        item.endMs <= item.startMs ||
        item.endMs > video.durationSec * 1000 ||
        !transcript.cues?.some(([start, end]) => start < item.endMs && end > item.startMs)
      ) {
        throw new Error(`Invalid evidence: ${item.videoId} ${item.language} ${item.startMs}`);
      }
      return {
        ...item,
        roles: video.roles,
        snapshotAt: channel.snapshotAt,
        staleSnapshot: channel.stale,
        captionObservedAt: transcript.observedAt,
        lifetimeAverageViewsPerDay: video.lifetimeAverageViewsPerDay,
      };
    });
    const groups = new Map<string, { high: Set<string>; low: Set<string> }>();
    for (const item of evidence) {
      const key = JSON.stringify([item.channelId, item.language]);
      const group = groups.get(key) ?? { high: new Set<string>(), low: new Set<string>() };
      if (item.roles.includes('high_1') || item.roles.includes('high_2')) {
        group.high.add(item.videoId);
      }
      if (item.roles.includes('low')) group.low.add(item.videoId);
      groups.set(key, group);
    }
    return {
      ...pattern,
      evidence,
      coverage: {
        distinctVideos: new Set(evidence.map((item) => item.videoId)).size,
        distinctChannels: new Set(evidence.map((item) => item.channelId)).size,
        sameChannelLanguageComparisons: [...groups.values()].filter(
          (group) => group.high.size > 0 && group.low.size > 0,
        ).length,
      },
      status: 'hypothesis' as const,
    };
  });
  const sourceHash = hash(packText);
  return {
    schema: 'hype-radar.script-dna-batch.v1' as const,
    id: hash(JSON.stringify([sourceHash, analysis])),
    importedAt: new Date().toISOString(),
    source: {
      sha256: sourceHash,
      createdAt: pack.createdAt,
      samplePlanCreatedAt: pack.samplePlanCreatedAt,
    },
    patterns,
    caveat:
      'Source timestamps checked against supplied captions; interpretations and ownership are unverified.',
  };
}
