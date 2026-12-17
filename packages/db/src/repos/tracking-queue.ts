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

  /** Bounded priority tiers for new jobs; existing manual schedules remain untouched. */
  enrollPool(now: number): void {
    const candidates = this.db
      .select({
        channelId: videos.channelId,
        existing: trackingQueue.channelId,
      })
      .from(videos)
      .leftJoin(channels, eq(channels.channelId, videos.channelId))
      .leftJoin(trackingQueue, eq(trackingQueue.channelId, videos.channelId))
      .where(
        and(
          eq(videos.scoreType, 'channel'),
          ne(videos.status, 'discarded'),
          sql`coalesce(${channels.verdict}, 'unknown') NOT IN ('user_blocked', 'blocklisted')`,
        ),
      )
      .groupBy(videos.channelId)
      .orderBy(
        desc(
          sql`max(case when ${videos.channelAgeDays} <= 90 and ${videos.subsApprox} <= 50000 then 1 else 0 end)`,
        ),
        desc(sql`max(${videos.views})`),
        asc(videos.channelId),
      )
      .all();
    this.db.transaction((tx) => {
      for (const [rank, { channelId, existing }] of candidates.entries()) {
        if (existing !== null) continue;
        const intervalHours = rank < 40 ? 6 : rank < 160 ? 12 : rank < 400 ? 24 : 72;
        tx.insert(trackingQueue)
          .values({ channelId, intervalHours, nextDueAt: now })
          .onConflictDoNothing()
          .run();
      }
    });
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
        .orderBy(
          // Aging bounds preference for short intervals; overdue long jobs are not ignored.
          asc(sql`case when ${trackingQueue.nextDueAt} <= ${now - 24 * HOUR} then 0 else 1 end`),
          asc(sql`case when ${trackingQueue.nextDueAt} <= ${now - 24 * HOUR}
                       then ${trackingQueue.nextDueAt} else ${trackingQueue.intervalHours} end`),
          asc(trackingQueue.nextDueAt),
          asc(trackingQueue.channelId),
        )
        .limit(1)
        .get()?.job ?? null
    );
  }

  pressure(now: number) {
    const row = this.db
      .select({
        enabled: sql<number>`count(*)`,
        due: sql<number>`count(case when ${trackingQueue.nextDueAt} <= ${now} then 1 end)`,
        duePriority: sql<number>`count(case when ${trackingQueue.nextDueAt} <= ${now}
          and ${trackingQueue.intervalHours} <= 24 then 1 end)`,
        overdue24h: sql<number>`count(case when ${trackingQueue.nextDueAt} <= ${now - 24 * HOUR}
          then 1 end)`,
        failed: sql<number>`count(case when ${trackingQueue.failures} > 0 then 1 end)`,
      })
      .from(trackingQueue)
      .leftJoin(channels, eq(channels.channelId, trackingQueue.channelId))
      .where(
        and(
          eq(trackingQueue.enabled, true),
          sql`coalesce(${channels.verdict}, 'unknown') NOT IN ('user_blocked', 'blocklisted')`,
        ),
      )
      .get();
    return row ?? { enabled: 0, due: 0, duePriority: 0, overdue24h: 0, failed: 0 };
  }

  success(snapshot: ChannelSnapshot, intervalHours: number): void {
    this.db.transaction((tx) => {
      recordChannelSnapshot(tx, snapshot, snapshot.fetchedAt);
      const current = tx
        .select({ fetchedAt: channels.snapshotFetchedAt })
        .from(channels)
        .where(eq(channels.channelId, snapshot.channelId))
        .get();
      if (current?.fetchedAt == null || current.fetchedAt <= snapshot.fetchedAt) {
        const values = {
          name: snapshot.name,
          handle: snapshot.handle,
          subsApprox: snapshot.subsApprox,
          subsText: snapshot.subsText,
          subsHidden: snapshot.subsHidden,
          uploadsJson: JSON.stringify(snapshot.recentUploads),
          snapshotFetchedAt: snapshot.fetchedAt,
          updatedAt: snapshot.fetchedAt,
        };
        tx.insert(channels)
          .values({ channelId: snapshot.channelId, createdAt: snapshot.fetchedAt, ...values })
          .onConflictDoUpdate({ target: channels.channelId, set: values })
          .run();
      }
      tx.update(trackingQueue)
        .set({
          lastSuccessAt: snapshot.fetchedAt,
          nextDueAt: snapshot.fetchedAt + intervalHours * HOUR,
          failures: 0,
          lastError: null,
        })
        .where(
          and(
            eq(trackingQueue.channelId, snapshot.channelId),
            eq(trackingQueue.enabled, true),
            eq(trackingQueue.intervalHours, intervalHours),
            sql`(${trackingQueue.lastSuccessAt} is null or
                 ${trackingQueue.lastSuccessAt} < ${snapshot.fetchedAt})`,
          ),
        )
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
