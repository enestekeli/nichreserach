import {
  type DbHandle,
  openDatabase,
  openExistingDatabase,
  openReadOnlyDatabase,
} from './client.js';
import { IncrementalCheckpointStore } from './incremental-checkpoint.js';
import { KV_MAINTENANCE_LAST_RUN, runMaintenance, shouldRunMaintenance } from './maintenance.js';
import { SqliteChannelCacheRepo } from './repos/channels.js';
import { SqliteExportRepo } from './repos/exports.js';
import { SqliteKvRepo } from './repos/kv.js';
import { SqliteLogRepo } from './repos/logs.js';
import { SqliteObservationRepo } from './repos/observations.js';
import { SqlitePresetRepo } from './repos/presets.js';
import { SqliteRunRepo } from './repos/runs.js';
import { SqliteSeenRepo } from './repos/seen.js';
import { TrackingQueueRepo } from './repos/tracking-queue.js';
import { SqliteVideoRepo } from './repos/videos.js';

export * from './client.js';
export * from './maintenance.js';
export * from './repos/channels.js';
export * from './repos/exports.js';
export * from './repos/kv.js';
export * from './repos/logs.js';
export * from './repos/observations.js';
export * from './repos/presets.js';
export * from './repos/runs.js';
export * from './repos/seen.js';
export * from './repos/tracking-queue.js';
export * from './repos/videos.js';
export * from './research-backup.js';
export * from './research-gate.js';
export * from './research-queue.js';
export * from './schema.js';
export * from './subscriber.js';
export * from './transcripts.js';

export interface StorageOptions {
  path: string;
  appVersion: string;
  now?: () => number;
  mode?: 'startup' | 'maintenance' | 'readonly';
  incrementalCheckpoints?: boolean;
}

export interface Storage {
  handle: DbHandle;
  tracking: TrackingQueueRepo;
  kv: SqliteKvRepo;
  channels: SqliteChannelCacheRepo;
  seen: SqliteSeenRepo;
  videos: SqliteVideoRepo;
  runs: SqliteRunRepo;
  observations: SqliteObservationRepo;
  presets: SqlitePresetRepo;
  exports: SqliteExportRepo;
  logs: SqliteLogRepo;
  close(): void;
}

/**
 * Kalıcılık katmanını tek çağrıda kurar.
 *
 * Açılış sırası önemli: migration → yerleşik presetler → çökme kurtarma →
 * bakım. "Çalışıyor" görünen oturumları `interrupted` işaretlemek migration'dan
 * hemen sonra gelmeli ki arayüz hayalet bir tarama göstermesin.
 */
export function createStorage(options: StorageOptions): Storage {
  const now = options.now ?? (() => Date.now());
  const mode = options.mode ?? 'startup';
  const handle =
    mode === 'startup'
      ? openDatabase(options.path)
      : mode === 'readonly'
        ? openReadOnlyDatabase(options.path)
        : openExistingDatabase(options.path);
  const { db } = handle;

  const kv = new SqliteKvRepo(db, now);
  const runs = new SqliteRunRepo(
    db,
    now,
    options.appVersion,
    new IncrementalCheckpointStore(handle.raw),
    options.incrementalCheckpoints === true,
  );
  const presets = new SqlitePresetRepo(db, now);

  if (mode === 'startup') {
    presets.seedBuiltins();
    runs.markInterrupted();
  }

  const storage: Storage = {
    handle,
    tracking: new TrackingQueueRepo(db),
    kv,
    runs,
    presets,
    channels: new SqliteChannelCacheRepo(db, now),
    seen: new SqliteSeenRepo(db),
    videos: new SqliteVideoRepo(db, now),
    observations: new SqliteObservationRepo(db, now),
    exports: new SqliteExportRepo(db, now),
    logs: new SqliteLogRepo(db),
    close: () => handle.close(),
  };

  /*
   * Bakım ATEŞLE-UNUT ve bilerek öyle: açılışı bloklamamalı. Ama unutulan
   * bir söz reddedilirse süreç ÇÖKÜYORDU — canlıda gözcü tam böyle öldü:
   * `compact` işini bitirip bağlantıyı kapattı, arka planda bekleyen
   * `PRAGMA optimize` kapalı bağlantıda çalıştı ve yakalanmayan hata
   * süreci düşürdü. Sürekli tarama 3,5 saat durdu.
   *
   * Bakım en iyi çabadır: başarısızlığı hiçbir şeyi durdurmamalı. Hata
   * yutulmuyor, yazılıyor — sessiz kalırsa bir dahaki sefere kimse fark
   * etmez.
   */
  if (mode === 'startup') {
    void maybeMaintain(storage, now()).catch((error: unknown) => {
      console.warn(`[db] bakım atlandı: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
  return storage;
}

async function maybeMaintain(storage: Storage, now: number): Promise<void> {
  const lastRun = await storage.kv.get(KV_MAINTENANCE_LAST_RUN);
  if (!shouldRunMaintenance(lastRun, now)) return;
  runMaintenance(storage.handle.db, now);
  await storage.kv.set(KV_MAINTENANCE_LAST_RUN, String(now));
}
