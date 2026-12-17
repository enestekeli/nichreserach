import {
  CrawlerEngine,
  isGatewayError,
  KV_COOLDOWN_UNTIL,
  readPersistedCooldown,
  systemClock,
  systemRng,
  systemSleeper,
  TypedEventBus,
} from '@hype/core';
import {
  createCardCheckpointPersister,
  createPersistenceSubscriber,
  createSnapshotPersister,
  createStorage,
  type Storage,
} from '@hype/db';
import {
  createInnertubeAdapter,
  createParserWarningLimiter,
  GOVERNOR_HISTORY_KEY,
  installParserTelemetry,
} from '@hype/innertube';
import type {
  CrawlConfig,
  DomainEvent,
  EnginePhase,
  ExportEnvelope,
  FunnelStats,
  SnapshotState,
} from '@hype/shared';
import { ulid } from 'ulid';
import { buildExportEnvelope } from './export-builder.js';
import { TrackingWorker } from './tracking-worker.js';
import { Broadcaster } from './ws/broadcaster.js';
import { DashboardStream } from './ws/stream.js';

export const APP_VERSION = '0.1.0';

/** Sunucunun ihtiyaç duyduğu asgari log yüzeyi — pino tipine bağlanmıyoruz. */
export interface AppLogger {
  info(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}

export interface AppOptions {
  dbPath: string;
  logger: AppLogger;
}

/**
 * Kompozisyon kökü — elle yazılmış bağımlılık enjeksiyonu.
 *
 * DI çerçevesi yok: yedi nesnenin bağlandığı tek bir fonksiyonda çerçeve,
 * çözdüğünden fazla dolaylılık ekler. Sıra önemli — hız yöneticisi oturumdan,
 * oturum motordan önce kurulur.
 */
/**
 * Env'den pozitif tam sayı okur; yoksa ya da anlamsızsa varsayılana döner.
 *
 * Sessizce 0'a düşmek tehlikeli olurdu: sıfır tavan, her isteği süresiz
 * bekletirdi. Geçersiz değer varsayılana düşer.
 */
function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export class AppContext {
  readonly storage: Storage;
  readonly bus: TypedEventBus;
  readonly broadcaster: Broadcaster;
  readonly stream: DashboardStream;
  readonly engine: CrawlerEngine;
  private readonly adapter: ReturnType<typeof createInnertubeAdapter>;
  private readonly trackingWorker: TrackingWorker;
  private running: Promise<unknown> | null = null;
  private activeRun: string | null = null;
  private cooldownUntil: number | null = null;
  private exportBusy = false;
  private networkFault = false;
  private persistenceFault = false;
  private restrictionUntil = 0;
  /**
   * Son istatistik anlık görüntüsü bellekte tutulur. Veritabanına 25 tikte bir
   * yazıldığı için, sayfa yenilendiğinde oradan okumak huni şeridini birkaç
   * saniye boş bırakırdı.
   */
  private lastStats: FunnelStats | null = null;

  constructor(private readonly options: AppOptions) {
    this.storage = createStorage({
      path: options.dbPath,
      appVersion: APP_VERSION,
      incrementalCheckpoints: process.env.HYPE_INCREMENTAL_CHECKPOINTS === '1',
    });
    this.bus = new TypedEventBus(systemClock, (error) =>
      options.logger.error({ err: error }, 'olay abonesi hata verdi'),
    );
    this.broadcaster = new Broadcaster(ulid(), () => systemClock.now());
    this.stream = new DashboardStream(this.broadcaster, systemClock, (runId, lines) =>
      this.storage.logs.append(runId, lines),
    );

    this.adapter = createInnertubeAdapter({
      kv: this.storage.kv,
      clock: systemClock,
      sleeper: systemSleeper,
      rng: systemRng,
      beforeDispatch: async (cls) => {
        if (this.activeRun !== null) await this.engine.admitTransportAttempt(cls);
      },
      /*
       * Saatlik tavanlar ENV'den ayarlanabilir, varsayılan DEĞİŞMEDİ.
       *
       * Bu sayılar YouTube'un sınırı değil, bizim ihtiyatımız: 5197 istek
       * boyunca tek bir 429, boş feed ya da login duvarı görülmedi, yani
       * gerçek tavanın nerede olduğunu HÂLÂ bilmiyoruz. Env ile açmak, o
       * tavanı ölçmeyi kod değiştirmeden mümkün kılıyor; env verilmezse
       * araç ihtiyatlı hâline geri döner.
       *
       * Açarken izlenecek şey: `http429`, `emptyFeeds`, `loginRequired` ve
       * mola olayları. İlki görüldüğü an gerçek tavan bulunmuş demektir.
       */
      governor: {
        history: {
          load: () => this.storage.kv.getSync(GOVERNOR_HISTORY_KEY),
          save: (value) => this.storage.kv.setSync(GOVERNOR_HISTORY_KEY, value),
        },
        hourlyTotalCap: envInt('HYPE_HOURLY_CAP', 700),
        hourlyClassBCap: envInt('HYPE_HOURLY_CLASS_B_CAP', 200),
      },
    });

    installParserTelemetry(
      createParserWarningLimiter((warning, suppressed) => {
        this.bus.emit(this.activeRun, {
          type: 'parser_warning',
          errorType: warning.errorType,
          className: warning.className,
        });
        if (suppressed > 0) {
          options.logger.info({ ...warning, suppressed }, 'repeated parser warnings summarized');
        }
      }),
    );

    const persistSnapshot = createSnapshotPersister(this.storage);
    const commitCard = createCardCheckpointPersister(this.storage);
    this.engine = new CrawlerEngine({
      gateway: this.adapter.gateway,
      channels: this.storage.channels,
      seen: this.storage.seen,
      kv: this.storage.kv,
      clock: systemClock,
      sleeper: systemSleeper,
      rng: systemRng,
      bus: this.bus,
      persistSnapshot: (snapshot) => {
        if (this.persistenceFault) throw new Error('Persistence fault; checkpoint withheld');
        try {
          persistSnapshot(snapshot);
        } catch (error) {
          this.persistenceFault = true;
          this.networkFault = true;
          throw error;
        }
      },
      commitCard: (snapshot, decisions) => {
        if (this.persistenceFault) throw new Error('Persistence fault; card withheld');
        try {
          commitCard(snapshot, decisions);
        } catch (error) {
          this.persistenceFault = true;
          this.networkFault = true;
          throw error;
        }
      },
      transportAccounting: true,
    });

    this.trackingWorker = new TrackingWorker({
      repo: this.storage.tracking,
      gateway: this.adapter.gateway,
      now: () => systemClock.now(),
      autoEnroll: process.env.HYPE_TRACKING_AUTO_ENROLL === '1',
      canRun: async () => {
        const cooldown = await readPersistedCooldown(this.storage.kv);
        return (
          !this.isBusy &&
          this.running === null &&
          !this.exportBusy &&
          !this.networkFault &&
          this.restrictionUntil <= systemClock.now() &&
          (cooldown?.until ?? 0) <= systemClock.now() &&
          this.adapter.governor.stats.lastHourTotal + 2 <= envInt('HYPE_HOURLY_CAP', 700) &&
          this.adapter.governor.stats.lastHourClassB + 2 <= envInt('HYPE_HOURLY_CLASS_B_CAP', 200)
        );
      },
      onRestriction: (kind) => this.recordRestriction(kind),
      onError: (error) => options.logger.error({ err: error }, 'tracking worker failed'),
    });
    if (process.env.HYPE_TRACKING_ENABLED === '1') this.trackingWorker.start();

    const persistEvent = createPersistenceSubscriber(this.storage);
    this.bus.subscribeCritical((envelope) => {
      if (this.persistenceFault) throw new Error('Persistence fault');
      try {
        persistEvent(envelope);
      } catch (error) {
        this.persistenceFault = true;
        this.networkFault = true;
        this.engine.stop('fatal_error');
        throw error;
      }
    });
    this.bus.subscribe((envelope) => this.stream.handle(envelope));
    this.bus.subscribe((envelope) => this.trackLiveState(envelope.event));
  }

  get phase(): EnginePhase {
    return this.engine.phase;
  }

  get activeRunId(): string | null {
    return this.activeRun;
  }

  get isBusy(): boolean {
    return this.phase !== 'idle' && this.phase !== 'stopped';
  }

  get governorStats() {
    return this.adapter.governor.stats;
  }

  private async recordRestriction(kind: 'throttled_soft' | 'login_required' | 'parse_empty') {
    const until = systemClock.now() + (kind === 'login_required' ? 45 : 30) * 60_000;
    this.restrictionUntil = Math.max(this.restrictionUntil, until);
    try {
      const old = await readPersistedCooldown(this.storage.kv);
      if (old && old.until >= until) return;
      await this.storage.kv.set(
        KV_COOLDOWN_UNTIL,
        JSON.stringify({
          until,
          level: Math.max(1, old?.level ?? 1),
          cause:
            kind === 'login_required'
              ? 'login_required'
              : kind === 'parse_empty'
                ? 'empty_feeds'
                : 'http_429',
        }),
      );
    } catch (error) {
      this.networkFault = true;
      throw error;
    }
  }

  private assertNetworkAvailable(): void {
    if (
      this.isBusy ||
      this.running !== null ||
      this.exportBusy ||
      this.networkFault ||
      this.restrictionUntil > systemClock.now()
    ) {
      throw new RunConflictError();
    }
    if (this.trackingWorker.busy) {
      this.trackingWorker.interrupt();
      throw new RunConflictError();
    }
  }

  async healthStatus() {
    this.storage.handle.raw.prepare('select 1').get();
    const cooldown = await readPersistedCooldown(this.storage.kv);
    const cooldownUntil = Math.max(
      this.cooldownUntil ?? 0,
      cooldown?.until ?? 0,
      this.restrictionUntil,
    );
    return {
      ok: true,
      dbOk: true,
      sessionReady: this.adapter.session.ready,
      trackingBusy: this.trackingWorker.busy,
      trackingPressure:
        process.env.HYPE_TRACKING_ENABLED === '1'
          ? this.storage.tracking.pressure(systemClock.now())
          : null,
      exportBusy: this.exportBusy,
      networkFault: this.networkFault,
      enginePhase: this.phase,
      activeRunId: this.activeRunId,
      version: APP_VERSION,
      governor: this.governorStats,
      resumable: this.storage.runs.findResumeCandidate(),
      latestRunStatus: this.storage.runs.latestStatus(),
      cooldownUntil: cooldownUntil > systemClock.now() ? cooldownUntil : null,
      readyForRun:
        !this.isBusy &&
        this.running === null &&
        !this.trackingWorker.busy &&
        !this.exportBusy &&
        !this.networkFault &&
        cooldownUntil <= systemClock.now(),
    };
  }

  startRun(config: CrawlConfig, presetId: number | null): string {
    this.assertNetworkAvailable();
    const runId = ulid();
    this.activeRun = runId;
    this.storage.runs.create(runId, config, presetId);
    // Bölge, İLK istekten önce kurulmalı: kullanıcının istediği tam olarak bu —
    // "ülke seçtiğimde YouTube'a atılan ilk ping o ülkeden olsun".
    this.adapter.session.setRegion(config.region);
    this.launch(this.engine.start(runId, config), runId);
    return runId;
  }

  /** Kesintiye uğramış taramayı sürdürür; anlık görüntü yoksa null döner. */
  resumeRun(runId: string): boolean {
    this.assertNetworkAvailable();
    const snapshot = this.storage.runs.loadInterruptedSnapshot(runId);
    if (snapshot === null) return false;
    this.activeRun = runId;
    this.storage.runs.setStatus(runId, 'running');
    // Devam eden tarama da kendi bölgesinde sürmeli; atlanırsa tarama sessizce
    // yanlış bölgeye kayar ve bu fark edilmesi zor bir hata olur.
    this.adapter.session.setRegion(snapshot.config.region);
    this.launch(this.engine.resumeFrom(snapshot), runId);
    return true;
  }

  pause(): void {
    this.engine.pause();
  }

  resume(): void {
    this.engine.resume();
  }

  stop(): void {
    this.engine.stop('manual');
  }

  requestSeed(videoId: string): void {
    this.engine.requestSeed(videoId);
  }

  /** Tarama çalışmıyorsa en son biten taramanın kimliği. */
  private latestRunId(): string | null {
    return this.storage.runs.list(1)[0]?.runId ?? null;
  }

  /** Çalışan taramanın canlı sayaçları; başka bir tarama sorulursa null. */
  liveStatsFor(runId: string): FunnelStats | null {
    return this.activeRun === runId ? this.lastStats : null;
  }

  broadcastPoolRemoval(videoId: string, reason: 'discarded' | 'failed_gate'): void {
    if (this.activeRun === null) return;
    this.broadcaster.broadcast({ type: 'pool:remove', runId: this.activeRun, videoId, reason });
  }

  broadcastPoolRestore(videoId: string): void {
    const item = this.storage.videos.get(videoId);
    if (item === null) return;
    this.broadcaster.broadcast({ type: 'pool:add', runId: item.runId, item });
  }

  /** Export zarfını üretir; `enrich` tek pahalı istekle açıklama/tarih doldurur. */
  async buildExport(videoId: string, enrich: boolean): Promise<ExportEnvelope | null> {
    return buildExportEnvelope(
      {
        storage: this.storage,
        ...(enrich
          ? {
              enrich: async (id: string) => {
                this.assertNetworkAvailable();
                this.exportBusy = true;
                try {
                  const cooldown = await readPersistedCooldown(this.storage.kv);
                  if ((cooldown?.until ?? 0) > systemClock.now()) throw new RunConflictError();
                  const details = await this.adapter.gateway.fetchVideoDetails(
                    id,
                    AbortSignal.timeout(60_000),
                  );
                  return {
                    description: details.description,
                    publishedAt: details.publishedAt,
                    views: details.views,
                    likes: details.likes,
                  };
                } catch (error) {
                  if (
                    isGatewayError(error) &&
                    (error.kind === 'throttled_soft' ||
                      error.kind === 'login_required' ||
                      error.kind === 'parse_empty')
                  ) {
                    await this.recordRestriction(error.kind);
                  }
                  throw error;
                } finally {
                  this.exportBusy = false;
                }
              },
            }
          : {}),
      },
      videoId,
      systemClock.now(),
    );
  }

  /** WebSocket yeniden bağlanmasında gönderilen tam durum. */
  buildSnapshot(): SnapshotState {
    const runId = this.activeRun;
    const run = runId === null ? null : this.storage.runs.get(runId);

    return {
      epochId: this.broadcaster.epochId,
      seq: this.broadcaster.currentSeq,
      status: this.phase,
      activeRun:
        run === null
          ? null
          : {
              runId: run.runId,
              status: this.phase,
              startedAt: run.startedAt,
              endedAt: run.endedAt,
              stopReason: run.stopReason,
            },
      cooldownUntil: this.cooldownUntil,
      // Bellekteki değer her zaman daha taze; veritabanı yalnızca yedek.
      stats: this.lastStats ?? run?.stats ?? null,
      /*
       * Havuz görünümü TARAMAYA ÖZEL.
       *
       * Kayıtların hepsi veritabanında duruyor (hiçbir şey silinmiyor) ama
       * ekranda yalnızca güncel taramanın sonuçları var. Birikmeli bir liste,
       * farklı filtre ayarlarıyla yakalanmış videoları yan yana getirip
       * "bu neden burada?" sorusunu doğuruyordu.
       */
      pool: this.storage.videos.listRunPool(runId ?? this.latestRunId() ?? ''),
      logTail: this.stream.logTail,
    };
  }

  async close(): Promise<void> {
    await this.trackingWorker.close();
    const interrupted = this.isBusy ? this.activeRun : null;
    if (this.isBusy) this.stop();
    await this.running?.catch(() => undefined);

    /*
     * Sunucu kapanışı kullanıcının "Durdur"u DEĞİLDİR.
     *
     * İkisini aynı sebeple işaretlemek, kod değişikliğiyle yeniden başlayan bir
     * geliştirme sunucusunun taramayı kullanıcı iptal etmiş gibi göstermesine ve
     * "Devam et" seçeneğinin kaybolmasına yol açıyordu. Kesinti olarak işaretlemek
     * kaldığı yerden sürdürmeyi mümkün kılıyor.
     */
    if (interrupted !== null) {
      this.storage.runs.setStatus(interrupted, 'interrupted');
    }
    this.stream.flush();
    this.storage.observations.flush();
    this.storage.close();
  }

  private launch(work: Promise<unknown>, runId: string): void {
    this.running = work
      .catch((error: unknown) => {
        this.options.logger.error({ err: error, runId }, 'tarama beklenmedik şekilde sonlandı');
        this.storage.runs.finish(runId, 'failed', 'fatal_error', null);
        this.broadcaster.broadcast({
          type: 'fatal',
          code: 'run_crashed',
          message: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(() => {
        this.activeRun = null;
        this.cooldownUntil = null;
        this.running = null;
      });
  }

  private trackLiveState(event: DomainEvent): void {
    if (event.type === 'cooldown_started') {
      this.cooldownUntil = event.until;
    } else if (event.type === 'state_changed') {
      this.cooldownUntil = this.phase === 'cooldown' ? this.cooldownUntil : null;
    } else if (event.type === 'stats_tick') {
      this.lastStats = event.stats;
    } else if (event.type === 'run_finished') {
      this.lastStats = event.stats;
    } else if (event.type === 'run_started') {
      this.lastStats = null;
    }
  }
}

export class RunConflictError extends Error {
  constructor() {
    super('Zaten çalışan bir tarama var');
    this.name = 'RunConflictError';
  }
}
