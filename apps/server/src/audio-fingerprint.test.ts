import { expect, it } from 'vitest';
import {
  AUDIO_RATE,
  AUDIO_SECONDS,
  type AudioVideo,
  audioSchedule,
  compareAudioSamples,
  fingerprintPcm,
} from './audio-fingerprint.js';

it('hashes exact decoded samples and rejects silence, constants and short data', () => {
  const pcm = Buffer.alloc(AUDIO_RATE * AUDIO_SECONDS * 2);
  expect(fingerprintPcm(pcm)).toBeNull();
  expect(fingerprintPcm(Buffer.alloc(10))).toBeNull();
  for (let i = 0; i < pcm.length / 2; i++) {
    pcm.writeInt16LE(Math.round(Math.sin(i / 10) * 5000), i * 2);
  }
  const hash = fingerprintPcm(pcm);
  expect(hash).toMatch(/^[a-f0-9]{64}$/);
  expect(fingerprintPcm(pcm)).toBe(hash);
  expect(audioSchedule(480)).toHaveLength(8);
});

it('requires distinct matching hashes and sufficient coverage', () => {
  const video = (hashes: string[]): AudioVideo => ({
    channelId: 'UCabcdefghijklmnopqrstuv',
    videoId: 'abcdefghijk',
    capturedAt: '2026-12-17T10:00:00Z',
    durationSec: 1500,
    samples: hashes.map((hash, slot) => ({ slot, sha256: hash.repeat(64) })),
  });
  expect(
    compareAudioSamples(video(['a', 'b', 'c', 'd']), video(['a', 'b', 'e', 'f'])),
  ).toMatchObject({ sharedHashes: 2, enoughCoverage: true, reviewCandidate: true });
  expect(
    compareAudioSamples(video(['a', 'a', 'a', 'a']), video(['a', 'a', 'a', 'a'])),
  ).toMatchObject({ sharedHashes: 1, enoughCoverage: false, reviewCandidate: false });
});
