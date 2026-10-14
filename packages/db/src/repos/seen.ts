import type { SeenRepo } from '@hype/core';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../client.js';
import { videos } from '../schema.js';

/**
 * "Görüldü" = havuza girmiş ya da çöpe atılmış.
 *
 * Ayrı bir tablo yok: `videos` tablosunun kendisi bu bilginin kaynağı. Elenen
 * videolar buraya yazılmaz — kullanıcı eşiği ya da abone aralığını
 * değiştirdiğinde daha önce elenmiş videoların yeniden değerlendirilebilmesi
 * gerekir.
 *
 * Sıcak yol olduğu için (her taranan kart için bir sorgu) küçük bir bellek
 * önbelleği var; `videos` yalnızca bu süreçten yazıldığı için tutarlı kalır.
 */
export class SqliteSeenRepo implements SeenRepo {
  private readonly cache = new Set<string>();
  private readonly misses = new Set<string>();
  private readonly channelHits = new Set<string>();
  private readonly channelMisses = new Set<string>();

  constructor(private readonly db: Db) {}

  async has(videoId: string): Promise<boolean> {
    if (this.cache.has(videoId)) return true;
    if (this.misses.has(videoId)) return false;

    const row = this.db
      .select({ videoId: videos.videoId })
      .from(videos)
      .where(eq(videos.videoId, videoId))
      .get();

    if (row === undefined) {
      // Negatif önbellek sınırsız büyümesin: oturum başına birkaç bin kayıt.
      if (this.misses.size > 20_000) this.misses.clear();
      this.misses.add(videoId);
      return false;
    }
    this.cache.add(videoId);
    return true;
  }

  /**
   * Kanal düzeyi kontrol. Aynı önbellek deseni: sıcak yol, ama kanal sayısı
   * video sayısından çok daha küçük olduğu için negatif önbellek yeterli.
   */
  async hasChannel(channelId: string): Promise<boolean> {
    if (this.channelHits.has(channelId)) return true;
    if (this.channelMisses.has(channelId)) return false;

    /*
     * Yalnızca KANAL kartları sayılır. Video avında yakalanmış tek bir patlayan
     * video "bu kanal zaten değerlendirildi" demek değil; önceden öyle sayılıyor
     * ve kanal, kanal radarından kalıcı olarak gizleniyordu.
     */
    const row = this.db
      .select({ channelId: videos.channelId })
      .from(videos)
      .where(and(eq(videos.channelId, channelId), eq(videos.scoreType, 'channel')))
      .get();

    if (row === undefined) {
      if (this.channelMisses.size > 20_000) this.channelMisses.clear();
      this.channelMisses.add(channelId);
      return false;
    }
    this.channelHits.add(channelId);
    return true;
  }

  /** Yeni bir kart yazıldığında kanal önbelleği de tazelenmeli. */
  noteChannel(channelId: string): void {
    this.channelHits.add(channelId);
    this.channelMisses.delete(channelId);
  }

  async add(videoId: string): Promise<void> {
    this.cache.add(videoId);
    this.misses.delete(videoId);
  }
}
