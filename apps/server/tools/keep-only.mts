/**
 * Havuzu bir BEĞENİ LİSTESİNE indirger: listedekiler kalır, kalanı çöpe gider.
 *
 * Filtreler "istemediğim tür" sorusunu cevaplıyor; bu araç ters yönden çalışır:
 * kullanıcı beğendiği kanalların bağlantılarını verir, havuz onlara indirgenir.
 * Otomatik ölçütlerin yakalayamadığı zevk kararları için tek dürüst yol bu.
 *
 * EŞLEŞTİRME. `channels.handle` kolonu hiç doldurulmuyor (11 binden fazla
 * kanalın hiçbirinde yok), o yüzden `@handle` bağlantıları kanal ADIYLA
 * eşleştiriliyor: küçük harfe indirgenip harf/rakam dışı her şey atılıyor ve
 * YouTube'un ayrıştırma eki (`-b`, `-t8l`) siliniyor. `/channel/UC...`
 * bağlantıları doğrudan kimlikle eşleşir, yani kesin olan yol odur.
 *
 * Eşleşmeyen bağlantılar SESSİZCE yutulmaz: ekrana yazılır. Yanlış eşleşme
 * riski, sessiz kayıptan daha az zararlı değil.
 *
 * Kullanım:
 *   npx tsx apps/server/tools/keep-only.mts liste.txt --dry
 *   npx tsx apps/server/tools/keep-only.mts liste.txt
 */
import { readFileSync } from 'node:fs';
import { createStorage } from '@hype/db';

const file = process.argv[2];
if (file === undefined || file.startsWith('--')) {
  console.error('Kullanım: keep-only.mts <bağlantı-dosyası> [--dry]');
  process.exit(1);
}
const dryRun = process.argv.includes('--dry');
const DB_PATH = process.env.HYPE_DB ?? 'data/hype.db';

const normalize = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]/g, '');
/** YouTube handle'larına eklediği ayırt edici son ek adda bulunmaz. */
const handleKey = (handle: string): string => normalize(handle.replace(/-[a-z0-9]{1,5}$/i, ''));

const ids = new Set<string>();
const handles: string[] = [];
for (const line of readFileSync(file, 'utf8').split('\n')) {
  const byId = line.match(/\/channel\/(UC[\w-]+)/);
  if (byId?.[1] !== undefined) {
    ids.add(byId[1]);
    continue;
  }
  const byHandle = line.match(/\/@([^/\s?]+)/);
  if (byHandle?.[1] !== undefined) handles.push(byHandle[1]);
}

const storage = createStorage({
  path: DB_PATH,
  appVersion: 'keep-only',
  mode: dryRun ? 'readonly' : 'maintenance',
});
const channels = storage.handle.raw
  .prepare("select channel_id as id, name from channels where name != ''")
  .all() as { id: string; name: string }[];
const indexed = channels.map((row) => ({ ...row, key: normalize(row.name) }));

const keep = new Map<string, string>();
const missing: string[] = [];
for (const id of ids) {
  const row = indexed.find((c) => c.id === id);
  if (row === undefined) missing.push(`channel/${id}`);
  else keep.set(row.id, row.name);
}
for (const handle of handles) {
  const key = handleKey(handle);
  const row =
    indexed.find((c) => c.key === key) ??
    indexed.find((c) => c.key.length > 4 && (c.key.includes(key) || key.includes(c.key)));
  if (row === undefined) missing.push(`@${handle}`);
  else keep.set(row.id, row.name);
}

const pooled = storage.handle.raw
  .prepare(
    "select video_id as videoId, channel_id as channelId, channel_name as channelName from videos where status = 'pooled'",
  )
  .all() as { videoId: string; channelId: string; channelName: string | null }[];
const doomed = pooled.filter((row) => !keep.has(row.channelId));

console.log(`liste: ${ids.size + handles.length} bağlantı · eşleşen ${keep.size} kanal`);
if (missing.length > 0) {
  console.log(`\nEŞLEŞMEYEN ${missing.length} bağlantı (veritabanında yok):`);
  for (const item of missing) console.log(`  ✗ ${item}`);
}
console.log(
  `\nhavuz: ${pooled.length} kart · kalacak ${pooled.length - doomed.length} · atılacak ${doomed.length}`,
);

if (dryRun) {
  console.log('\n[--dry] Hiçbir şey değiştirilmedi.');
} else {
  for (const row of doomed) storage.videos.setStatus(row.videoId, 'discarded');
  console.log(`\n${doomed.length} kart çöpe atıldı. Panel açıksa sayfayı yenileyin.`);
}
storage.close();
