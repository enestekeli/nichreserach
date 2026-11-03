/**
 * HTML sayfasına gömülecek görseller — sayfa tek dosya, internetsiz açılsın.
 *
 * Kapaklar i.ytimg.com'dan bir kez indirilip `exports/kapak/` altında
 * önbelleğe alınır (sonraki dışa aktarımlar istek atmaz). Kontak tabakalar
 * PNG'den küçük JPEG'e çevrilir: 216 tabaka PNG olarak ~90 MB, JPEG ~7 MB.
 * İnemeyen kapak gömülmez; sayfa o kartta uzak adrese düşer.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

export interface EmbeddedImages {
  /** video id → data URI */
  thumbs: Record<string, string>;
  /** kanal id → data URI */
  sheets: Record<string, string>;
}

const FETCH_CONCURRENCY = 8;
const toDataUri = (buf: Buffer) => `data:image/jpeg;base64,${buf.toString('base64')}`;

async function pool<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++] as T);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

async function thumbFor(videoId: string, cacheDir: string): Promise<Buffer | null> {
  const cached = resolve(cacheDir, `${videoId}.jpg`);
  if (existsSync(cached)) return readFileSync(cached);
  try {
    const res = await fetch(`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const buf = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize({ width: 320, withoutEnlargement: true })
      .jpeg({ quality: 60, mozjpeg: true })
      .toBuffer();
    writeFileSync(cached, buf);
    return buf;
  } catch {
    return null;
  }
}

export async function collectImages(
  cards: readonly { id: string; tabaka: string | null; video: { id: string } }[],
  outDir: string,
): Promise<EmbeddedImages & { missingThumbs: number }> {
  const cacheDir = resolve(outDir, 'kapak');
  mkdirSync(cacheDir, { recursive: true });
  const thumbs: Record<string, string> = {};
  const sheets: Record<string, string> = {};

  const videoIds = [...new Set(cards.map((c) => c.video.id).filter(Boolean))];
  await pool(videoIds, FETCH_CONCURRENCY, async (id) => {
    const buf = await thumbFor(id, cacheDir);
    if (buf) thumbs[id] = toDataUri(buf);
  });

  for (const c of cards) {
    if (!c.tabaka) continue;
    const path = resolve(outDir, c.tabaka);
    if (!existsSync(path)) continue;
    const buf = await sharp(path)
      .resize({ width: 640, withoutEnlargement: true })
      .jpeg({ quality: 60, mozjpeg: true })
      .toBuffer();
    sheets[c.id] = toDataUri(buf);
  }
  return { thumbs, sheets, missingThumbs: videoIds.length - Object.keys(thumbs).length };
}
