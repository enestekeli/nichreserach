/**
 * "Hakkında" açıklaması probu — kanalın önünde bir insan var mı?
 *
 * Canlı YouTube'a bağlanır; testlerde ASLA çalışmaz, elle çalıştırılır.
 *
 * Var oluş sebebi ölçmek: kanal radarı "kameraya konuşan sunucu" kanallarını
 * ayırt edemiyor ve akla gelen ilk çözüm (kapak görselinde yüz aramak) büyük
 * ihtimalle YANLIŞ — belgesel kanallarının kapaklarında da yüz vardır
 * (Klimt'in portresi, tarihî figürler). Ayrım "yüz var mı"da değil, "kanalın
 * önünde bir KİŞİ mi duruyor"da.
 *
 * Bu prob, ek istek maliyeti olmayan bir adayı test ediyor: açıklama metni.
 * Sunuculu kanallar kendilerini birinci tekil şahısla tanıtıyor mu, anlatıcılı
 * kanallar formatı mı anlatıyor? Cevabı VARSAYMAK yerine okuyoruz.
 *
 * Kullanım:
 *   npx tsx packages/innertube/tools/about-probe.ts UC_id1 UC_id2 ...
 */
import type { KvRepo } from '@hype/core';
import { systemClock, systemRng, systemSleeper } from '@hype/core';
import { createInnertubeAdapter } from '../src/index.js';

/** Prob tek seferlik: kimlik saklamaya gerek yok, bellekte tutulur. */
class MemoryKv implements KvRepo {
  private readonly map = new Map<string, string>();
  async get(key: string): Promise<string | null> {
    return this.map.get(key) ?? null;
  }
  async set(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }
}

const ids = process.argv.slice(2);
if (ids.length === 0) {
  console.error('Kullanım: npx tsx packages/innertube/tools/about-probe.ts <channelId> ...');
  process.exit(1);
}

const { gateway } = createInnertubeAdapter({
  kv: new MemoryKv(),
  clock: systemClock,
  sleeper: systemSleeper,
  rng: systemRng,
});

const controller = new AbortController();
for (const id of ids) {
  try {
    const about = await gateway.fetchChannelAbout(id, controller.signal);
    const description = about.description ?? '(açıklama yok)';
    console.log(`\n=== ${id} · ${about.country ?? 'ülke yok'} ===`);
    console.log(description.slice(0, 400).replace(/\s+/g, ' '));
  } catch (error) {
    console.log(`\n=== ${id} === HATA: ${error instanceof Error ? error.message : String(error)}`);
  }
}
