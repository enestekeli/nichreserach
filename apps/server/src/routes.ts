import { measureViewGrowth } from '@hype/core';
import {
  CHANNEL_RADAR_DEFAULT_CONFIG,
  ExportRequestSchema,
  StartRunRequestSchema,
  UpsertPresetSchema,
  VideosQuerySchema,
} from '@hype/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { type AppContext, RunConflictError } from './composition.js';
import { buildExportEnvelope } from './export-builder.js';

const VideoParams = z.object({ videoId: z.string().min(1) });
const RunParams = z.object({ runId: z.string().min(1) });
const ChannelParams = z.object({ channelId: z.string().min(1) });
const PresetParams = z.object({ id: z.coerce.number().int() });

/**
 * REST yüzeyi.
 *
 * TÜM komutlar burada, WebSocket'te değil. Sebebi somut: bir taramayı
 * başlatmak doğrulama hatası döndürebilmeli (400 + hangi alan), çakışma
 * bildirebilmeli (409), ve istemci isteğinin sonucunu bekleyebilmeli.
 * WebSocket bunların hiçbirini bedava vermiyor; olay akışı olarak kalması
 * hem protokolü hem yeniden bağlanma mantığını sadeleştiriyor.
 */
export function registerRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  // ---------------------------------------------------------------- tarama

  r.post('/api/runs', { schema: { body: StartRunRequestSchema } }, async (request, reply) => {
    try {
      const runId = ctx.startRun(request.body.config, request.body.presetId ?? null);
      return reply.code(201).send({ runId });
    } catch (error) {
      if (error instanceof RunConflictError) {
        return reply.code(409).send({ error: 'run_active', message: error.message });
      }
      throw error;
    }
  });

  r.post('/api/runs/current/pause', async (_request, reply) => {
    if (!ctx.isBusy)
      return reply.code(409).send({ error: 'no_active_run', message: 'Çalışan tarama yok' });
    ctx.pause();
    return reply.send({ ok: true });
  });

  r.post('/api/runs/current/resume', async (_request, reply) => {
    ctx.resume();
    return reply.send({ ok: true });
  });

  r.post('/api/runs/current/stop', async (_request, reply) => {
    if (!ctx.isBusy)
      return reply.code(409).send({ error: 'no_active_run', message: 'Çalışan tarama yok' });
    ctx.stop();
    return reply.send({ ok: true });
  });

  /** Çökme sonrası kaldığı yerden devam. */
  r.post('/api/runs/:runId/resume', { schema: { params: RunParams } }, async (request, reply) => {
    try {
      const resumed = ctx.resumeRun(request.params.runId);
      if (!resumed) {
        return reply
          .code(404)
          .send({ error: 'no_snapshot', message: 'Bu tarama için devam noktası yok' });
      }
      return reply.send({ ok: true, runId: request.params.runId });
    } catch (error) {
      if (error instanceof RunConflictError) {
        return reply.code(409).send({ error: 'run_active', message: error.message });
      }
      throw error;
    }
  });

  r.get('/api/runs', async () => ({ runs: ctx.storage.runs.list() }));

  r.get('/api/runs/:runId', { schema: { params: RunParams } }, async (request, reply) => {
    const run = ctx.storage.runs.get(request.params.runId);
    if (run === null) return reply.code(404).send({ error: 'not_found', message: 'Tarama yok' });
    return reply.send({
      ...run,
      // Çalışan tarama için bellekteki sayaçlar daha taze: veritabanına 25 tikte
      // bir yazılıyor, oradan okumak "0 tarandı" gibi yanlış bir tablo verirdi.
      stats: ctx.liveStatsFor(request.params.runId) ?? run.stats,
      breakdown: ctx.storage.observations.verdictBreakdown(request.params.runId),
    });
  });

  /** Geçmiş bir taramanın terminal kaydı. */
  r.get('/api/runs/:runId/logs', { schema: { params: RunParams } }, async (request) => ({
    lines: ctx.storage.logs.listForRun(request.params.runId),
  }));

  /** Geçmiş run'ın karar makbuzları; eşik senaryolarını çevrimdışı analiz eder. */
  r.get('/api/runs/:runId/observations', { schema: { params: RunParams } }, async (request) => ({
    observations: ctx.storage.observations.listForRun(request.params.runId),
  }));

  // ----------------------------------------------------------------- havuz

  r.get('/api/videos', { schema: { querystring: VideosQuerySchema } }, async (request) =>
    ctx.storage.videos.list(request.query),
  );

  r.post(
    '/api/videos/:videoId/discard',
    { schema: { params: VideoParams } },
    async (request, reply) => {
      if (ctx.storage.videos.get(request.params.videoId) === null) {
        return reply.code(404).send({ error: 'not_found', message: 'Video havuzda değil' });
      }
      // Silme değil durum değişikliği: satır kalır ki video bir daha yakalanmasın.
      ctx.storage.videos.setStatus(request.params.videoId, 'discarded');
      ctx.broadcastPoolRemoval(request.params.videoId, 'discarded');
      return reply.send({ ok: true });
    },
  );

  r.post(
    '/api/videos/:videoId/restore',
    { schema: { params: VideoParams } },
    async (request, reply) => {
      const item = ctx.storage.videos.get(request.params.videoId);
      if (item === null) return reply.code(404).send({ error: 'not_found', message: 'Video yok' });
      ctx.storage.videos.setStatus(request.params.videoId, 'pooled');
      ctx.broadcastPoolRestore(request.params.videoId);
      return reply.send({ ok: true });
    },
  );

  /*
   * Kanalı KALICI olarak engelle.
   *
   * İki denenmiş otomatik sinyal (açıklama metni, korpus-nadirlik) sunuculu
   * kanalları anlatıcılı kanallardan ayıramadı — ölçüldü, ikisi de ayırmıyor.
   * Kullanıcının yargısı ise kesin; sistemin tek eksiği onu HATIRLAMAKTI.
   *
   * `user_blocked` verdikti süresiz yazılıyor ve motor bu verdikti kanal
   * isteğinden ÖNCE okuyor: engellenen kanal bir daha tek istek bile
   * harcatmıyor. Kanalın havuzdaki bütün kartları da çöpe gidiyor, çünkü aynı
   * kanal farklı temsilci videolarla defalarca yakalanabiliyor.
   */
  r.post(
    '/api/channels/:channelId/block',
    { schema: { params: ChannelParams } },
    async (request, reply) => {
      const { channelId } = request.params;
      await ctx.storage.channels.putVerdict(channelId, 'user_blocked', null);
      for (const videoId of ctx.storage.videos.discardByChannel(channelId)) {
        ctx.broadcastPoolRemoval(videoId, 'discarded');
      }
      return reply.send({ ok: true });
    },
  );

  r.post(
    '/api/videos/:videoId/reseed',
    { schema: { params: VideoParams } },
    async (request, reply) => {
      ctx.requestSeed(request.params.videoId);
      return reply.send({ ok: true, queued: ctx.isBusy });
    },
  );

  // --------------------------------------------------------------- tracking
  r.get('/api/tracking', async () => {
    const jobs = ctx.storage.tracking.list();
    const enabled = jobs.filter((job) => job.enabled);
    return {
      enabled: process.env.HYPE_TRACKING_ENABLED === '1',
      summary: {
        enrolled: enabled.length,
        measured: enabled.filter((job) => job.lastSuccessAt !== null).length,
        due: enabled.filter((job) => job.nextDueAt <= Date.now()).length,
        pressure: ctx.storage.tracking.pressure(Date.now()),
      },
      jobs,
    };
  });

  r.put(
    '/api/tracking/:channelId',
    {
      schema: {
        params: ChannelParams,
        body: z.object({ intervalHours: z.number().int().min(6).max(720).default(24) }),
      },
    },
    async (request, reply) => {
      const { channelId } = request.params;
      const channel = await ctx.storage.channels.get(channelId);
      if (channel?.verdict === 'user_blocked' || channel?.verdict === 'blocklisted') {
        return reply.code(409).send({ error: 'channel_blocked' });
      }
      ctx.storage.tracking.enroll(channelId, request.body.intervalHours, Date.now());
      return reply.send({ ok: true });
    },
  );

  r.delete('/api/tracking/:channelId', { schema: { params: ChannelParams } }, async (request) => {
    ctx.storage.tracking.disable(request.params.channelId);
    return { ok: true };
  });

  r.get(
    '/api/tracking/channels/:channelId',
    { schema: { params: ChannelParams } },
    async (request) => ({
      observations: ctx.storage.tracking.channelHistory(
        request.params.channelId,
        Date.now() - 30 * 86_400_000,
      ),
    }),
  );

  r.get('/api/tracking/videos/:videoId', { schema: { params: VideoParams } }, async (request) => {
    const now = Date.now();
    const observations = ctx.storage.tracking.videoHistory(
      request.params.videoId,
      now - 30 * 86_400_000,
    );
    return {
      observations,
      growth: {
        h24: measureViewGrowth(observations, now, 24, 6),
        h72: measureViewGrowth(observations, now, 72, 12),
        d7: measureViewGrowth(observations, now, 168, 24),
      },
    };
  });

  // ---------------------------------------------------------------- export

  r.post('/api/export', { schema: { body: ExportRequestSchema } }, async (request, reply) => {
    const { videoIds, destination, enrich } = request.body;
    const items = [];
    const missing: string[] = [];

    for (const videoId of videoIds) {
      const envelope = await ctx.buildExport(videoId, enrich);
      if (envelope === null) {
        missing.push(videoId);
        continue;
      }
      items.push(envelope);
      ctx.storage.exports.record({ videoId, destination, envelope, ok: true });
      // İlk başarılı export durumu değiştirir; kullanıcı çöpe attıysa dokunmaz.
      if (ctx.storage.videos.getRow(videoId)?.status === 'pooled') {
        ctx.storage.videos.setStatus(videoId, 'exported');
      }
    }

    if (items.length === 0) {
      return reply.code(404).send({ error: 'not_found', message: 'Hiçbir video bulunamadı' });
    }
    return reply.send({ count: items.length, items, missing });
  });

  // -------------------------------------------------------------- presetler

  r.get('/api/presets', async () => ({ presets: ctx.storage.presets.list() }));

  r.post('/api/presets', { schema: { body: UpsertPresetSchema } }, async (request, reply) => {
    if (ctx.storage.presets.nameTaken(request.body.name)) {
      return reply.code(409).send({ error: 'name_taken', message: 'Bu isimde bir preset var' });
    }
    return reply.code(201).send(ctx.storage.presets.create(request.body));
  });

  r.put(
    '/api/presets/:id',
    { schema: { params: PresetParams, body: UpsertPresetSchema } },
    async (request, reply) => {
      if (ctx.storage.presets.nameTaken(request.body.name, request.params.id)) {
        return reply.code(409).send({ error: 'name_taken', message: 'Bu isimde bir preset var' });
      }
      const updated = ctx.storage.presets.update(request.params.id, request.body);
      if (updated === null)
        return reply.code(404).send({ error: 'not_found', message: 'Preset yok' });
      return reply.send(updated);
    },
  );

  r.delete('/api/presets/:id', { schema: { params: PresetParams } }, async (request, reply) => {
    if (!ctx.storage.presets.delete(request.params.id)) {
      return reply
        .code(409)
        .send({ error: 'builtin_preset', message: 'Yerleşik preset silinemez' });
    }
    return reply.send({ ok: true });
  });

  // ---------------------------------------------------------------- sağlık

  r.get('/api/health', async (_request, reply) => {
    try {
      return await ctx.healthStatus();
    } catch (error) {
      reply.log.error({ err: error }, 'health probe failed');
      return reply.code(503).send({ ok: false, readyForRun: false });
    }
  });

  /** Varsayılan yapılandırma — arayüz formunu doldurmak için. */
  r.get('/api/config/defaults', async () => CHANNEL_RADAR_DEFAULT_CONFIG);
}

export type { AppContext };
export { buildExportEnvelope };
