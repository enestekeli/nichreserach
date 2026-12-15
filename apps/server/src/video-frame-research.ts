import { hammingDistance } from './visual-fingerprint.js';

export const FRAME_SAMPLES = 16;
export const MAX_VIDEOS = 12;

export interface SampledFrame {
  slot: number;
  requestedSec: number;
  sha256: string;
  differenceHash: string;
}

export interface VideoFrames {
  channelId: string;
  videoId: string;
  language: string | null;
  capturedAt: string;
  durationSec: number;
  frames: SampledFrame[];
}

/** Interior midpoint sampling: avoid assuming opening/closing logos represent the body. */
export function frameSchedule(durationSec: number) {
  if (!Number.isFinite(durationSec) || durationSec < 480 || durationSec > 3600) {
    throw new Error('Video duration outside 8–60 minute research scope');
  }
  return Array.from({ length: FRAME_SAMPLES }, (_, slot) => ({
    slot,
    requestedSec: Math.round(((slot + 0.5) * durationSec * 1000) / FRAME_SAMPLES) / 1000,
  }));
}

function informative(hash: string) {
  const ones = hammingDistance(hash, '0000000000000000');
  return ones >= 8 && ones <= 56;
}

function matches(a: SampledFrame, b: SampledFrame) {
  // Even identical flat frames are weak evidence of a shared scene.
  if (!informative(a.differenceHash) || !informative(b.differenceHash)) return false;
  return a.sha256 === b.sha256 || hammingDistance(a.differenceHash, b.differenceHash) <= 6;
}

function validate(video: VideoFrames) {
  const schedule = frameSchedule(video.durationSec);
  const slots = new Set<number>();
  for (const frame of video.frames) {
    if (
      !Number.isInteger(frame.slot) ||
      schedule[frame.slot]?.requestedSec !== frame.requestedSec ||
      slots.has(frame.slot) ||
      !/^[a-f0-9]{64}$/.test(frame.sha256) ||
      !/^[a-f0-9]{16}$/.test(frame.differenceHash)
    ) {
      throw new Error('Invalid or duplicate frame sample');
    }
    slots.add(frame.slot);
  }
  return [...video.frames].sort((a, b) => a.slot - b.slot);
}

/** Longest ordered, one-to-one match of sampled frames. Not continuous scene matching. */
export function orderedFrameMatches(left: readonly SampledFrame[], right: readonly SampledFrame[]) {
  const dp = Array.from({ length: left.length + 1 }, () =>
    new Array<number>(right.length + 1).fill(0),
  );
  for (let i = 1; i <= left.length; i++) {
    for (let j = 1; j <= right.length; j++) {
      const a = left[i - 1];
      const b = right[j - 1];
      const row = dp[i];
      if (!a || !b || !row) continue;
      row[j] = matches(a, b)
        ? (dp[i - 1]?.[j - 1] ?? 0) + 1
        : Math.max(dp[i - 1]?.[j] ?? 0, row[j - 1] ?? 0);
    }
  }
  const pairs: {
    leftSlot: number;
    rightSlot: number;
    leftSec: number;
    rightSec: number;
    distance: number;
    exactExtractedBytes: boolean;
  }[] = [];
  let i = left.length;
  let j = right.length;
  while (i > 0 && j > 0) {
    const a = left[i - 1];
    const b = right[j - 1];
    if (!a || !b) break;
    if (matches(a, b)) {
      pairs.push({
        leftSlot: a.slot,
        rightSlot: b.slot,
        leftSec: a.requestedSec,
        rightSec: b.requestedSec,
        distance: hammingDistance(a.differenceHash, b.differenceHash),
        exactExtractedBytes: a.sha256 === b.sha256,
      });
      i -= 1;
      j -= 1;
    } else if ((dp[i - 1]?.[j] ?? 0) >= (dp[i]?.[j - 1] ?? 0)) {
      i -= 1;
    } else {
      j -= 1;
    }
  }
  return pairs.reverse();
}

export function compareVideoFrames(videos: readonly VideoFrames[]) {
  if (videos.length > MAX_VIDEOS) throw new Error('Too many videos in one report');
  if (new Set(videos.map((v) => v.videoId)).size !== videos.length) {
    throw new Error('Duplicate video IDs');
  }
  const samples = videos.map((video) => ({
    ...video,
    frames: validate(video).filter((f) => informative(f.differenceHash)),
  }));
  const withinVideo = samples.map((video) => {
    const repeated: { leftSlot: number; rightSlot: number; distance: number }[] = [];
    const uniqueSlots = new Set<number>();
    for (const a of video.frames) {
      for (const b of video.frames) {
        if (b.slot - a.slot < 2 || !matches(a, b)) continue;
        repeated.push({
          leftSlot: a.slot,
          rightSlot: b.slot,
          distance: hammingDistance(a.differenceHash, b.differenceHash),
        });
        uniqueSlots.add(a.slot);
        uniqueSlots.add(b.slot);
      }
    }
    return {
      videoId: video.videoId,
      usableFrames: video.frames.length,
      repeatedSlots: uniqueSlots.size,
      nonAdjacentMatches: repeated,
    };
  });
  const betweenVideos = [];
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      const a = samples[i];
      const b = samples[j];
      if (!a || !b) continue;
      const pairs = orderedFrameMatches(a.frames, b.frames);
      const enoughCoverage = a.frames.length >= 8 && b.frames.length >= 8;
      betweenVideos.push({
        leftVideoId: a.videoId,
        rightVideoId: b.videoId,
        sameChannel: a.channelId === b.channelId,
        leftUsableFrames: a.frames.length,
        rightUsableFrames: b.frames.length,
        orderedMatches: pairs.length,
        leftSampleShare: a.frames.length ? pairs.length / a.frames.length : null,
        rightSampleShare: b.frames.length ? pairs.length / b.frames.length : null,
        reviewCandidate: enoughCoverage && pairs.length >= 3,
        enoughCoverage,
        pairs,
      });
    }
  }
  return {
    withinVideo,
    betweenVideos,
    calibrated: false as const,
    policyComplianceVerified: false as const,
    caveats: [
      'Sixteen requested seek positions per video, not frame-accurate presentation timestamps.',
      'Low-information hashes are excluded; missing samples never count as matches.',
      'Ordered one-to-one sampled matches are not proof of continuous scene reuse.',
      'Shared backgrounds, stock footage and static layouts can produce similar hashes.',
      'Review thresholds are provisional; no ownership or policy verdict is produced.',
    ],
  };
}
