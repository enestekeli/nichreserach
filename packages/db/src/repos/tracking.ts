import type { ChannelSnapshot } from '@hype/shared';
import type { Db } from '../client.js';
import { channelSnapshots, videoSnapshots } from '../schema.js';

type SnapshotWriter = Pick<Db, 'insert'>;

/** Called within the channel cache transaction; repeated observations are idempotent. */
export function recordChannelSnapshot(
  db: SnapshotWriter,
  snapshot: ChannelSnapshot,
  observedAt: number,
): void {
  const rows = new Map<string, typeof videoSnapshots.$inferInsert>();
  for (const video of snapshot.recentUploads) {
    if (video.kind !== 'video' || video.viewsApprox === null) continue;
    if (video.channelId && video.channelId !== snapshot.channelId) continue;
    if (!Number.isFinite(video.viewsApprox) || video.viewsApprox < 0) continue;
    rows.set(video.videoId, {
      videoId: video.videoId,
      channelId: snapshot.channelId,
      observedAt,
      views: video.viewsApprox,
    });
  }
  db.insert(channelSnapshots)
    .values({
      channelId: snapshot.channelId,
      observedAt,
      subsApprox: snapshot.subsHidden ? null : snapshot.subsApprox,
      sampledVideos: rows.size,
    })
    .onConflictDoNothing()
    .run();
  for (const row of rows.values()) {
    db.insert(videoSnapshots).values(row).onConflictDoNothing().run();
  }
}
