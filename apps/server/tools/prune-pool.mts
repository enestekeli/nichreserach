/**
 * Havuzu BUGÜNÜN filtreleriyle yeniden süzer.
 *
 * Filtreler zamanla değişiyor (haber terimleri, film/dizi türü, yürüyüş dili)
 * ama havuzdaki eski kartlar o değişikliklerden habersiz duruyor: kullanıcı
 * "bunları istemiyorum" dedikten sonra bile ekranda kalıyorlar.
 *
 * Bu araç elle liste yazmıyor — aynı saf kapıları (`checkTopic`,
 * `checkLanguage`) geçmişe uyguluyor. Yani havuz her zaman "şu anki ayarlarla
 * bu tarama yapılsaydı ne kalırdı" sorusunun cevabına yaklaşıyor.
 *
 * Silme değil DURUM değişikliği: satır kalıyor ki o video bir daha havuza
 * girmesin, ve `restore` ile geri alınabilsin.
 *
 * Kullanım:
 *   npx tsx apps/server/tools/prune-pool.mts --dry   # yalnızca rapor
 *   npx tsx apps/server/tools/prune-pool.mts         # uygula
 */
import { checkTopic, detectCardLanguage } from '@hype/core';
import { createStorage } from '@hype/db';
import { CHANNEL_RADAR_DEFAULT_CONFIG } from '@hype/shared';

const DB_PATH = process.env.HYPE_DB ?? 'data/hype.db';
const dryRun = process.argv.includes('--dry');
/*
 * Hangi diller atılacak — VARSAYILAN DAR.
 *
 * Yürüyüş dili filtresini geçmişe körlemesine uygulamak, kullanıcının hiç
 * şikâyet etmediği bulguları da siler: Almanca kanallar (Planet Urzeit,
 * Krümelkunde) bu taramanın ilk gerçek bulgularıydı. Bu yüzden burada dil
 * listesi AÇIKÇA veriliyor ve varsayılanı yalnızca şikâyet edilen dil.
 *
 *   --languages=hi,ja,zh   ya da   --languages=none
 */
const languageArg = process.argv.find((a) => a.startsWith('--languages='));
const dropLanguages = (languageArg?.split('=')[1] ?? 'hi')
  .split(',')
  .map((code) => code.trim().toLowerCase())
  .filter((code) => code.length > 0 && code !== 'none');
const config = CHANNEL_RADAR_DEFAULT_CONFIG;

const storage = createStorage({
  path: DB_PATH,
  appVersion: 'prune-pool',
  mode: dryRun ? 'readonly' : 'maintenance',
});
const rows = storage.handle.raw
  .prepare(
    `select video_id as videoId, title, channel_name as channelName
       from videos where status = 'pooled'`,
  )
  .all() as { videoId: string; title: string; channelName: string | null }[];

interface Doomed {
  videoId: string;
  kanal: string;
  sebep: string;
}

const doomed: Doomed[] = [];
for (const row of rows) {
  const topic = checkTopic(row.title, row.channelName, [], config.topicExcludeTerms);
  if (topic.verdict === 'excluded') {
    doomed.push({
      videoId: row.videoId,
      kanal: row.channelName ?? '—',
      sebep: `yasak terim: ${topic.excludedTerm}`,
    });
    continue;
  }
  const language = detectCardLanguage(row.title, row.channelName);
  if (language !== null && dropLanguages.includes(language)) {
    doomed.push({ videoId: row.videoId, kanal: row.channelName ?? '—', sebep: `dil: ${language}` });
  }
}

console.log(`havuzda ${rows.length} kart · bugünün filtreleriyle ${doomed.length} tanesi elenir\n`);
for (const item of doomed) {
  console.log(`  ${item.kanal.slice(0, 34).padEnd(36)} ${item.sebep}`);
}

if (dryRun) {
  console.log('\n[--dry] Hiçbir şey değiştirilmedi.');
} else {
  for (const item of doomed) storage.videos.setStatus(item.videoId, 'discarded');
  console.log(`\n${doomed.length} kart çöpe atıldı. Panel açıksa sayfayı yenileyin.`);
}
storage.close();
