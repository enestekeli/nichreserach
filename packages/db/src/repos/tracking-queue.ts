import type { ChannelSnapshot } from '@hype/shared';
import { and, asc, desc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { channelSnapshots, channels, trackingQueue, videoSnapshots, videos } from '../schema.js';
import { recordChannelSnapshot } from './tracking.js';

const HOUR = 3_600_000;
export class TrackingQueueRepo {
  constructor(private readonly db: Db) {}

  enroll(channelId: string, intervalHours: number, now: number): void {
    if (!Number.isInteger(intervalHours) || intervalHours < 6 || intervalHours > 720) {
      throw new Error('Invalid tracking interval');
    }
    this.db
      .insert(trackingQueue)
      .values({ channelId, intervalHours, nextDueAt: now })
      .onConflictDoUpdate({
        target: trackingQueue.channelId,
        set: { intervalHours, enabled: true, nextDueAt: now, failures: 0, lastError: null },
      })
      .run();
  }

  /** Opt-in automatic enrollment; never re-enables manually disabled entries. */
  enrollPool(now: number): void {
    const candidates = this.db
      .selectDistinct({ channelId: videos.channelId })
      .from(videos)
      .where(and(eq(videos.scoreType, 'channel'), ne(videos.status, 'discarded')))
      .all();
    for (const { channelId } of candidates) {
      this.db
        .insert(trackingQueue)
        .values({ channelId, intervalHours: 24, nextDueAt: now })
        .onConflictDoNothing()
        .run();
    }
  }

  disable(channelId: string): void {
    this.db
      .update(trackingQueue)
      .set({ enabled: false })
      .where(eq(trackingQueue.channelId, channelId))
      .run();
  }

  list() {
    return this.db.select().from(trackingQueue).orderBy(asc(trackingQueue.nextDueAt)).all();
  }

  next(now: number) {
    return (
      this.db
        .select({ job: trackingQueue })
        .from(trackingQueue)
        .leftJoin(channels, eq(channels.channelId, trackingQueue.channelId))
        .where(
          and(
            eq(trackingQueue.enabled, true),
            lte(trackingQueue.nextDueAt, now),
            sql`coalesce(${channels.verdict}, 'unknown') NOT IN ('user_blocked', 'blocklisted')`,
          ),
        )
        .orderBy(asc(trackingQueue.nextDueAt))
        .limit(1)
        .get()?.job ?? null
    );
  }

  success(snapshot: ChannelSnapshot, intervalHours: number): void {
    this.db.transaction((tx) => {
      recordChannelSnapshot(tx, snapshot, snapshot.fetchedAt);
      tx.update(trackingQueue)
        .set({
          lastSuccessAt: snapshot.fetchedAt,
          nextDueAt: snapshot.fetchedAt + intervalHours * HOUR,
          failures: 0,
          lastError: null,
        })
        .where(eq(trackingQueue.channelId, snapshot.channelId))
        .run();
    });
  }

  failure(channelId: string, failures: number, now: number, message: string): void {
    this.db
      .update(trackingQueue)
      .set({
        failures,
        lastError: message.slice(0, 300),
        nextDueAt: now + Math.min(24, 2 ** Math.min(failures, 5)) * HOUR,
      })
      .where(eq(trackingQueue.channelId, channelId))
      .run();
  }

  channelHistory(channelId: string, since: number) {
    return this.db
      .select()
      .from(channelSnapshots)
      .where(
        and(eq(channelSnapshots.channelId, channelId), gte(channelSnapshots.observedAt, since)),
      )
      .orderBy(desc(channelSnapshots.observedAt))
      .limit(500)
      .all();
  }

  videoHistory(videoId: string, since: number) {
    return this.db
      .select()
      .from(videoSnapshots)
      .where(and(eq(videoSnapshots.videoId, videoId), gte(videoSnapshots.observedAt, since)))
      .orderBy(desc(videoSnapshots.observedAt))
      .limit(500)
      .all();
  }
}
