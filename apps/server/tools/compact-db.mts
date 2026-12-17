/**
 * Veritabanını sıkıştırır — bayat anlık görüntüleri boşaltıp VACUUM çalıştırır.
 *
 * Neden gerekli: `channels.uploads_json` dosyanın en büyük kalemi (canlı
 * ölçümde 108 MB'ın 55 MB'ı) ve içeriğinin çoğu ölü ağırlık. Anlık görüntü 6
 * saatte bayatlıyor; bayat olan asla okunmuyor, yeniden çekiliyor.
 *
 * Ne SİLİNMEZ: yakalanan kartlar, kanal verdiktleri, kuruluş tarihleri,
 * ülkeler, gözlemler ve havuza kart vermiş kanalların yükleme listeleri. Yani
 * hiçbir karar kabiliyeti ve hiçbir makbuz kaybolmuyor.
 *
 * Kullanım:
 *   npx tsx apps/server/tools/compact-db.mts            # 6 saatten eski (TTL)
 *   npx tsx apps/server/tools/compact-db.mts 168        # 7 günden eski
 *
 * SUNUCU KAPALIYKEN çalıştırın: VACUUM tabloyu yeniden yazıyor ve açık bir
 * yazar varsa kilitlenir.
 */
import { statSync } from 'node:fs';
import { createStorage, pruneStaleSnapshots } from '@hype/db';

const DB_PATH = process.env.HYPE_DB ?? 'data/hype.db';
const hours = Number.parseFloat(process.argv[2] ?? '6');
if (!Number.isFinite(hours) || hours <= 0) {
  console.error('Saat değeri pozitif bir sayı olmalı.');
  process.exit(1);
}

const mb = (bytes: number): string => `${(bytes / 1_048_576).toFixed(1)} MB`;
const sizeBefore = statSync(DB_PATH).size;

const storage = createStorage({ path: DB_PATH, appVersion: 'compact-db', mode: 'maintenance' });
try {
  const active = storage.handle.raw
    .prepare("select 1 from runs where status in ('running','paused','cooldown') limit 1")
    .get();
  if (active) throw new Error('Aktif tarama var; sunucuyu kapatın.');
  const cleared = pruneStaleSnapshots(storage.handle.db, Date.now(), hours * 3_600_000);
  console.log(`${hours} saatten eski anlık görüntü boşaltıldı (etkilenen: ${cleared} kanal)`);

  // VACUUM dosyayı gerçekten küçültür; sadece UPDATE yapmak boş sayfaları
  // dosyada bırakır. better-sqlite3'ün ham tutamacından çalıştırılıyor.
  storage.handle.raw.exec('VACUUM');
} finally {
  storage.close();
}

const sizeAfter = statSync(DB_PATH).size;
console.log(
  `boyut: ${mb(sizeBefore)} → ${mb(sizeAfter)} (${mb(sizeBefore - sizeAfter)} kazanıldı)`,
);
