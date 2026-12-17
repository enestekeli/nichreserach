import { describe, expect, it } from 'vitest';
import {
  compareVideoFrames,
  frameSchedule,
  orderedFrameMatches,
  type SampledFrame,
  type VideoFrames,
} from './video-frame-research.js';

function balancedHash(n: number) {
  let bits = 0n;
  for (let i = 0; i < 64; i++) {
    let value = i & n;
    let parity = 0;
    while (value) {
      parity ^= 1;
      value &= value - 1;
    }
    bits = (bits << 1n) | BigInt(parity);
  }
  return bits.toString(16).padStart(16, '0');
}

function video(id: string, order: number[]): VideoFrames {
  const schedule = frameSchedule(960);
  const frames = order.map(
    (n, slot): SampledFrame => ({
      slot,
      requestedSec: schedule[slot]?.requestedSec ?? -1,
      sha256: n.toString(16).padStart(64, '0'),
      differenceHash: balancedHash(n),
    }),
  );
  return {
    channelId: 'UCabcdefghijklmnopqrstuv',
    videoId: id,
    language: 'en',
    capturedAt: '2026-12-15T00:00:00Z',
    durationSec: 960,
    frames,
  };
}

describe('video frame research', () => {
  it('samples sixteen interior positions across the duration', () => {
    const schedule = frameSchedule(960);
    expect(schedule).toHaveLength(16);
    expect(schedule[0]?.requestedSec).toBe(30);
    expect(schedule[15]?.requestedSec).toBe(930);
    expect(() => frameSchedule(60)).toThrow();
    expect(() => frameSchedule(Number.NaN)).toThrow();
  });

  it('keeps matching frames in order and does not reuse a frame', () => {
    const a = video('abcdefghijk', [1, 2, 3, 4]);
    const b = video('abcdefghij2', [4, 3, 2, 1]);
    expect(orderedFrameMatches(a.frames, b.frames)).toHaveLength(1);
    expect(orderedFrameMatches(a.frames, a.frames)).toHaveLength(4);
    const c = video('abcdefghij3', [1, 1, 1, 1]);
    expect(orderedFrameMatches(a.frames, c.frames)).toHaveLength(1);
  });

  it('reports nonadjacent repeated frames and excludes adjacent-only matches', () => {
    const result = compareVideoFrames([video('abcdefghijk', [1, 2, 1, 3, 3])]);
    expect(result.withinVideo[0]?.nonAdjacentMatches).toHaveLength(1);
    expect(result.withinVideo[0]?.repeatedSlots).toBe(2);
  });

  it('does not treat flat frames as evidence of shared scenes', () => {
    const a = video('abcdefghijk', [0, 0, 0, 0, 0, 0, 0, 0]);
    const b = video('abcdefghij2', [0, 0, 0, 0, 0, 0, 0, 0]);
    const result = compareVideoFrames([a, b]);
    expect(result.betweenVideos[0]?.orderedMatches).toBe(0);
    expect(result.betweenVideos[0]?.leftSampleShare).toBeNull();
    expect(result.betweenVideos[0]?.reviewCandidate).toBe(false);
  });

  it('requires adequate sampled coverage for exploratory cross-video review', () => {
    const a = video('abcdefghijk', [1, 2, 3, 4, 5, 6, 7, 8]);
    const b = video('abcdefghij2', [1, 2, 3, 9, 10, 11, 12, 13]);
    const result = compareVideoFrames([a, b]);
    expect(result.betweenVideos[0]?.orderedMatches).toBe(3);
    expect(result.betweenVideos[0]?.reviewCandidate).toBe(true);
    expect(result.policyComplianceVerified).toBe(false);
    const partial = video('abcdefghij3', [1, 2, 3]);
    expect(compareVideoFrames([a, partial]).betweenVideos[0]?.reviewCandidate).toBe(false);
  });

  it('rejects duplicate sample slots and duplicate video identities', () => {
    const a = video('abcdefghijk', [1, 2]);
    expect(() => compareVideoFrames([a, a])).toThrow();
    expect(() => compareVideoFrames([{ ...a, frames: [...a.frames, ...a.frames] }])).toThrow();
  });
});
