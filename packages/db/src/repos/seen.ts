import type { SeenRepo } from '@hype/core';
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { videos } from '../schema.js';

const DEFAULT_CACHE_CAPACITY = 20_000;

/** Exact bounded LRU; eviction means a database lookup, never a guessed answer. */
class SeenCache {
  private readonly entries = new Map<string, boolean>();

  constructor(private readonly capacity: number) {}

  get size(): number {
    return this.entries.size;
  }

  get(id: string): boolean | undefined {
    const value = this.entries.get(id);
    if (value !== undefined) this.set(id, value);
    return value;
  }

  set(id: string, value: boolean): void {
    this.entries.delete(id);
    this.entries.set(id, value);
    if (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }
}

/** The videos table remains authoritative; skipped cards are not permanently seen. */
export class SqliteSeenRepo implements SeenRepo {
  private readonly videoCache: SeenCache;
  private readonly channelCache: SeenCache;
  private readonly videoLookup;
  private readonly channelLookup;

  constructor(db: Db, capacity = DEFAULT_CACHE_CAPACITY) {
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 100_000) {
      throw new Error('Invalid seen cache capacity');
    }
    this.videoCache = new SeenCache(capacity);
    this.channelCache = new SeenCache(capacity);
    this.videoLookup = db
      .select({ videoId: videos.videoId })
      .from(videos)
      .where(eq(videos.videoId, sql.placeholder('id')))
      .limit(1)
      .prepare();
    this.channelLookup = db
      .select({ channelId: videos.channelId })
      .from(videos)
      .where(and(eq(videos.channelId, sql.placeholder('id')), eq(videos.scoreType, 'channel')))
      .limit(1)
      .prepare();
  }

  get cacheSizes(): { videos: number; channels: number } {
    return { videos: this.videoCache.size, channels: this.channelCache.size };
  }

  async has(videoId: string): Promise<boolean> {
    const cached = this.videoCache.get(videoId);
    if (cached !== undefined) return cached;
    const seen = this.videoLookup.get({ id: videoId }) !== undefined;
    this.videoCache.set(videoId, seen);
    return seen;
  }

  /** Only channel-mode cards count as previously pooled channels. */
  async hasChannel(channelId: string): Promise<boolean> {
    const cached = this.channelCache.get(channelId);
    if (cached !== undefined) return cached;
    const seen = this.channelLookup.get({ id: channelId }) !== undefined;
    this.channelCache.set(channelId, seen);
    return seen;
  }

  noteChannel(channelId: string): void {
    this.channelCache.set(channelId, true);
  }

  async add(videoId: string): Promise<void> {
    this.videoCache.set(videoId, true);
  }
}
