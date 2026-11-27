import { describe, expect, it } from 'vitest';
import { openDatabase } from '../client.js';
import { channelSnapshots, videoSnapshots } from '../schema.js';
import { recordChannelSnapshot } from './tracking.js';

describe('historical snapshots', () => {
  it('preserves history and ignores duplicate observations and unknown views', () => {
    const handle = openDatabase(':memory:');
    try {
      const snapshot = {
        channelId: 'channel',
        name: 'Channel',
        handle: null,
        subsApprox: 100,
        subsText: null,
        subsHidden: false,
        country: null,
        fetchedAt: 1000,
        recentUploads: [
          {
            videoId: 'video',
            title: 'Video',
            channelId: 'channel',
            channelName: null,
            kind: 'video' as const,
            durationSec: 600,
            viewsApprox: 300,
            publishedAgeDays: 2,
            thumbnailUrl: null,
            sourceNodeType: 'Video',
          },
          {
            videoId: 'unknown',
            title: 'Unknown',
            channelId: 'channel',
            channelName: null,
            kind: 'video' as const,
            durationSec: 600,
            viewsApprox: null,
            publishedAgeDays: 2,
            thumbnailUrl: null,
            sourceNodeType: 'Video',
          },
        ],
      };
      recordChannelSnapshot(handle.db, snapshot, 1000);
      recordChannelSnapshot(handle.db, snapshot, 1000);
      recordChannelSnapshot(handle.db, snapshot, 2000);
      expect(handle.db.select().from(channelSnapshots).all()).toHaveLength(2);
      expect(handle.db.select().from(videoSnapshots).all()).toHaveLength(2);
    } finally {
      handle.close();
    }
  });
});
