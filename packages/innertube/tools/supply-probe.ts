/**
 * Niş ARZ ölçümü — "bu formatta bu dilde kaç kanal üretiyor?"
 *
 * Revizyon 2026-10-23 (f): niş raporunun "hangi dillerde arz düşük" sorusu.
 * Her (niş, dil, sorgu) için son bir haftanın arama sonuçlarını çeker
 * (`fetchSearchFeed`: en yeni + en popüler, haftalık filtre) ve şunu sayar:
 * kaç farklı kanal bu hafta yükleme yapmış, sonuçların medyan izlenmesi,
 * en çok izlenen kanallar. Düşük kanal sayısı + yüksek izlenme = talep var,
 * arz az.
 *
 * Sınırlar (rapora yazılmalı): YouTube araması kişiselleştirilmiş ve en fazla
 * ~40 sonuç döner; bu bir sayım değil ÖRNEKLEM. Diller arası KARŞILAŞTIRMA için
 * anlamlı, mutlak arz için değil.
 *
 * Kullanım: npx tsx packages/innertube/tools/supply-probe.ts <girdi.json> <cikti.json>
 *   girdi: [{ "nis": "...", "dil": "es", "sorgu": "..." }, ...]
 */
import { readFile, writeFile } from 'node:fs/promises';
import type { KvRepo } from '@hype/core';
import { systemClock, systemRng, systemSleeper } from '@hype/core';
import { createInnertubeAdapter } from '../src/index.js';

interface ProbeInput {
  nis: string;
  dil: string;
  sorgu: string;
}

const [inputPath, outputPath] = process.argv.slice(2);
if (inputPath === undefined || outputPath === undefined) {
  console.error('kullanım: supply-probe.ts <girdi.json> <cikti.json>');
  process.exit(1);
}

const memory = new Map<string, string>();
const kv: KvRepo = {
  get: async (key) => memory.get(key) ?? null,
  set: async (key, value) => {
    memory.set(key, value);
  },
};

const adapter = createInnertubeAdapter({
  kv,
  clock: systemClock,
  sleeper: systemSleeper,
  rng: systemRng,
});

const inputs = JSON.parse(await readFile(inputPath, 'utf8')) as ProbeInput[];
const results: unknown[] = [];
const controller = new AbortController();

for (const input of inputs) {
  try {
    const cards = await adapter.gateway.fetchSearchFeed(input.sorgu, controller.signal);
    const videos = cards.filter(
      (c) => c.kind === 'video' && c.viewsApprox !== null && (c.durationSec ?? 0) >= 480,
    );
    const byChannel = new Map<string, { name: string | null; views: number; count: number }>();
    for (const v of videos) {
      const key = v.channelId ?? '?';
      const entry = byChannel.get(key) ?? { name: v.channelName, views: 0, count: 0 };
      entry.views += v.viewsApprox ?? 0;
      entry.count += 1;
      byChannel.set(key, entry);
    }
    const views = videos.map((v) => v.viewsApprox ?? 0).sort((a, b) => a - b);
    const median = views.length > 0 ? views[Math.floor(views.length / 2)] : null;
    const top = [...byChannel.values()].sort((a, b) => b.views - a.views).slice(0, 3);
    results.push({
      ...input,
      uzun_video: videos.length,
      kanal: byChannel.size,
      medyan_izlenme: median,
      en_iyi: top.map((t) => `${t.name ?? '?'} (${t.views})`),
    });
    console.log(
      `${input.nis} | ${input.dil} | "${input.sorgu}" -> ${videos.length} uzun video, ${byChannel.size} kanal, medyan ${median}`,
    );
  } catch (error) {
    results.push({ ...input, hata: error instanceof Error ? error.message : String(error) });
    console.log(`${input.nis} | ${input.dil} | "${input.sorgu}" -> HATA ${String(error)}`);
  }
}

await writeFile(outputPath, JSON.stringify(results, null, 1), 'utf8');
console.log(`istekler: ${JSON.stringify(adapter.governor.stats)}`);
