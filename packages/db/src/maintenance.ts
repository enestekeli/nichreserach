import { and, eq, inArray, isNotNull, lt, ne, notInArray, sql } from 'drizzle-orm';
import type { Db } from './client.js';
import { channels, observations, videos } from './schema.js';

const DAY = 86_400_000;

/**
 * VERİ SİLİNMEZ.
 *
 * Bu araçta saklama maliyeti pratikte sıfır: bir gözlem satırı ~200 bayt, yılda
 * yüz binlerce satır bile birkaç yüz megabayt eder. Buna karşılık silinen veri
 * geri gelmez ve asıl değeri sonradan ortaya çıkar:
 *
 *   "Eşiği 3'e düşürseydim geçen ay hangi videolar gelirdi?"
 *   "Bu kanalı üç ay önce neden elemişim?"
 *   "Hangi tohum terimi daha çok hit üretiyor?"
 *
 * Bu soruların hepsi ancak elenen videoların metrikleriyle birlikte saklanmasıyla
 * cevaplanabilir. Bu yüzden otomatik budama KAPALI; aşağıdaki fonksiyon yalnızca
 * kullanıcı açıkça isterse (ileride bir "arşivi temizle" komutuyla) çağrılır.
 */
export const AUTO_PRUNE_ENABLED = false;

/** Bakım günde bir çalışır; ama varsayılan olarak yalnızca indeks optimizasyonu yapar. */
export const MAINTENANCE_INTERVAL_MS = DAY;
export const KV_MAINTENANCE_LAST_RUN = 'maintenance_last_run';

export interface PruneOptions {
  /** Bu yaştan eski elemeler silinir. null = silme. */
  observationRetentionMs?: number | null;
  /** Bu yaştan eski, hiçbir videoya bağlı olmayan kanal önbelleği silinir. */
  channelRetentionMs?: number | null;
}

export interface MaintenanceReport {
  observationsDeleted: number;
  channelsDeleted: number;
  optimized: boolean;
}

/**
 * Rutin bakım. Varsayılan davranış: hiçbir şey silmez, yalnızca SQLite'ın sorgu
 * planlayıcısını tazeler.
 */
export function runMaintenance(db: Db, _now: number): MaintenanceReport {
  db.run(sql`PRAGMA optimize`);
  return { observationsDeleted: 0, channelsDeleted: 0, optimized: true };
}

/**
 * Açık istek üzerine arşiv budama.
 *
 * Yalnızca kullanıcı veritabanını küçültmek istediğinde çağrılır. Yakalanan
 * videolar (`videos`) ve kara listeye alınmış kanallar HİÇBİR koşulda silinmez:
 * ilki kullanıcının kararını, ikincisi bedava eleme kabiliyetini taşır.
 */
export function pruneArchive(db: Db, now: number, options: PruneOptions = {}): MaintenanceReport {
  const observationRetentionMs = options.observationRetentionMs ?? null;
  const channelRetentionMs = options.channelRetentionMs ?? null;

  let observationsDeleted = 0;
  if (observationRetentionMs !== null) {
    observationsDeleted = db
      .delete(observations)
      .where(
        and(
          lt(observations.createdAt, now - observationRetentionMs),
          ne(observations.verdict, 'caught'),
        ),
      )
      .run().changes;
  }

  let channelsDeleted = 0;
  if (channelRetentionMs !== null) {
    const referenced = db.select({ channelId: videos.channelId }).from(videos);
    channelsDeleted = db
      .delete(channels)
      .where(
        and(
          lt(channels.updatedAt, now - channelRetentionMs),
          // Kalıcı negatif kararlar bedava eleme kabiliyeti taşır; silinmez.
          notInArray(channels.verdict, ['blocklisted', 'user_blocked', 'indic']),
          notInArray(channels.channelId, referenced),
        ),
      )
      .run().changes;
  }

  db.run(sql`PRAGMA optimize`);
  return { observationsDeleted, channelsDeleted, optimized: true };
}

/**
 * BAYAT anlık görüntüleri boşaltır — silme değil, ölü ağırlık atma.
 *
 * `channels.uploads_json` veritabanının en büyük kalemi (canlı ölçümde 108
 * MB'ın 55 MB'ı) ve içeriğinin çoğu ARTIK KULLANILMIYOR: anlık görüntü 6
 * saatte bayatlıyor, bayat olan asla okunmuyor, yeniden çekiliyor. Yani bu
 * baytlar hiçbir karara girmiyor.
 *
 * Dosyanın "veri silinmez" ilkesiyle çelişmiyor: kalıcı olan ve kararları
 * taşıyan alanlar (`joined_at`, `country`, `verdict`, abone sayısı) DOKUNULMADAN
 * kalıyor. Atılan tek şey, bir sonraki istekte zaten yenisi gelecek olan
 * geçici liste.
 *
 * Yine de otomatik DEĞİL: kullanıcı açıkça çağırır. Eski listeler araştırma
 * için değerli olabilir ("üç ay önce bu kanalın videoları ne alıyordu?").
 */
export function pruneStaleSnapshots(db: Db, now: number, olderThanMs: number): number {
  return db
    .update(channels)
    .set({ uploadsJson: null })
    .where(
      and(
        lt(channels.snapshotFetchedAt, now - olderThanMs),
        isNotNull(channels.uploadsJson),
        // Havuza kart vermiş kanalların listesi kalsın: kartın makbuzu onlardan
        // okunuyor ve kullanıcı sonradan "bu kanal neden geldi?" diye sorabilir.
        notInArray(channels.channelId, db.select({ channelId: videos.channelId }).from(videos)),
      ),
    )
    .run().changes;
}

export interface DedupeReport {
  channelsAffected: number;
  cardsDiscarded: number;
}

/**
 * Havuzdaki KOPYA kanal kartlarını temizler — kanal başına en iyisi kalır.
 *
 * "Kanal başına tek kart" kuralı bir süre yalnızca tarama İÇİNDE geçerliydi;
 * aynı kanal her turda farklı bir temsilci videoyla yeniden yakalandı ve havuz
 * kopyalarla doldu (bir kanal 12 kart). Kural artık taramalar arasında da
 * geçerli, ama geçmişte birikmiş kopyalar duruyor.
 *
 * Kalan kart, kanalın EN ÇOK İZLENEN videosu: kanalı en iyi temsil eden ve
 * zaten temsilci seçiminin aradığı kart. Eşitlikte en yeni yakalama kalır.
 *
 * Silme değil DURUM değişikliği — satır kalıyor, böylece o video bir daha
 * havuza girmiyor. Yalnızca `pooled` ve `score_type='channel'` kartlara
 * dokunuyor: video avında aynı kanaldan birden çok kart MEŞRU (her birinin
 * kendi çarpanı var), ve dışa aktarılmış kartlar kullanıcının kararıdır.
 */
export function dedupePooledChannels(db: Db, now: number): DedupeReport {
  const rows = db
    .select({
      videoId: videos.videoId,
      channelId: videos.channelId,
      views: videos.views,
      caughtAt: videos.caughtAt,
    })
    .from(videos)
    .where(and(eq(videos.status, 'pooled'), eq(videos.scoreType, 'channel')))
    .all();

  const best = new Map<string, { videoId: string; views: number; caughtAt: number }>();
  for (const row of rows) {
    const current = best.get(row.channelId);
    if (
      current === undefined ||
      row.views > current.views ||
      (row.views === current.views && row.caughtAt > current.caughtAt)
    ) {
      best.set(row.channelId, row);
    }
  }

  const keep = new Set([...best.values()].map((row) => row.videoId));
  const duplicates = rows.filter((row) => !keep.has(row.videoId));
  const doomed = duplicates.map((row) => row.videoId);
  if (doomed.length === 0) return { channelsAffected: 0, cardsDiscarded: 0 };

  const cardsDiscarded = db.transaction((tx) => {
    let changed = 0;
    for (let offset = 0; offset < doomed.length; offset += 500) {
      changed += tx
        .update(videos)
        .set({ status: 'discarded', statusChangedAt: now })
        .where(
          and(
            inArray(videos.videoId, doomed.slice(offset, offset + 500)),
            eq(videos.status, 'pooled'),
            eq(videos.scoreType, 'channel'),
          ),
        )
        .run().changes;
    }
    return changed;
  });

  return {
    channelsAffected: new Set(duplicates.map((row) => row.channelId)).size,
    cardsDiscarded,
  };
}

export function shouldRunMaintenance(lastRun: string | null, now: number): boolean {
  if (lastRun === null) return true;
  const timestamp = Number.parseInt(lastRun, 10);
  if (!Number.isFinite(timestamp)) return true;
  return now - timestamp >= MAINTENANCE_INTERVAL_MS;
}
