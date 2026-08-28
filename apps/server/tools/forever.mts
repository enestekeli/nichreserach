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
const BASE = process.env.HYPE_URL ?? 'http://127.0.0.1:5178';
/** İki tarama arası nefes payı (dakika). YouTube'a insan gibi görünmenin ucuz kısmı. */
const PAUSE_MIN = Number.parseFloat(process.env.HYPE_PAUSE_MIN ?? '3');
/** Sunucu durumunun ne sıklıkla yoklanacağı (saniye). */
const POLL_SEC = 30;
/** Sunucuya ulaşılamazsa bekleme buradan başlar ve katlanarak artar (saniye). */
const BACKOFF_START_SEC = 15;
const BACKOFF_MAX_SEC = 600;

interface Health {
  ok: boolean;
  enginePhase: string;
  activeRunId: string | null;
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
  return (await response.json()) as Health;
}

async function startRun(): Promise<string> {
  const defaults = await (
    await fetch(`${BASE}/api/config/defaults`, { signal: AbortSignal.timeout(10_000) })
  ).json();
  const response = await fetch(`${BASE}/api/runs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ config: defaults }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok)
    throw new Error(`tarama başlatılamadı: ${response.status} ${await response.text()}`);
  const { runId } = (await response.json()) as { runId: string };
  return runId;
}

let backoffSec = BACKOFF_START_SEC;
let started = 0;
let lastRunId: string | null = null;

log(`Gözcü başladı — ${BASE}, taramalar arası ${PAUSE_MIN} dk mola.`);

for (;;) {
  try {
    const state = await health();
    backoffSec = BACKOFF_START_SEC; // sunucuya ulaşıldı

    if (state.activeRunId !== null) {
      if (state.activeRunId !== lastRunId) {
        lastRunId = state.activeRunId;
        log(`tarama sürüyor: ${state.activeRunId} (${state.enginePhase})`);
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

    if (PAUSE_MIN > 0 && started > 0) {
      log(`${PAUSE_MIN} dk nefes molası`);
      await sleep(PAUSE_MIN * 60_000);
    }

    const runId = await startRun();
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
