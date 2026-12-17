/**
 * Havuzdaki kopya kanal kartlarını temizler — kanal başına en iyisi kalır.
 *
 * "Kanal başına tek kart" kuralı bir süre yalnızca tarama içinde geçerliydi ve
 * aynı kanal her turda farklı bir temsilci videoyla yeniden yakalandı. Kural
 * artık taramalar arasında da geçerli, ama geçmişte birikmiş kopyalar duruyor;
 * bu araç onları tek seferde toparlıyor.
 *
 * Kalan kart kanalın EN ÇOK İZLENEN videosu. Kopyalar silinmiyor, `discarded`
 * durumuna geçiyor — satır kalıyor ki o video bir daha havuza girmesin.
 *
 * Kullanım:
 *   npx tsx apps/server/tools/dedupe-pool.mts --dry    # yalnızca rapor
 *   npx tsx apps/server/tools/dedupe-pool.mts          # uygula
 *
 * Panel açıksa uyguladıktan sonra sayfayı yenileyin: kartlar sunucudan değil
 * canlı akıştan geldiği için ekran kendiliğinden güncellenmez.
 */
import { createStorage, dedupePooledChannels } from '@hype/db';

const DB_PATH = process.env.HYPE_DB ?? 'data/hype.db';
const dryRun = process.argv.includes('--dry');

const storage = createStorage({
  path: DB_PATH,
  appVersion: 'dedupe-pool',
  mode: dryRun ? 'readonly' : 'maintenance',
});
const raw = storage.handle.raw;

const before = raw
  .prepare(
    `select channel_name as kanal, count(*) as kart
       from videos
      where status = 'pooled' and score_type = 'channel'
      group by channel_id having kart > 1
      order by kart desc`,
  )
  .all() as { kanal: string | null; kart: number }[];

if (before.length === 0) {
  console.log('Kopya kart yok.');
  storage.close();
  process.exit(0);
}

console.log(`${before.length} kanalda kopya kart var:`);
for (const row of before.slice(0, 15)) {
  console.log(`  ${String(row.kanal ?? '—').padEnd(32)} ${row.kart} kart`);
}
if (before.length > 15) console.log(`  … ve ${before.length - 15} kanal daha`);

if (dryRun) {
  const total = before.reduce((sum, row) => sum + row.kart - 1, 0);
  console.log(`\n[--dry] Uygulanırsa ${total} kart çöpe atılacak, ${before.length} kart kalacak.`);
  storage.close();
  process.exit(0);
}

const report = dedupePooledChannels(storage.handle.db, Date.now());
console.log(
  `\n${report.channelsAffected} kanalda ${report.cardsDiscarded} kopya kart çöpe atıldı.`,
);
console.log('Panel açıksa sayfayı yenileyin.');
storage.close();
