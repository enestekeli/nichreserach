import { z } from 'zod';
import { compareVideoFrames } from './video-frame-research.js';
import { compareVisualFingerprints } from './visual-fingerprint.js';

const identity = z.object({
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  channelId: z.string().regex(/^UC[A-Za-z0-9_-]{22}$/),
  language: z.string().min(1).max(32).nullable(),
});
const captured = identity.extend({ capturedAt: z.iso.datetime() });
const hash = z.object({
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  differenceHash: z.string().regex(/^[a-f0-9]{16}$/),
});
export const thumbnails = z.object({
  schema: z.literal('hype-radar.visual-fingerprints.v1'),
  createdAt: z.iso.datetime(),
  fingerprints: z
    .array(
      captured.merge(hash).extend({ width: z.number().positive(), height: z.number().positive() }),
    )
    .max(200),
});
export const frames = z.object({
  schema: z.literal('hype-radar.video-frame-research.v1'),
  createdAt: z.iso.datetime(),
  videos: z
    .array(
      captured.extend({
        durationSec: z.number().min(480).max(3600),
        frames: z
          .array(hash.extend({ slot: z.number().int().min(0).max(15), requestedSec: z.number() }))
          .max(16),
      }),
    )
    .max(12),
});
const cosine = z.number().min(-1).max(1).nullable();
const semantic = z.object({
  schema: z.literal('hype-radar.case-semantic.v1'),
  createdAt: z.iso.datetime(),
  model: z.literal('bge-m3'),
  pairs: z
    .array(
      z.object({
        left: identity,
        right: identity,
        hook30Cosine: cosine,
        hook60Cosine: cosine,
        bodyMeanCosine: cosine,
        bodyWindowsCompared: z.number().int().min(0).max(8),
      }),
    )
    .max(1225),
});

type Identity = z.infer<typeof identity>;
type ThumbnailPair = ReturnType<typeof compareVisualFingerprints>['pairs'][number];
type FramePair = ReturnType<typeof compareVideoFrames>['betweenVideos'][number];
type SemanticPair = z.infer<typeof semantic>['pairs'][number];

function key(a: string, b: string) {
  return JSON.stringify([a, b].sort());
}

function languageBase(tag: string | null) {
  return tag?.toLowerCase().split('-')[0] || null;
}

export function buildMediaReview(
  input: { thumbnails: unknown; frames: unknown; semantic: unknown },
  now: number,
) {
  const thumb = input.thumbnails === null ? null : thumbnails.parse(input.thumbnails);
  const frame = input.frames === null ? null : frames.parse(input.frames);
  const script = input.semantic === null ? null : semantic.parse(input.semantic);
  for (const report of [thumb, frame, script]) {
    if (report && Date.parse(report.createdAt) > now) throw new Error('Future report timestamp');
  }
  const owners = new Map<string, Set<string>>();
  function register(row: Identity) {
    const ids = owners.get(row.videoId) ?? new Set<string>();
    ids.add(row.channelId);
    owners.set(row.videoId, ids);
  }
  const imageRows = thumb?.fingerprints ?? [];
  const frameRows = frame?.videos ?? [];
  for (const rows of [imageRows, frameRows]) {
    if (new Set(rows.map((row) => row.videoId)).size !== rows.length) {
      throw new Error('Duplicate visual video identity');
    }
    for (const row of rows) {
      if (Date.parse(row.capturedAt) > now) throw new Error('Future capture timestamp');
      register(row);
    }
  }
  for (const pair of script?.pairs ?? []) {
    register(pair.left);
    register(pair.right);
  }
  const conflicts = [...owners].filter(([, ids]) => ids.size > 1).map(([id]) => id);
  const blocked = new Set(conflicts);
  const images = imageRows.filter((row) => !blocked.has(row.videoId));
  const videos = frameRows.filter((row) => !blocked.has(row.videoId));
  const imageResult = compareVisualFingerprints(images);
  const frameResult = compareVideoFrames(videos);
  const visual = new Map<string, ThumbnailPair>();
  const footage = new Map<string, FramePair>();
  for (const pair of imageResult.pairs) {
    visual.set(key(pair.left.videoId, pair.right.videoId), pair);
  }
  for (const pair of frameResult.betweenVideos) {
    footage.set(key(pair.leftVideoId, pair.rightVideoId), pair);
  }
  const scripts = new Map<string, SemanticPair[]>();
  const trackPairs = new Set<string>();
  for (const pair of script?.pairs ?? []) {
    const { left, right } = pair;
    if (left.videoId === right.videoId || blocked.has(left.videoId) || blocked.has(right.videoId)) {
      continue;
    }
    if (pair.bodyMeanCosine !== null && pair.bodyWindowsCompared < 3) {
      throw new Error('Body similarity has insufficient window coverage');
    }
    const trackKey = key(
      JSON.stringify([left.videoId, left.language]),
      JSON.stringify([right.videoId, right.language]),
    );
    if (trackPairs.has(trackKey)) throw new Error('Duplicate semantic track pair');
    trackPairs.add(trackKey);
    const id = key(left.videoId, right.videoId);
    const list = scripts.get(id) ?? [];
    list.push(pair);
    scripts.set(id, list);
  }
  const candidates = new Set(visual.keys());
  for (const [id, pair] of footage) {
    if (pair.reviewCandidate) candidates.add(id);
  }
  const pairs = [...candidates].map((id) => {
    const [left, right] = JSON.parse(id) as [string, string];
    const thumbnail = visual.get(id) ?? null;
    const video = footage.get(id) ?? null;
    const scriptTracks = scripts.get(id) ?? [];
    const tags = scriptTracks.some((pair) => {
      const a = languageBase(pair.left.language);
      const b = languageBase(pair.right.language);
      return a !== null && b !== null && a !== b;
    });
    const crossChannel = [...(owners.get(left) ?? [])][0] !== [...(owners.get(right) ?? [])][0];
    return {
      leftVideoId: left,
      rightVideoId: right,
      crossChannel,
      crossLanguageCaptionTracks: tags,
      thumbnail,
      video,
      scriptTracks,
      reviewType:
        thumbnail && video?.reviewCandidate
          ? 'thumbnail_and_sampled_frames'
          : video?.reviewCandidate
            ? 'sampled_frames'
            : 'thumbnail_only',
    };
  });
  const channels = new Map<string, { sampled: number; matched: Set<string> }>();
  for (const image of images) {
    const group = channels.get(image.channelId) ?? { sampled: 0, matched: new Set<string>() };
    group.sampled += 1;
    channels.set(image.channelId, group);
  }
  for (const pair of imageResult.pairs) {
    if (!pair.sameChannel) continue;
    channels.get(pair.left.channelId)?.matched.add(pair.left.videoId);
    channels.get(pair.right.channelId)?.matched.add(pair.right.videoId);
  }
  return {
    schema: 'hype-radar.media-review.v1',
    sources: {
      thumbnails: thumb?.createdAt ?? null,
      frames: frame?.createdAt ?? null,
      semantic: script?.createdAt ?? null,
    },
    conflictingVideoIds: conflicts,
    thumbnailPairsTruncated: imageResult.truncated,
    channelThumbnailPatterns: [...channels].map(([channelId, group]) => ({
      channelId,
      sampled: group.sampled,
      matchedVideos: group.matched.size,
      observedMatchedShare: group.matched.size / group.sampled,
      lowerBoundOnly: imageResult.truncated,
    })),
    candidatePairs: pairs.length,
    pairs,
    calibrated: false as const,
    policyComplianceVerified: false as const,
    caveats: [
      'Candidates are visual review leads. Caption similarities are attached only for the same IDs.',
      'A missing modality is unknown, not a negative match. Report dates may differ from media dates.',
      'Shared layouts, stock footage and related topics can produce matches without copying.',
      'Caption language tags do not establish spoken language or translation.',
      'No inference of ownership, upload direction, monetization or policy compliance.',
    ],
  };
}
