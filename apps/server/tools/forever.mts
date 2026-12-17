/**
 * Sürekli tarama gözcüsü.
 *
 * Motor bir taramayı bitirince (1000 video ya da bütçe) duruyor ve elle yeniden
 * başlatılmayı bekliyordu. Oysa kanal avında verim ZAMANLA geliyor: bir tarama
 * 3-5 kart çıkarıyor, günde on tarama otuz kart demek. Bu gözcü o boşluğu
 * kapatıyor — sunucu boşa düştüğü an yeni tarama açıyor.
 *
 * Hız sınırını KENDİSİ yönetmiyor, bilerek: motorun içinde zaten semantik bir
 * kısıtlama sezici ve 15-45 dakikalık mola var, ve o mola yeniden başlatmayla
 * sıfırlanmıyor. Gözcünün tek işi "motor boştaysa ve mola bitmişse yeni tarama
 * başlat" — mola sürerken beklemek, molayı kısaltmaya çalışmaktan iyidir.
 *
 * Kullanım:
 *   npx tsx apps/server/tools/forever.mts            # varsayılan config
 *   HYPE_PAUSE_MIN=10 npx tsx apps/server/tools/forever.mts
 *
 * Ctrl+C ile durur; süren taramayı ÖLDÜRMEZ, yalnızca yenisini açmayı bırakır.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openExistingDatabase, openReadOnlyDatabase, pruneStaleSnapshots } from '@hype/db';
import { type CrawlConfig, CrawlConfigSchema } from '@hype/shared';
import { trackingPauseMinutes } from '../src/tracking-policy.js';
import { chooseDiscoveryConfig } from './discovery-profile.mjs';

const BASE = process.env.HYPE_URL ?? 'http://127.0.0.1:5178';
/** İki tarama arası nefes payı (dakika). YouTube'a insan gibi görünmenin ucuz kısmı. */
const PAUSE_MIN = Number.parseFloat(process.env.HYPE_PAUSE_MIN ?? '3');
const DISCOVERY_BUDGET = Number.parseInt(process.env.HYPE_DISCOVERY_BUDGET ?? '4000', 10);
/** Sunucu durumunun ne sıklıkla yoklanacağı (saniye). */
const POLL_SEC = 30;
/**
 * Kaç turda bir veritabanı sıkıştırılsın? 0 = hiç.
 *
 * Bayat anlık görüntüler hızlı birikiyor: canlı ölçümde 13 saatte 48 MB'dan
 * 152 MB'a çıktı. Tek seferlik temizlik bu yüzden yetmiyor, düzenli olmalı.
 * Mola anında yapılıyor — tarama sürerken VACUUM tabloyu kilitlerdi.
 */
const COMPACT_EVERY_RUNS = Number.parseInt(process.env.HYPE_COMPACT_EVERY ?? '8', 10);
/** Sunucuya ulaşılamazsa bekleme buradan başlar ve katlanarak artar (saniye). */
const BACKOFF_START_SEC = 15;
const BACKOFF_MAX_SEC = 600;
/**
 * Sunucuyla AYNI çözümleme: depo kökü. Önceden göreli `data/hype.db` idi ve
 * gözcü başka bir dizinden başlatılınca bakım sessizce boş bir veritabanında
 * çalışıyordu.
 */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DB_PATH = process.env.HYPE_DB ?? resolve(REPO_ROOT, 'data/hype.db');
/**
 * Bir turda okunamayan kart oranı bunu aşarsa UYARI basılır.
 *
 * YouTube 27 Ağustos gecesi öneri rafının kart biçimini değiştirdi ve
 * ayrıştırıcı sessizce kırıldı: okunamayan oran %1’den %57’ye fırladı,
 * yakalama 12’den 0’a düştü ve bu 9 saat boyunca fark edilmedi. Sayaç
 * zaten vardı (`unparseable_metrics`), eksik olan onu izleyen gözdü.
 *
 * %20 eşiği sağlıklı gürültünün (canlı ölçümde %0.2) çok üstünde ama
 * gerçek bir kırılmanın (%57) çok altında.
 */
const UNPARSEABLE_ALARM = Number.parseFloat(process.env.HYPE_UNPARSEABLE_ALARM ?? '0.20');

interface Health {
  ok: boolean;
  enginePhase: string;
  activeRunId: string | null;
  resumable: string | null;
  latestRunStatus: string | null;
  cooldownUntil: number | null;
  readyForRun: boolean;
  trackingPressure?: { duePriority: number; overdue24h: number } | null;
  governor: { lastHourTotal: number; lastHourClassB: number; tokens: number };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function stamp(): string {
  return new Date().toLocaleTimeString('tr-TR');
}

function log(message: string): void {
  console.log(`[${stamp()}] ${message}`);
}

async function health(): Promise<Health> {
  const response = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`sağlık isteği ${response.status}`);
  const state = (await response.json()) as Health;
  if (state.ok !== true) throw new Error('Sunucu sağlıklı değil');
  return state;
}

async function resumeInterrupted(runId: string): Promise<void> {
  const response = await fetch(`${BASE}/api/runs/${encodeURIComponent(runId)}/resume`, {
    method: 'POST',
    headers: { 'x-hype-local-command': '1' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Tarama devam edemedi: ${response.status}`);
}

async function startRun(): Promise<string> {
  const defaults = CrawlConfigSchema.parse(
    await (
      await fetch(`${BASE}/api/config/defaults`, { signal: AbortSignal.timeout(10_000) })
    ).json(),
  );
  const handle = openReadOnlyDatabase(DB_PATH);
  let config: CrawlConfig;
  try {
    config = handle.raw.transaction(() =>
      chooseDiscoveryConfig(handle.raw, defaults, DISCOVERY_BUDGET),
    )();
  } finally {
    handle.close();
  }
  log(
    `keşif: ${config.discoveryProfile} / ${config.crawlLanguages?.[0]} / ${config.seedQueries.join(' | ')}`,
  );
  const response = await fetch(`${BASE}/api/runs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hype-local-command': '1' },
    body: JSON.stringify({ config }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok)
    throw new Error(`tarama başlatılamadı: ${response.status} ${await response.text()}`);
  const { runId } = (await response.json()) as { runId: string };
  return runId;
}

/**
 * Bayat anlık görüntüleri boşaltır. VACUUM YAPMAZ: dosyayı küçültmek için
 * tabloyu yeniden yazmak gerekiyor ve sunucu açıkken bu kilitlenir. Boşalan
 * sayfalar SQLite'ın serbest listesine geçiyor, yani dosya büyümeyi durduruyor;
 * gerçekten küçültmek için sunucu kapalıyken `compact-db` çalıştırılır.
 */
/**
 * Biten turun sağlığını denetler. Tek baktığı şey ayrıştırıcı: diğer
 * sayaçların (429, boş feed) zaten motor içinde bir karşılığı var, ama
 * okunamayan kart hiçbir alarma bağlı değildi.
 */
async function auditRun(runId: string): Promise<void> {
  try {
    const response = await fetch(`${BASE}/api/runs/${runId}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return;
    const run = (await response.json()) as {
      stats?: { scanned?: number; matched?: number; rejects?: Record<string, number> };
    };
    const scanned = run.stats?.scanned ?? 0;
    if (scanned < 200) return;
    const unparseable = run.stats?.rejects?.unparseable_metrics ?? 0;
    const ratio = unparseable / scanned;
    if (ratio >= UNPARSEABLE_ALARM) {
      log(
        `!! UYARI: kartların %${Math.round(ratio * 100)}’i okunamadı ` +
          `(${unparseable}/${scanned}). Ayrıştırıcı YouTube’un yeni kart ` +
          `biçimine takılmış olabilir; eşleşme ${run.stats?.matched ?? 0}.`,
      );
    }
  } catch {
    // Denetim en iyi çabadır; başarısızlığı taramayı durdurmamalı.
  }
}

/*
 * Yalnızca ham bağlantı açılır, `createStorage` DEĞİL: o, sunucunun canlı
 * veritabanında `markInterrupted()` çalıştırıyor (o an panelden başlatılmış bir
 * tarama "kesildi" işaretleniyordu), presetleri yeniden ekliyor ve kapanmış
 * bağlantıda arka plan bakımı tetikliyordu.
 */
function compact(): void {
  let handle: ReturnType<typeof openExistingDatabase> | null = null;
  try {
    handle = openExistingDatabase(DB_PATH);
    const cleared = pruneStaleSnapshots(handle.db, Date.now(), 6 * 3_600_000);
    log(`bakım: ${cleared} kanalın bayat anlık görüntüsü boşaltıldı`);
  } catch (error) {
    log(`bakım atlandı: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    handle?.close();
  }
}

let backoffSec = BACKOFF_START_SEC;
let started = 0;
let lastRunId: string | null = null;
let lastPhase = '';
let lastProgressLog = 0;
let lastAuditedRunId: string | null = null;
let lastCompactedAt = 0;
let pauseCompleted = false;

log(`Gözcü başladı — ${BASE}, taramalar arası ${PAUSE_MIN} dk mola.`);

for (;;) {
  try {
    const state = await health();
    if (state.activeRunId !== null) {
      pauseCompleted = false;
      backoffSec = BACKOFF_START_SEC;
      const now = Date.now();
      if (
        state.activeRunId !== lastRunId ||
        state.enginePhase !== lastPhase ||
        now - lastProgressLog >= 300_000
      ) {
        lastRunId = state.activeRunId;
        lastPhase = state.enginePhase;
        lastProgressLog = now;
        log(
          state.enginePhase === 'paused'
            ? `tarama duraklatıldı: ${state.activeRunId} — devam veya durdur komutu bekleniyor`
            : `tarama sürüyor: ${state.activeRunId} (${state.enginePhase})`,
        );
      }
      await sleep(POLL_SEC * 1000);
      continue;
    }

    /*
     * `cooldown` motorun KENDİ molası (kısıtlama sezildi) ve yeniden
     * başlatmayla sıfırlanmıyor. Burada yeni tarama açmak molanın amacını
     * bozardı. `stopping` da geçici bir durum — kapanmasını bekliyoruz.
     */
    if (state.enginePhase === 'cooldown' || state.enginePhase === 'stopping') {
      log(
        state.enginePhase === 'cooldown'
          ? 'motor molada (kısıtlama sezildi) — bekleniyor'
          : 'önceki tarama kapanıyor — bekleniyor',
      );
      await sleep(POLL_SEC * 1000);
      continue;
    }

    if (lastRunId !== null && lastRunId !== lastAuditedRunId) {
      await auditRun(lastRunId);
      lastAuditedRunId = lastRunId;
    }

    if (!state.readyForRun || state.cooldownUntil !== null) {
      await sleep(POLL_SEC * 1000);
      continue;
    }
    if (state.latestRunStatus === 'failed') {
      log('Son tarama hata ile bitti; otomatik yeni tarama durduruldu. Elle kontrol gerekli.');
      await sleep(300_000);
      continue;
    }

    // Bakım MOLA ANINDA: tarama sürerken yazmak kilitlenme riski.
    if (COMPACT_EVERY_RUNS > 0 && started > lastCompactedAt && started % COMPACT_EVERY_RUNS === 0) {
      compact();
      lastCompactedAt = started;
    }

    if (
      !pauseCompleted &&
      PAUSE_MIN > 0 &&
      (started > 0 || process.env.HYPE_TRACKING_ENABLED === '1')
    ) {
      const minutes = trackingPauseMinutes(PAUSE_MIN, state.trackingPressure);
      log(`${minutes} dk nefes molası`);
      await sleep(minutes * 60_000);
      pauseCompleted = true;
    }

    // The idle state observed before a long pause can be stale.
    const ready = await health();
    if (!ready.readyForRun || ready.cooldownUntil !== null || ready.latestRunStatus === 'failed') {
      backoffSec = BACKOFF_START_SEC;
      await sleep(POLL_SEC * 1000);
      continue;
    }

    if (ready.resumable && process.env.HYPE_AUTO_RESUME !== '0') {
      await resumeInterrupted(ready.resumable);
      pauseCompleted = false;
      backoffSec = BACKOFF_START_SEC;
      lastRunId = ready.resumable;
      log(`kesilen tarama devam ettirildi: ${lastRunId}`);
      await sleep(POLL_SEC * 1000);
      continue;
    }

    const runId = await startRun();
    pauseCompleted = false;
    backoffSec = BACKOFF_START_SEC;
    started += 1;
    lastRunId = runId;
    log(`yeni tarama başlatıldı: ${runId} (toplam ${started})`);
    await sleep(POLL_SEC * 1000);
  } catch (error) {
    /*
     * Sunucu yeniden başlıyor olabilir (tsx watch) ya da makine uykuya
     * girmiştir. Katlanan bekleme, kapalı bir sunucuyu saniyede bir
     * dövmemizi engelliyor.
     */
    log(
      `hata: ${error instanceof Error ? error.message : String(error)} — ${backoffSec} sn sonra tekrar`,
    );
    await sleep(backoffSec * 1000);
    backoffSec = Math.min(backoffSec * 2, BACKOFF_MAX_SEC);
  }
}
