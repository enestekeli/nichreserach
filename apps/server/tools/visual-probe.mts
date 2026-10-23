/**
 * GÖRSEL TİPİ ÖLÇÜMÜ — revizyon 2026-10-24, madde 1.
 *
 * Neden: sınıflandırma yalnızca başlıklara bakıyordu ve "sabit illüstrasyona
 * uygun" denen kanalların bir kısmı (Rome Unscrolled, Deep Past) aslında video
 * kullanıyordu. Üretilebilirlik puanı GÖRÜNTÜDEN gelmeli.
 *
 * Yöntem: kanalın en çok izlenen 2 uzun videosu için `/player` yanıtındaki
 * storyboard (playerStoryboardSpecRenderer) — tek istekle onlarca küçük kare.
 * Videonun %20 / %50 / %80 noktalarından 6'şar ARDIŞIK kare alınır:
 *   - medyan_fark: ardışık kareler arası ortalama mutlak piksel farkı (0-255,
 *     gri, 32x18'e küçültülmüş). Sabit görsel + yavaş yakınlaşma = düşük.
 *   - kesme_orani: farkı KESME_ESIGI'ni aşan çiftlerin oranı. Gerçek çekim /
 *     video = sık kesme ve hareket.
 *   - kontak tabaka: 4x4 PNG (her videodan iki pencerenin ilk 4 karesi) —
 *     karar Claude'un, bu tabakaya bakarak. Otomatik ölçü yalnızca ipucu.
 *
 * İstek: kanal başına en fazla 2 `/player` (pahalı sınıf) + storyboard
 * görselleri (i.ytimg.com, InnerTube değil; yine de yavaş çekiliyor). Tarayıcı
 * (gözcü) çalışırken DEĞİL, duraklatılmışken çalıştırın — ayrı bir hız
 * yöneticisi kullanıyor.
 *
 * Kullanım:
 *   npx tsx apps/server/tools/visual-probe.mts <hedef.json>
 *   hedef.json: [{ "id": "UC...", "ad": "..." }, ...]
 * Çıktı: exports/gorsel/olcum.json + exports/gorsel/<kanal>.png
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type KvRepo, systemClock, systemRng, systemSleeper } from '@hype/core';
import { openDatabase } from '@hype/db';
import { createInnertubeAdapter } from '@hype/innertube';
import { type RawVideoCard, RawVideoCardSchema } from '@hype/shared';
import sharp from 'sharp';
import { z } from 'zod';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DB_PATH = process.env.HYPE_DB ?? resolve(REPO_ROOT, 'data/hype.db');
const OUT_DIR = resolve(REPO_ROOT, 'exports', 'gorsel');
const RESULT_PATH = resolve(OUT_DIR, 'olcum.json');

const LONG_SEC = 480;
const VIDEOS_PER_CHANNEL = 2;
const WINDOW_POSITIONS = [0.2, 0.5, 0.8];
const WINDOW_LEN = 6;
/** Bu farkın üstü "kesme" sayılır (gri 0-255, 32x18 ortalama mutlak fark). */
const CUT_THRESHOLD = 35;
/**
 * Bunun altı "aynı görsel tutuldu" sayılır (yalnız yakınlaşma/kaydırma).
 *
 * KALİBRASYON (2026-10-24): storyboard kareleri 10 sn arayla geliyor ve sabit
 * görselli kanallar da görseli 10 sn'den sık değiştiriyor — bu yüzden
 * medyan_fark ve kesme_orani sabit görseli videodan AYIRMIYOR (bizim sabit
 * kanal 59 / 0,87; fabrika çekimi 72 / 0,93). Tek dolaylı ipucu bu oran: aynı
 * görselin 10 sn sonra hafif yakınlaşmış hâliyle tekrar görünmesi. Asıl karar
 * kontak tabakadan veriliyor.
 */
const HOLD_THRESHOLD = 15;
const SMALL_W = 32;
const SMALL_H = 18;
const SHEET_COLS = 4;
const SHEET_ROWS = 4;
const IMAGE_DELAY_MS = 400;

interface Target {
  id: string;
  ad: string;
}

interface Board {
  template_url: string;
  thumbnail_width: number;
  thumbnail_height: number;
  thumbnail_count: number;
  columns: number;
  rows: number;
}

interface Rgba {
  width: number;
  height: number;
  data: Uint8Array;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ görüntü

/** Sprite tabakasından tek kareyi keser. */
function crop(sheet: Rgba, x0: number, y0: number, w: number, h: number): Rgba {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const src = ((y0 + y) * sheet.width + x0) * 4;
    out.set(sheet.data.subarray(src, src + w * 4), y * w * 4);
  }
  return { width: w, height: h, data: out };
}

/** Gri ve küçük — fark ölçümü için. */
function shrinkGray(img: Rgba): Float32Array {
  const out = new Float32Array(SMALL_W * SMALL_H);
  for (let y = 0; y < SMALL_H; y += 1) {
    for (let x = 0; x < SMALL_W; x += 1) {
      const sx = Math.floor(((x + 0.5) * img.width) / SMALL_W);
      const sy = Math.floor(((y + 0.5) * img.height) / SMALL_H);
      const i = (sy * img.width + sx) * 4;
      out[y * SMALL_W + x] =
        0.299 * (img.data[i] ?? 0) +
        0.587 * (img.data[i + 1] ?? 0) +
        0.114 * (img.data[i + 2] ?? 0);
    }
  }
  return out;
}

function meanAbsDiff(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return sum / a.length;
}

/** PNG — sharp ile (storyboard WebP olarak geldiği için zaten gerekli). */
async function encodePng(img: Rgba): Promise<Buffer> {
  return sharp(Buffer.from(img.data), {
    raw: { width: img.width, height: img.height, channels: 4 },
  })
    .png()
    .toBuffer();
}

function blit(dst: Rgba, src: Rgba, x0: number, y0: number): void {
  for (let y = 0; y < src.height; y += 1) {
    const s = y * src.width * 4;
    dst.data.set(src.data.subarray(s, s + src.width * 4), ((y0 + y) * dst.width + x0) * 4);
  }
}

// ------------------------------------------------------------------ veri

const UploadsSchema = z.array(RawVideoCardSchema);

function topLongVideos(uploads: RawVideoCard[]): RawVideoCard[] {
  return uploads
    .filter((u) => u.kind === 'video' && (u.durationSec ?? 0) >= LONG_SEC && u.viewsApprox !== null)
    .sort((a, b) => (b.viewsApprox ?? 0) - (a.viewsApprox ?? 0))
    .slice(0, VIDEOS_PER_CHANNEL);
}

function pickBoard(boards: Board[]): Board | null {
  // 160 px civarı en iyi denge: kontak tabaka okunur, kare sayısı yeterli.
  const usable = boards.filter((b) => b.thumbnail_width >= 100 && b.thumbnail_count >= 24);
  return usable.sort((a, b) => b.thumbnail_count - a.thumbnail_count)[0] ?? boards.at(-1) ?? null;
}

// ------------------------------------------------------------------ ana

async function main(): Promise<void> {
  const targetPath = process.argv[2];
  if (targetPath === undefined) throw new Error('kullanım: visual-probe.mts <hedef.json>');
  const targets = JSON.parse(readFileSync(targetPath, 'utf8')) as Target[];
  mkdirSync(OUT_DIR, { recursive: true });

  const results: Record<string, unknown> = existsSync(RESULT_PATH)
    ? (JSON.parse(readFileSync(RESULT_PATH, 'utf8')) as Record<string, unknown>)
    : {};

  const memory = new Map<string, string>();
  const kv: KvRepo = {
    get: async (k) => memory.get(k) ?? null,
    set: async (k, v) => {
      memory.set(k, v);
    },
  };
  const adapter = createInnertubeAdapter({
    kv,
    clock: systemClock,
    sleeper: systemSleeper,
    rng: systemRng,
    // Gözcü duraklatılmışken çalışır; sunucunun baslat ayarıyla aynı tavan.
    governor: { hourlyTotalCap: 2000, hourlyClassBCap: 600 },
  });
  const yt = await adapter.session.get();
  const signal = new AbortController().signal;
  const handle = openDatabase(DB_PATH);
  const uploadsOf = handle.raw.prepare('select uploads_json from channels where channel_id = ?');

  let done = 0;
  for (const target of targets) {
    done += 1;
    if (results[target.id] !== undefined && process.env.YENIDEN !== '1') continue;
    try {
      let uploads: RawVideoCard[] = [];
      const row = uploadsOf.get(target.id) as { uploads_json: string | null } | undefined;
      if (row?.uploads_json) uploads = UploadsSchema.parse(JSON.parse(row.uploads_json));
      if (topLongVideos(uploads).length === 0) {
        // Havuzda olmayan (ör. bizim) kanallar: anlık görüntü bir kez çekilir.
        uploads = (await adapter.gateway.fetchChannelSnapshot(target.id, signal)).recentUploads;
      }
      const videos = topLongVideos(uploads);
      const sheet: Rgba = {
        width: 160 * SHEET_COLS,
        height: 90 * SHEET_ROWS,
        data: new Uint8Array(160 * SHEET_COLS * 90 * SHEET_ROWS * 4),
      };
      const videoReports: unknown[] = [];
      const allDiffs: number[] = [];
      let sheetRow = 0;

      for (const video of videos) {
        // WEB istemcisinin /player yanıtı artık "page needs to be reloaded" ile boş
        // geliyor (ek doğrulama istiyor); ANDROID istemcisi storyboard'ı veriyor.
        const info = await yt.getBasicInfo(video.videoId, { client: 'ANDROID' });
        const boards = (
          (info.storyboards as { boards?: Board[] } | undefined)?.boards ?? []
        ).filter((b) => typeof b.template_url === 'string');
        const board = pickBoard(boards);
        if (board === null) {
          videoReports.push({ id: video.videoId, hata: 'storyboard yok' });
          continue;
        }
        const perSheet = board.columns * board.rows;
        const cache = new Map<number, Rgba>();
        const frameAt = async (index: number): Promise<Rgba> => {
          const m = Math.floor(index / perSheet);
          let img = cache.get(m);
          if (img === undefined) {
            await sleep(IMAGE_DELAY_MS);
            const res = await fetch(board.template_url.replace('$M', String(m)));
            if (!res.ok) throw new Error(`storyboard ${res.status}`);
            // Uzantı .jpg olsa da ytimg storyboard'ı WebP döndürüyor (format imzalı
            // `sqp` parametresinde); Accept başlığı bunu değiştirmiyor.
            const { data, info: meta } = await sharp(Buffer.from(await res.arrayBuffer()))
              .ensureAlpha()
              .raw()
              .toBuffer({ resolveWithObject: true });
            img = { width: meta.width, height: meta.height, data: new Uint8Array(data) };
            cache.set(m, img);
          }
          const pos = index % perSheet;
          const cw = Math.floor(img.width / board.columns);
          const ch = Math.floor(img.height / board.rows);
          return crop(
            img,
            (pos % board.columns) * cw,
            Math.floor(pos / board.columns) * ch,
            cw,
            ch,
          );
        };

        const diffs: number[] = [];
        for (const [w, position] of WINDOW_POSITIONS.entries()) {
          const start = Math.min(
            Math.floor(board.thumbnail_count * position),
            board.thumbnail_count - WINDOW_LEN,
          );
          const frames: Rgba[] = [];
          for (let k = 0; k < WINDOW_LEN; k += 1) frames.push(await frameAt(start + k));
          const small = frames.map(shrinkGray);
          for (let k = 1; k < small.length; k += 1) {
            diffs.push(meanAbsDiff(small[k - 1] as Float32Array, small[k] as Float32Array));
          }
          // Tabaka: her videodan ilk iki pencerenin ilk 4 karesi.
          if (w < 2 && sheetRow < SHEET_ROWS) {
            for (let k = 0; k < SHEET_COLS; k += 1) {
              const f = frames[k] as Rgba;
              const fitted = f.width === 160 && f.height === 90 ? f : resize(f, 160, 90);
              blit(sheet, fitted, k * 160, sheetRow * 90);
            }
            sheetRow += 1;
          }
        }
        allDiffs.push(...diffs);
        const sorted = [...diffs].sort((a, b) => a - b);
        videoReports.push({
          id: video.videoId,
          baslik: video.title,
          izlenme: video.viewsApprox,
          sure_dk: Math.round((video.durationSec ?? 0) / 60),
          kare_araligi_sn: Math.round((video.durationSec ?? 0) / board.thumbnail_count),
          medyan_fark: round(sorted[Math.floor(sorted.length / 2)] ?? 0),
          kesme_orani: round(
            diffs.filter((d) => d > CUT_THRESHOLD).length / Math.max(diffs.length, 1),
          ),
          tutma_orani: round(
            diffs.filter((d) => d < HOLD_THRESHOLD).length / Math.max(diffs.length, 1),
          ),
        });
      }

      const sorted = [...allDiffs].sort((a, b) => a - b);
      const medianDiff = sorted[Math.floor(sorted.length / 2)] ?? null;
      const cutRatio =
        allDiffs.length > 0
          ? allDiffs.filter((d) => d > CUT_THRESHOLD).length / allDiffs.length
          : null;
      const sheetName = `${safeName(target.ad)}__${target.id}.png`;
      if (sheetRow > 0) writeFileSync(resolve(OUT_DIR, sheetName), await encodePng(sheet));
      results[target.id] = {
        ad: target.ad,
        medyan_fark: medianDiff === null ? null : round(medianDiff),
        kesme_orani: cutRatio === null ? null : round(cutRatio),
        tutma_orani:
          allDiffs.length > 0
            ? round(allDiffs.filter((d) => d < HOLD_THRESHOLD).length / allDiffs.length)
            : null,
        oto_ipucu: autoHint(medianDiff, cutRatio),
        tabaka: sheetRow > 0 ? `exports/gorsel/${sheetName}` : null,
        videolar: videoReports,
      };
      console.log(
        `[${done}/${targets.length}] ${target.ad} | fark ${medianDiff?.toFixed(1)} kesme ${cutRatio?.toFixed(2)} | ${autoHint(medianDiff, cutRatio)}`,
      );
    } catch (error) {
      results[target.id] = {
        ad: target.ad,
        hata: error instanceof Error ? error.message : String(error),
      };
      console.log(`[${done}/${targets.length}] ${target.ad} | HATA ${String(error)}`);
    }
    // Ara kayıt: yarıda kesilirse kaldığı yerden sürer.
    writeFileSync(RESULT_PATH, JSON.stringify(results, null, 1), 'utf8');
  }
  handle.close();
  console.log(`istekler: ${JSON.stringify(adapter.governor.stats)}`);
}

function resize(img: Rgba, w: number, h: number): Rgba {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const sx = Math.min(img.width - 1, Math.floor((x * img.width) / w));
      const sy = Math.min(img.height - 1, Math.floor((y * img.height) / h));
      const s = (sy * img.width + sx) * 4;
      out.set(img.data.subarray(s, s + 4), (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data: out };
}

/** Kaba ipucu — KARAR DEĞİL. Kararı kontak tabakaya bakan sınıflandırma verir. */
function autoHint(medianDiff: number | null, cutRatio: number | null): string {
  if (medianDiff === null || cutRatio === null) return 'ölçülemedi';
  if (medianDiff < 8 && cutRatio < 0.35) return 'sabit görsel olası';
  if (medianDiff > 25 && cutRatio > 0.5) return 'hareketli/çekim olası';
  return 'belirsiz';
}

const round = (x: number) => Math.round(x * 100) / 100;
const safeName = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[^\w-]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 40);

await main();
