/**
 * NİŞ PAZARI ÖLÇÜMÜ — revizyon 2026-10-24, madde 2 ve 4.
 *
 * Tarayıcı yalnızca 180 günden genç, 500 binden az aboneli kanallara bakıyor;
 * bu yüzden "doygunluk" yalnızca genç rakiplerden çıkıyordu. Bu araç iki şeyi
 * sınırsız ölçer:
 *
 * 1. BÜYÜKLER (madde 2): her niş için kanal araması + izlenmeye göre sıralı
 *    video araması (EN, yaş/abone sınırı yok). Aday kanallardan aboneye göre
 *    ilk 20'si için anlık görüntü (abone, son-10 uzun medyan, son 30 gün
 *    yükleme) ve "Hakkında" (kuruluş tarihi).
 * 2. DİL ARZI (madde 4): her niş × EN/ES/PT/DE/TR × {bu hafta, bu yıl} için
 *    yalnızca UZUN (>20 dk, YouTube'un "uzun" filtresi) video araması. Ham
 *    sonuçlar kaydedilir; konu dışı sonuçları (vaaz, film özeti, haber) ayıklama
 *    sınıflandırmada yapılır, medyan ondan SONRA alınır.
 *
 * Kullanım: npx tsx packages/innertube/tools/niche-market.ts <nisler.json> <cikti-klasoru>
 *   nisler.json: [{ "anahtar": "dini", "ad": "...", "sorgular": { "en": ["..",".."], "es": [..], ... } }]
 * Gözcü DURAKLATILMIŞKEN çalıştırın — ayrı bir hız yöneticisi kullanır.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type KvRepo, median, systemClock, systemRng, systemSleeper } from '@hype/core';
import { type Helpers, YT } from 'youtubei.js';
import { createInnertubeAdapter, normalizeNodes, parseSubscriberCount } from '../src/index.js';

interface Niche {
  anahtar: string;
  ad: string;
  sorgular: Record<string, string[]>;
}

/*
 * SearchParams protobuf. Alan 2 = filtreler {1: tarih, 2: tür, 3: süre}.
 * tarih 3 = bu hafta, 5 = bu yıl; tür 1 = video, 2 = kanal; süre 2 = uzun (>20 dk).
 */
const PARAMS = {
  hafta_uzun: 'EgYIAxABGAI=',
  yil_uzun: 'EgYIBRABGAI=',
  kanal: 'EgIQAg==',
  /** Sıralama 3 = izlenme sayısı, tür = video. */
  en_cok_izlenen: 'CAMSAhAB',
} as const;

const LANGS = ['en', 'es', 'pt', 'de', 'tr'] as const;
const BIG_TOP_N = 20;
const DAY = 86_400_000;

const [nichePath, outDir] = process.argv.slice(2);
if (nichePath === undefined || outDir === undefined) {
  console.error('kullanım: niche-market.ts <nisler.json> <cikti-klasoru>');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
const niches = JSON.parse(readFileSync(nichePath, 'utf8')) as Niche[];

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
  governor: { hourlyTotalCap: 2000, hourlyClassBCap: 600 },
});
const yt = await adapter.session.get();
const signal = new AbortController().signal;

async function search(query: string, params: string): Promise<YT.Search> {
  const response = await yt.actions.execute('/search', {
    query,
    params: encodeURIComponent(params),
  });
  return new YT.Search(yt.actions, response);
}

function textOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  const text = (value as { text?: unknown } | null | undefined)?.text;
  return typeof text === 'string' ? text : null;
}

/**
 * Kanal arama sonucundaki abone metni. Yeni arayüzde `subscriber_count` alanı
 * çoğu zaman @tutamağı, `video_count` ise abone sayısını taşıyor — ikisine de
 * bakılıp "subscriber" geçen seçiliyor.
 */
function channelSubs(node: unknown): number | null {
  const n = node as { subscriber_count?: unknown; video_count?: unknown };
  for (const candidate of [textOf(n.subscriber_count), textOf(n.video_count)]) {
    if (candidate !== null && /subscriber/i.test(candidate)) return parseSubscriberCount(candidate);
  }
  return null;
}

// ------------------------------------------------------------------ 1. dil arzı

const supply: unknown[] = [];
for (const niche of niches) {
  for (const lang of LANGS) {
    const query = niche.sorgular[lang]?.[0];
    if (query === undefined) continue;
    for (const window of ['hafta_uzun', 'yil_uzun'] as const) {
      try {
        const result = await search(query, PARAMS[window]);
        const cards = normalizeNodes(result.videos as unknown as Helpers.YTNode[]).filter(
          (c) => c.kind === 'video',
        );
        supply.push({
          nis: niche.anahtar,
          dil: lang,
          pencere: window === 'hafta_uzun' ? 'bu hafta' : 'bu yıl',
          sorgu: query,
          observedAt: new Date().toISOString(),
          sonuclar: cards.map((c) => ({
            id: c.videoId,
            baslik: c.title,
            kanal: c.channelName,
            kanal_id: c.channelId,
            izlenme: c.viewsApprox,
            yas_gun: c.publishedAgeDays,
            sure_dk: c.durationSec === null ? null : Math.round(c.durationSec / 60),
          })),
        });
        console.log(`arz | ${niche.anahtar} | ${lang} | ${window} | ${cards.length} sonuç`);
      } catch (error) {
        supply.push({
          nis: niche.anahtar,
          dil: lang,
          pencere: window,
          sorgu: query,
          observedAt: new Date().toISOString(),
          hata: String(error),
        });
        console.log(`arz | ${niche.anahtar} | ${lang} | ${window} | HATA ${String(error)}`);
      }
    }
  }
  writeFileSync(resolve(outDir, 'arz-ham.json'), JSON.stringify(supply, null, 1), 'utf8');
}

// ------------------------------------------------------------------ 2. büyükler

const bigPlayers: Record<string, unknown[]> = {};
for (const niche of niches) {
  const candidates = new Map<
    string,
    { ad: string | null; abone: number | null; en_iyi_izlenme: number }
  >();
  for (const query of (niche.sorgular.en ?? []).slice(0, 2)) {
    try {
      const channels = await search(query, PARAMS.kanal);
      for (const node of channels.channels as unknown as Array<{
        id?: string;
        author?: { name?: string };
      }>) {
        if (typeof node.id !== 'string') continue;
        const prev = candidates.get(node.id);
        candidates.set(node.id, {
          ad: node.author?.name ?? prev?.ad ?? null,
          abone: channelSubs(node) ?? prev?.abone ?? null,
          en_iyi_izlenme: prev?.en_iyi_izlenme ?? 0,
        });
      }
      const videos = normalizeNodes(
        (await search(query, PARAMS.en_cok_izlenen)).videos as unknown as Helpers.YTNode[],
      );
      for (const v of videos) {
        if (v.channelId === null) continue;
        const prev = candidates.get(v.channelId);
        candidates.set(v.channelId, {
          ad: prev?.ad ?? v.channelName,
          abone: prev?.abone ?? null,
          en_iyi_izlenme: Math.max(prev?.en_iyi_izlenme ?? 0, v.viewsApprox ?? 0),
        });
      }
    } catch (error) {
      console.log(`büyük | ${niche.anahtar} | "${query}" HATA ${String(error)}`);
    }
  }

  /*
   * Abonesi bilinmeyenler (video aramasından gelenler) için ön sıralama en iyi
   * video izlenmesiyle. İlk 30 aday anlık görüntüyle ölçülüyor, sonra gerçek
   * aboneye göre ilk 20 alınıyor.
   */
  const shortlist = [...candidates.entries()]
    .sort(
      (a, b) => (b[1].abone ?? b[1].en_iyi_izlenme / 10) - (a[1].abone ?? a[1].en_iyi_izlenme / 10),
    )
    .slice(0, 30);
  const measured: Array<Record<string, unknown> & { abone: number | null }> = [];
  for (const [id, info] of shortlist) {
    try {
      const snap = await adapter.gateway.fetchChannelSnapshot(id, signal);
      const long = snap.recentUploads
        .filter((u) => u.kind === 'video' && (u.durationSec ?? 0) >= 480 && u.viewsApprox !== null)
        .sort((a, b) => (a.publishedAgeDays ?? 0) - (b.publishedAgeDays ?? 0));
      const mature = long.filter((u) => (u.publishedAgeDays ?? 0) >= 2);
      measured.push({
        id,
        ad: snap.name || info.ad,
        abone: snap.subsApprox ?? info.abone,
        son10_medyan: median(mature.slice(0, 10).map((u) => u.viewsApprox ?? 0)),
        son30_uzun_yukleme: long.filter((u) => (u.publishedAgeDays ?? 999) <= 30).length,
        medyan_sure_dk: median(long.map((u) => (u.durationSec ?? 0) / 60)),
        son_basliklar: long.slice(0, 5).map((u) => u.title),
      });
      console.log(`büyük | ${niche.anahtar} | ${snap.name} | ${snap.subsApprox}`);
    } catch (error) {
      console.log(`büyük | ${niche.anahtar} | ${id} HATA ${String(error)}`);
    }
  }
  const top = measured.sort((a, b) => (b.abone ?? 0) - (a.abone ?? 0)).slice(0, BIG_TOP_N);
  for (const row of top) {
    try {
      const about = await adapter.gateway.fetchChannelAbout(String(row.id), signal);
      row.yas_gun =
        about.joinedAtMs === null ? null : Math.round((Date.now() - about.joinedAtMs) / DAY);
      row.ulke = about.country;
    } catch {
      row.yas_gun = null;
    }
  }
  bigPlayers[niche.anahtar] = top;
  writeFileSync(resolve(outDir, 'buyukler.json'), JSON.stringify(bigPlayers, null, 1), 'utf8');
}

console.log(`istekler: ${JSON.stringify(adapter.governor.stats)}`);
