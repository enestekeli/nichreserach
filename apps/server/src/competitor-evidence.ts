import { resolve } from 'node:path';
import { audioReportSchema, compareAudioSamples } from './audio-fingerprint.js';
import { frames, thumbnails } from './media-review.js';
import { readResearchJson } from './research-io.js';
import { compareVideoFrames } from './video-frame-research.js';
import { hammingDistance } from './visual-fingerprint.js';

interface PoolSample {
  id: string;
  videos: readonly { videoId: string; channelId: string | null }[];
}

interface MetadataPair {
  channelIds: [string, string];
  matches: readonly {
    videoIds: [string, string];
    earlierVideoId: string | null;
  }[];
}

interface MediaInput {
  thumbnails: unknown;
  frames: unknown;
  audio?: unknown;
}

type SourceState = 'missing' | 'invalid' | 'loaded';

function read(directory: string | undefined, name: string): unknown {
  if (!directory) return null;
  try {
    return readResearchJson(resolve(directory, 'monetization', name));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : { invalid: true };
  }
}

export function readCompetitorMedia(directory?: string): MediaInput {
  return {
    thumbnails: read(directory, 'visual-fingerprints.json'),
    frames: read(directory, 'video-frame-research.json'),
    audio: read(directory, 'audio-fingerprints.json'),
  };
}

function key(a: string, b: string) {
  return JSON.stringify([a, b].sort());
}

function validateDates(
  reportAt: string,
  rows: readonly { videoId: string; capturedAt: string }[],
  now: number,
) {
  if (Date.parse(reportAt) > now) throw new Error('Future report');
  if (new Set(rows.map((row) => row.videoId)).size !== rows.length) {
    throw new Error('Duplicate media video ID');
  }
  if (rows.some((row) => Date.parse(row.capturedAt) > now)) throw new Error('Future capture');
}

export function buildCompetitorEvidence(
  pool: readonly PoolSample[],
  exact: readonly MetadataPair[],
  edited: readonly MetadataPair[],
  input: MediaInput,
  now: number,
) {
  const owners = new Map<string, Set<string>>();
  for (const sample of pool) {
    for (const video of sample.videos) {
      const set = owners.get(video.videoId) ?? new Set<string>();
      set.add(sample.id);
      if (video.channelId) set.add(video.channelId);
      owners.set(video.videoId, set);
    }
  }
  const matchesOwner = (videoId: string, channelId: string) => {
    const ids = owners.get(videoId);
    return ids?.size === 1 && ids.has(channelId);
  };
  let thumbnailState: SourceState = input.thumbnails === null ? 'missing' : 'invalid';
  let frameState: SourceState = input.frames === null ? 'missing' : 'invalid';
  const images = new Map<string, ReturnType<typeof thumbnails.parse>['fingerprints'][number]>();
  let framePairs = new Map<
    string,
    ReturnType<typeof compareVideoFrames>['betweenVideos'][number]
  >();
  let audioState: SourceState = input.audio == null ? 'missing' : 'invalid';
  const audioRows = new Map<string, ReturnType<typeof audioReportSchema.parse>['videos'][number]>();
  let conflictingMediaRows = 0;
  if (input.thumbnails !== null) {
    try {
      const report = thumbnails.parse(input.thumbnails);
      validateDates(report.createdAt, report.fingerprints, now);
      for (const row of report.fingerprints) {
        if (matchesOwner(row.videoId, row.channelId)) images.set(row.videoId, row);
        else conflictingMediaRows++;
      }
      thumbnailState = 'loaded';
    } catch {
      images.clear();
    }
  }
  if (input.frames !== null) {
    try {
      const report = frames.parse(input.frames);
      validateDates(report.createdAt, report.videos, now);
      // Validate even unused frame rows before accepting a report.
      compareVideoFrames(report.videos);
      const valid = report.videos.filter((row) => matchesOwner(row.videoId, row.channelId));
      conflictingMediaRows += report.videos.length - valid.length;
      framePairs = new Map(
        compareVideoFrames(valid).betweenVideos.map((row) => [
          key(row.leftVideoId, row.rightVideoId),
          row,
        ]),
      );
      frameState = 'loaded';
    } catch {
      framePairs.clear();
    }
  }
  if (input.audio != null) {
    try {
      const report = audioReportSchema.parse(input.audio);
      validateDates(report.createdAt, report.videos, now);
      for (const row of report.videos) {
        if (matchesOwner(row.videoId, row.channelId)) audioRows.set(row.videoId, row);
        else conflictingMediaRows++;
      }
      audioState = 'loaded';
    } catch {
      audioRows.clear();
    }
  }
  interface Edge {
    videoIds: [string, string];
    exact: boolean;
    near: boolean;
    earlierVideoIds: Set<string>;
  }
  const groups = new Map<string, { channelIds: [string, string]; edges: Map<string, Edge> }>();
  for (const [source, pairs] of [
    ['exact', exact],
    ['near', edited],
  ] as const) {
    for (const pair of pairs) {
      const [a, b] = pair.channelIds;
      if (a === b) continue;
      const ordered: [string, string] = a < b ? [a, b] : [b, a];
      const groupKey = key(a, b);
      const group = groups.get(groupKey) ?? { channelIds: ordered, edges: new Map() };
      for (const match of pair.matches) {
        const [left, right] = match.videoIds;
        if (left === right || !matchesOwner(left, a) || !matchesOwner(right, b)) continue;
        const videoIds: [string, string] = a < b ? [left, right] : [right, left];
        const edgeKey = key(left, right);
        const edge = group.edges.get(edgeKey) ?? {
          videoIds,
          exact: false,
          near: false,
          earlierVideoIds: new Set<string>(),
        };
        edge[source] = true;
        if (match.earlierVideoId && videoIds.includes(match.earlierVideoId)) {
          edge.earlierVideoIds.add(match.earlierVideoId);
        }
        group.edges.set(edgeKey, edge);
      }
      groups.set(groupKey, group);
    }
  }
  let ambiguousEdges = 0;
  const pairs = [];
  for (const group of groups.values()) {
    const degree = new Map<string, number>();
    for (const edge of group.edges.values()) {
      for (const id of edge.videoIds) degree.set(id, (degree.get(id) ?? 0) + 1);
    }
    const matches = [];
    for (const edge of group.edges.values()) {
      if (edge.videoIds.some((id) => degree.get(id) !== 1)) {
        ambiguousEdges++;
        continue;
      }
      const [a, b] = edge.videoIds;
      const left = images.get(a);
      const right = images.get(b);
      const thumbnail =
        left && right
          ? {
              exactBytes: left.sha256 === right.sha256,
              distance: hammingDistance(left.differenceHash, right.differenceHash),
            }
          : null;
      const frame = framePairs.get(key(a, b));
      const audioLeft = audioRows.get(a);
      const audioRight = audioRows.get(b);
      const audio = audioLeft && audioRight ? compareAudioSamples(audioLeft, audioRight) : null;
      matches.push({
        videoIds: edge.videoIds,
        metadata: { exact: edge.exact, near: edge.near },
        earlierVideoId:
          edge.earlierVideoIds.size === 1 ? ([...edge.earlierVideoIds][0] ?? null) : null,
        chronologyConflict: edge.earlierVideoIds.size > 1,
        thumbnail,
        audio,
        frames: frame
          ? {
              enoughCoverage: frame.enoughCoverage,
              orderedMatches: frame.orderedMatches,
              reviewCandidate: frame.reviewCandidate,
            }
          : null,
      });
    }
    if (matches.length < 3) continue;
    const thumbnailMeasured = matches.filter((row) => row.thumbnail !== null).length;
    const thumbnailCandidates = matches.filter(
      (row) => row.thumbnail && (row.thumbnail.exactBytes || row.thumbnail.distance <= 6),
    ).length;
    const frameMeasured = matches.filter((row) => row.frames?.enoughCoverage).length;
    const frameCandidates = matches.filter((row) => row.frames?.reviewCandidate).length;
    const audioMeasured = matches.filter((row) => row.audio?.enoughCoverage).length;
    const audioCandidates = matches.filter((row) => row.audio?.reviewCandidate).length;
    pairs.push({
      channelIds: group.channelIds,
      matches,
      thumbnailMeasured,
      thumbnailCandidates,
      frameMeasured,
      frameCandidates,
      audioMeasured,
      audioCandidates,
      evidence:
        audioCandidates > 0
          ? 'sampled_audio'
          : frameCandidates > 0
            ? 'sampled_frames'
            : thumbnailCandidates > 0
              ? 'thumbnail'
              : 'metadata_only',
      copyingVerified: false as const,
      ownershipVerified: false as const,
    });
  }
  pairs.sort(
    (a, b) =>
      b.audioCandidates - a.audioCandidates ||
      b.frameCandidates - a.frameCandidates ||
      b.thumbnailCandidates - a.thumbnailCandidates ||
      b.matches.length - a.matches.length ||
      a.channelIds.join('|').localeCompare(b.channelIds.join('|')),
  );
  return {
    sources: { thumbnails: thumbnailState, frames: frameState, audio: audioState },
    counts: {
      inputExactPairs: exact.length,
      inputNearPairs: edited.length,
      candidatePairs: pairs.length,
      thumbnailSupportedPairs: pairs.filter((row) => row.thumbnailCandidates > 0).length,
      frameSupportedPairs: pairs.filter((row) => row.frameCandidates > 0).length,
      audioSupportedPairs: pairs.filter((row) => row.audioCandidates > 0).length,
      ambiguousEdges,
      conflictingMediaRows,
    },
    pairs: pairs.slice(0, 200),
    caveat: 'Bounded metadata leads with optional local visual evidence; not proof of copying.',
  };
}
