import type { Clock, Rng, Sleeper } from '@hype/core';

/**
 * İstek sınıfı. YouTube'un gerçekte ölçtüğü sınıf B'dir (yt-dlp ölçümü:
 * misafir oturumda ~300 video/saat); browse çağrıları çok daha ucuzdur.
 */
export type RequestClass = 'A' | 'B';

const HOUR_MS = 3_600_000;
const MAX_HISTORY = 100_000;
export const GOVERNOR_HISTORY_KEY = 'governor_dispatches_v1';

export interface GovernorOptions {
  clock: Clock;
  sleeper: Sleeper;
  rng: Rng;
  /** Jitter aralığının alt/üst sınırı (varsayılan 1200–3200 ms, ortalama ~2.2 sn). */
  minIntervalMs?: number;
  maxIntervalMs?: number;
  /** Boştan sonra izin verilen ani seri (insan davranışına daha yakın). */
  burstCapacity?: number;
  hourlyTotalCap?: number;
  hourlyClassBCap?: number;
  history?: { load(): string | null; save(value: string): void };
}

interface Dispatch {
  ts: number;
  cls: RequestClass;
}

/**
 * Hız yöneticisi.
 *
 * Enjekte edilen `fetch` içinde çalışır; bu sayede youtubei.js'in attığı HER
 * HTTP isteği — `getInfo()`'nun içeride yaptığı çift istek dahil — fiziksel
 * olarak buradan geçer. Kütüphanenin herhangi bir kod yolu hız ayarını
 * atlayamaz.
 *
 * İki katman: jitter'lı jeton kovası (istekler arası insan-hızı boşluk) ve
 * kayan saatlik tavanlar (uzun taramaların toplam hacmi).
 */
export class RequestGovernor {
  private readonly minIntervalMs: number;
  private readonly maxIntervalMs: number;
  private readonly burstCapacity: number;
  private readonly hourlyTotalCap: number;
  private readonly hourlyClassBCap: number;

  private tokens: number;
  private nextTokenAt: number;
  private dispatches: Dispatch[] = [];
  private historyLoaded = false;
  private historyFault = false;
  /** Eşzamanlılık 1: istekler tek sıra hâlinde ilerler. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: GovernorOptions) {
    this.minIntervalMs = options.minIntervalMs ?? 1200;
    this.maxIntervalMs = options.maxIntervalMs ?? 3200;
    this.burstCapacity = options.burstCapacity ?? 3;
    this.hourlyTotalCap = options.hourlyTotalCap ?? 700;
    this.hourlyClassBCap = options.hourlyClassBCap ?? 200;
    this.tokens = this.burstCapacity;
    this.nextTokenAt = options.clock.now();
  }

  get stats(): { lastHourTotal: number; lastHourClassB: number; tokens: number } {
    this.loadHistory();
    const cutoff = this.options.clock.now() - HOUR_MS;
    const recent = this.dispatches.filter((d) => d.ts > cutoff);
    return {
      lastHourTotal: recent.length,
      lastHourClassB: recent.filter((d) => d.cls === 'B').length,
      tokens: this.tokens,
    };
  }

  /** İstek izni bekler. Sıraya girer; iptal edilirse beklemeden döner. */
  acquire(cls: RequestClass, signal?: AbortSignal): Promise<void> {
    const run = this.queue.then(() => this.doAcquire(cls, signal));
    // Zincir kopmasın: bir bekleyişin hatası sıradakini engellememeli.
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async doAcquire(cls: RequestClass, signal?: AbortSignal): Promise<void> {
    this.loadHistory();
    for (;;) {
      if (signal?.aborted === true) return;
      const now = this.options.clock.now();
      this.prune(now);

      const windowWait = this.windowWait(cls, now);
      if (windowWait > 0) {
        await this.options.sleeper.sleep(windowWait, signal);
        continue;
      }

      this.refill(now);
      if (this.tokens < 1) {
        await this.options.sleeper.sleep(Math.max(1, this.nextTokenAt - now), signal);
        continue;
      }

      this.consume(now);
      this.dispatches.push({ ts: now, cls });
      // Clock rollback may place a new timestamp before existing reservations.
      this.dispatches.sort((a, b) => a.ts - b.ts);
      try {
        if (this.dispatches.length > MAX_HISTORY) throw new Error('Governor history limit');
        this.options.history?.save(JSON.stringify(this.dispatches));
      } catch (error) {
        this.historyFault = true;
        throw error;
      }
      return;
    }
  }

  private loadHistory(): void {
    if (this.historyFault) throw new Error('Governor history unavailable');
    if (this.historyLoaded) return;
    try {
      const raw = this.options.history?.load();
      if (raw != null) {
        if (raw.length > 8_000_000) throw new Error('Governor history too large');
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length > MAX_HISTORY) {
          throw new Error('Invalid governor history');
        }
        const restored: Dispatch[] = [];
        for (const item of parsed) {
          if (
            !item ||
            typeof item !== 'object' ||
            !Number.isSafeInteger(item.ts) ||
            item.ts < 0 ||
            (item.cls !== 'A' && item.cls !== 'B')
          ) {
            throw new Error('Invalid governor reservation');
          }
          restored.push({ ts: item.ts, cls: item.cls });
        }
        this.dispatches = restored.sort((a, b) => a.ts - b.ts);
        const now = this.options.clock.now();
        this.prune(now);
        if (this.dispatches.length > 0) {
          this.tokens = 0;
          this.nextTokenAt = now + this.minIntervalMs;
        }
      }
      this.historyLoaded = true;
    } catch (error) {
      this.historyFault = true;
      throw error;
    }
  }

  private refill(now: number): void {
    while (this.tokens < this.burstCapacity && this.nextTokenAt <= now) {
      this.tokens += 1;
      this.nextTokenAt += this.sampleIntervalMs();
    }
  }

  private consume(now: number): void {
    this.tokens -= 1;
    // Kova boşaldığında bir sonraki jetonun zamanı şimdiden ileri kurulur;
    // aksi hâlde geçmişte kalmış bir zaman damgası seri isteklere yol açardı.
    if (this.nextTokenAt <= now) this.nextTokenAt = now + this.sampleIntervalMs();
  }

  /** Saatlik tavan dolduysa en eski isteğin pencereden çıkmasına kalan süre. */
  private windowWait(cls: RequestClass, now: number): number {
    const cutoff = now - HOUR_MS;
    const recent = this.dispatches.filter((d) => d.ts > cutoff);

    if (recent.length >= this.hourlyTotalCap) {
      const oldest = recent[0];
      if (oldest !== undefined) return Math.max(1, oldest.ts + HOUR_MS - now);
    }

    if (cls === 'B') {
      const classB = recent.filter((d) => d.cls === 'B');
      if (classB.length >= this.hourlyClassBCap) {
        const oldest = classB[0];
        if (oldest !== undefined) return Math.max(1, oldest.ts + HOUR_MS - now);
      }
    }

    return 0;
  }

  private prune(now: number): void {
    const cutoff = now - HOUR_MS;
    if (this.dispatches.length > 0 && (this.dispatches[0]?.ts ?? now) <= cutoff) {
      this.dispatches = this.dispatches.filter((d) => d.ts > cutoff);
    }
  }

  private sampleIntervalMs(): number {
    const span = this.maxIntervalMs - this.minIntervalMs;
    return this.minIntervalMs + this.options.rng.next() * span;
  }
}

/**
 * URL'den istek sınıfı. Yalnızca `/player` ve `/next` pahalı sayılır; browse,
 * search ve guide çağrıları ucuz sınıftadır.
 */
export function classifyRequestUrl(url: string): RequestClass {
  return /\/youtubei\/v1\/(player|next)\b/.test(url) ? 'B' : 'A';
}
