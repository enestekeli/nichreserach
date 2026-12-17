import type { EngineSnapshot } from '@hype/core';
import {
  type CrawlConfig,
  CrawlConfigSchema,
  type FunnelStats,
  FunnelStatsSchema,
  type RunDetail,
} from '@hype/shared';
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { CheckpointSchema } from '../checkpoint-validation.js';
import type { Db } from '../client.js';
import type { IncrementalCheckpointStore } from '../incremental-checkpoint.js';
import { runs } from '../schema.js';

/** Motorun fazlarına ek olarak, çökme sonrası atanan durum. */
export type RunStatus =
  | 'running'
  | 'paused'
  | 'cooldown'
  | 'interrupted'
  | 'completed'
  | 'aborted'
  | 'failed';

const LIVE_STATUSES: RunStatus[] = ['running', 'paused', 'cooldown'];

const DETAIL_COLUMNS = {
  runId: runs.runId,
  status: runs.status,
  configJson: runs.configJson,
  statsJson: runs.statsJson,
  stopReason: runs.stopReason,
  startedAt: runs.startedAt,
  endedAt: runs.endedAt,
};

export class SqliteRunRepo {
  private readonly snapshotWriter;
  constructor(
    private readonly db: Db,
    private readonly now: () => number,
    private readonly appVersion: string,
    private readonly incremental?: IncrementalCheckpointStore,
    private readonly writeIncremental = false,
  ) {
    this.snapshotWriter = db
      .update(runs)
      .set({ frontierSnapshotJson: sql`${sql.placeholder('snapshot')}` })
      .where(eq(runs.runId, sql.placeholder('runId')))
      .prepare();
  }

  create(runId: string, config: CrawlConfig, presetId: number | null): void {
    this.db
      .insert(runs)
      .values({
        runId,
        status: 'running',
        configJson: JSON.stringify(config),
        presetId,
        appVersion: this.appVersion,
        startedAt: this.now(),
      })
      // Kompozisyon katmanı API yanıtı için satırı motor başlamadan oluşturur;
      // hemen ardından run_started olayı aynı kaydı tekrar garanti eder.
      // İlk yazı presetId taşıdığı için sonraki olay onu ezmemelidir.
      .onConflictDoNothing()
      .run();
  }

  setStatus(runId: string, status: RunStatus): void {
    this.db.update(runs).set({ status }).where(eq(runs.runId, runId)).run();
  }

  updateStats(runId: string, stats: FunnelStats): void {
    this.db
      .update(runs)
      .set({ statsJson: JSON.stringify(stats) })
      .where(eq(runs.runId, runId))
      .run();
  }

  saveSnapshot(snapshot: EngineSnapshot): number {
    if (this.writeIncremental && this.incremental) return this.incremental.write(snapshot);
    return this.snapshotWriter.run({
      snapshot: JSON.stringify(snapshot),
      runId: snapshot.runId,
    }).changes;
  }

  loadSnapshot(runId: string): EngineSnapshot | null {
    const row = this.db
      .select({ frontierSnapshotJson: runs.frontierSnapshotJson })
      .from(runs)
      .where(eq(runs.runId, runId))
      .get();
    if (row?.frontierSnapshotJson == null) return null;
    try {
      const value: unknown = JSON.parse(row.frontierSnapshotJson);
      const snapshot = this.incremental
        ? this.incremental.read(runId, value)
        : (value as EngineSnapshot | null);
      if (!snapshot || snapshot.runId !== runId) return null;
      return CheckpointSchema.safeParse(snapshot).success ? snapshot : null;
    } catch {
      return null;
    }
  }

  loadInterruptedSnapshot(runId: string): EngineSnapshot | null {
    const row = this.db
      .select({ status: runs.status })
      .from(runs)
      .where(eq(runs.runId, runId))
      .get();
    if (row?.status !== 'interrupted') return null;
    return this.loadSnapshot(runId);
  }

  findResumeCandidate(): string | null {
    // Keyset pagination: no fixed historical cutoff, including equal timestamps.
    const pageSize = 32;
    let cursor: { runId: string; startedAt: number } | undefined;
    for (;;) {
      const rows: { runId: string; startedAt: number }[] = this.db
        .select({ runId: runs.runId, startedAt: runs.startedAt })
        .from(runs)
        .where(
          and(
            eq(runs.status, 'interrupted'),
            isNotNull(runs.frontierSnapshotJson),
            cursor
              ? sql`(${runs.startedAt}, ${runs.runId}) < (${cursor.startedAt}, ${cursor.runId})`
              : undefined,
          ),
        )
        .orderBy(desc(runs.startedAt), desc(runs.runId))
        .limit(pageSize)
        .all();
      for (const row of rows) {
        if (this.loadInterruptedSnapshot(row.runId) !== null) return row.runId;
      }
      if (rows.length < pageSize) return null;
      cursor = rows[rows.length - 1];
    }
  }

  latestStatus(): RunStatus | null {
    const row = this.db
      .select({ status: runs.status })
      .from(runs)
      .orderBy(desc(runs.startedAt))
      .limit(1)
      .get();
    return (row?.status as RunStatus | undefined) ?? null;
  }

  finish(runId: string, status: RunStatus, stopReason: string, stats: FunnelStats | null): void {
    this.db
      .update(runs)
      .set({
        status,
        stopReason,
        endedAt: this.now(),
        ...(stats === null ? {} : { statsJson: JSON.stringify(stats) }),
      })
      .where(eq(runs.runId, runId))
      .run();
  }

  /**
   * Açılışta çağrılır: süreç çökmüşse "çalışıyor" görünen oturumlar kalır.
   * Onları `interrupted` işaretlemek, arayüzün "Devam et" sunabilmesini sağlar
   * ve sonsuza dek çalışıyor görünen hayalet oturumları temizler.
   */
  markInterrupted(): number {
    const result = this.db
      .update(runs)
      .set({ status: 'interrupted' })
      .where(inArray(runs.status, LIVE_STATUSES))
      .run();
    return result.changes;
  }

  get(runId: string): RunDetail | null {
    const row = this.db.select(DETAIL_COLUMNS).from(runs).where(eq(runs.runId, runId)).get();
    return row === undefined ? null : toDetail(row);
  }

  list(limit = 50): RunDetail[] {
    return this.db
      .select(DETAIL_COLUMNS)
      .from(runs)
      .orderBy(desc(runs.startedAt))
      .limit(limit)
      .all()
      .map(toDetail);
  }

  findResumable(): RunDetail | null {
    // Historical interrupted-run detail, even without a resumable checkpoint.
    // The engine uses findResumeCandidate() for validated recovery.
    const row = this.db
      .select(DETAIL_COLUMNS)
      .from(runs)
      .where(eq(runs.status, 'interrupted'))
      .orderBy(desc(runs.startedAt))
      .limit(1)
      .get();
    return row === undefined ? null : toDetail(row);
  }
}

function toDetail(row: Pick<typeof runs.$inferSelect, keyof typeof DETAIL_COLUMNS>): RunDetail {
  return {
    runId: row.runId,
    // Kalıcı durumlar motor fazlarıyla birebir örtüşmez; arayüz için eşlenir.
    status: mapStatus(row.status),
    config: CrawlConfigSchema.parse(JSON.parse(row.configJson)),
    stats: parseStats(row.statsJson),
    stopReason: row.stopReason,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
  };
}

function mapStatus(status: string): RunDetail['status'] {
  switch (status) {
    case 'running':
      return 'crawling';
    case 'paused':
      return 'paused';
    case 'cooldown':
      return 'cooldown';
    default:
      return 'stopped';
  }
}

function parseStats(json: string | null): FunnelStats | null {
  if (json === null) return null;
  try {
    const parsed = FunnelStatsSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
