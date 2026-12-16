import type { Match } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import { createStorage } from '../index.js';
import { SqliteSeenRepo } from './seen.js';

const match = (overrides: Partial<Match> = {}): Match => ({
  videoId: 'vid_hit',
  runId: 'run1',
  channelId: 'UC_small',
  title: 'Yakalanan video',
  thumbnailUrl: null,
  durationSec: 600,
  views: 20_000,
  vpd: 6666,
  projectedViews: 69_180,
  publishedAgeDays: 3,
  scoreType: 'hype',
  hype: 12.4,
  vsr: null,
  z: 3.2,
  baselineMedian: 1600,
  baselineN: 9,
  lowConfidence: false,
  lowConfidenceReasons: [],
  channelHitRate: null,
  channelAgeDays: null,
  channelIsHot: true,
  suspectedBoughtTraffic: false,
  channelName: 'Küçük Kanal',
  subsApprox: 12_000,
  subsText: '12.3K subscribers',
  subsHidden: false,
  depth: 1,
  seedVideoId: 'seed1',
  seedQuery: 'elektrikli araç',
  topicScore: 1,
  topicMatches: ['elektrikli araç'],
  caughtAt: 1_754_500_000_000,
  ...overrides,
});

describe('bounded seen caches', () => {
  it('rechecks persisted hits and misses after eviction', async () => {
    const storage = createStorage({ path: ':memory:', appVersion: 'test' });
    try {
      const seen = new SqliteSeenRepo(storage.handle.db, 2);
      expect(await seen.has('vid_hit')).toBe(false);
      expect(await seen.hasChannel('UC_small')).toBe(false);
      storage.videos.saveMatch(match({ scoreType: 'channel', hype: null, vsr: 12 }));
      await seen.add('vid_hit');
      seen.noteChannel('UC_small');
      expect(await seen.has('vid_hit')).toBe(true);
      expect(await seen.hasChannel('UC_small')).toBe(true);
      for (let i = 0; i < 20; i++) {
        expect(await seen.has(`missing-${i}`)).toBe(false);
        expect(await seen.hasChannel(`channel-${i}`)).toBe(false);
      }
      expect(seen.cacheSizes).toEqual({ videos: 2, channels: 2 });
      expect(await seen.has('vid_hit')).toBe(true);
      expect(await seen.hasChannel('UC_small')).toBe(true);
      expect(seen.cacheSizes).toEqual({ videos: 2, channels: 2 });
      expect(storage.videos.get('vid_hit')).not.toBeNull();
    } finally {
      storage.close();
    }
  });

  it('does not treat video-mode matches as channel-mode hits', async () => {
    const storage = createStorage({ path: ':memory:', appVersion: 'test' });
    try {
      storage.videos.saveMatch(match());
      const seen = new SqliteSeenRepo(storage.handle.db, 1);
      expect(await seen.has('vid_hit')).toBe(true);
      expect(await seen.hasChannel('UC_small')).toBe(false);
    } finally {
      storage.close();
    }
  });
});
