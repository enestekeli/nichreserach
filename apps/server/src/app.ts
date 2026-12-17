import websocket from '@fastify/websocket';
import { acquireRadarOwner } from '@hype/db';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { AppContext } from './composition.js';
import { registerLocalAccessGuard } from './local-access.js';
import { buildMonetizationDashboard, readMonetizationReport } from './monetization-dashboard.js';
import { buildRadarDashboard } from './radar-dashboard.js';
import { registerResearchJobs } from './research-job-routes.js';
import { buildResearchPack } from './research-pack.js';
import { registerRoutes } from './routes.js';
import { registerWebSocket } from './ws/handler.js';

export interface CreateAppOptions {
  dbPath: string;
  exportsDir?: string;
  /** pino seçenekleri; testlerde `false` verilerek susturulur. */
  logger?: object | boolean;
}

export interface CreatedApp {
  app: FastifyInstance;
  ctx: AppContext;
}

export async function createApp(options: CreateAppOptions): Promise<CreatedApp> {
  const app = Fastify({
    logger: options.logger ?? true,
    disableRequestLogging: process.env.HYPE_HTTP_LOG !== '1',
  });

  registerLocalAccessGuard(app);

  // Keep slow/error responses visible without logging every health poll twice.
  app.addHook('onResponse', async (request, reply) => {
    if (reply.elapsedTime >= 1000 || reply.statusCode >= 500) {
      request.log.warn(
        {
          method: request.method,
          route: request.routeOptions.url,
          statusCode: reply.statusCode,
          elapsedMs: Math.round(reply.elapsedTime),
        },
        'slow or failed HTTP response',
      );
    }
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  /*
   * Boş gövde, gövde beklemeyen bir uç için hata DEĞİLDİR.
   *
   * Komut uçlarımızın çoğu gövdesiz POST (durdur, duraklat, çöpe at). Varsayılan
   * ayrıştırıcı, content-type "application/json" ise boş gövdeyi reddediyor ve
   * istek 500'e düşüyordu. Başlığı istemcinin doğru göndermesine güvenmek yerine
   * sunucu bunu burada tolere ediyor: bir "Durdur" komutu asla başlık yüzünden
   * kaybolmamalı.
   */
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (_request, body: string, done) => {
      if (body.length === 0) return done(null, undefined);
      try {
        done(null, JSON.parse(body));
      } catch (error) {
        done(error as Error, undefined);
      }
    },
  );

  const releaseOwner = acquireRadarOwner(options.dbPath);
  let ctx: AppContext;
  try {
    ctx = new AppContext({ dbPath: options.dbPath, logger: app.log });
  } catch (error) {
    releaseOwner();
    throw error;
  }

  /**
   * Doğrulama hataları alan-alan geri döner. Kontrol paneli formunun hangi
   * girdinin neden reddedildiğini gösterebilmesi buna bağlı.
   */
  app.setErrorHandler((error, _request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send({
        error: 'validation',
        message: 'Geçersiz istek',
        issues: error.validation.map((issue) => ({
          path: String(issue.instancePath ?? ''),
          message: issue.message ?? 'geçersiz',
        })),
      });
    }
    app.log.error({ err: error }, 'istek başarısız');
    const message = error instanceof Error ? error.message : 'Beklenmedik hata';
    return reply.code(500).send({ error: 'internal', message });
  });

  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
  registerRoutes(app, ctx);
  let dashboard: ReturnType<typeof buildRadarDashboard> | null = null;
  app.get('/api/radar/dashboard', async (_request, reply) => {
    // Only compute when requested; the UI refreshes once a minute while visible.
    if (!dashboard || Date.now() - Date.parse(dashboard.createdAt) >= 60_000) {
      dashboard = buildRadarDashboard(ctx.storage.handle.raw);
    }
    return reply.header('Cache-Control', 'no-store').send(dashboard);
  });
  app.get('/api/research/export', async (_request, reply) => {
    const pack = buildResearchPack(ctx.storage.handle.raw, options.exportsDir);
    return reply
      .header('Cache-Control', 'no-store')
      .header('Content-Disposition', 'attachment; filename="llm-arastirma.json"')
      .send(pack);
  });
  let nicheDashboard: {
    createdAt: string;
    scope: ReturnType<typeof buildResearchPack>['scope'];
    nicheIntelligence: ReturnType<typeof buildResearchPack>['nicheIntelligence'];
    discovery: ReturnType<typeof buildResearchPack>['discovery'];
    channelReviewQueue: ReturnType<typeof buildResearchPack>['channelReviewQueue'];
    reeditedContentLeads: ReturnType<typeof buildResearchPack>['reeditedContentLeads'];
    competitorEvidence: ReturnType<typeof buildResearchPack>['competitorEvidence'];
  } | null = null;
  app.get('/api/research/niches', async (_request, reply) => {
    // Explicit UI request only; reuse a short-lived summary instead of retaining the full pack.
    if (!nicheDashboard || Date.now() - Date.parse(nicheDashboard.createdAt) >= 60_000) {
      const pack = buildResearchPack(ctx.storage.handle.raw, options.exportsDir);
      nicheDashboard = {
        createdAt: pack.createdAt,
        scope: pack.scope,
        nicheIntelligence: pack.nicheIntelligence,
        discovery: pack.discovery,
        competitorEvidence: {
          ...pack.competitorEvidence,
          pairs: pack.competitorEvidence.pairs.slice(0, 30),
        },
        reeditedContentLeads: {
          ...pack.reeditedContentLeads,
          pairs: pack.reeditedContentLeads.pairs.slice(0, 30),
        },
        channelReviewQueue: {
          ...pack.channelReviewQueue,
          groups: pack.channelReviewQueue.groups.map((group) => ({
            ...group,
            rows: group.rows.slice(0, 30),
          })),
        },
      };
    }
    return reply.header('Cache-Control', 'no-store').send(nicheDashboard);
  });
  app.get('/api/research/monetization', async (_request, reply) => {
    return reply
      .header('Cache-Control', 'no-store')
      .send(buildMonetizationDashboard(options.exportsDir));
  });
  app.get<{ Params: { id: string } }>(
    '/api/research/monetization/report/:id',
    async (request, reply) => {
      const report = readMonetizationReport(options.exportsDir, request.params.id, Date.now());
      if (!report.data) return reply.code(404).send({ error: report.state });
      return reply
        .header('Cache-Control', 'no-store')
        .header('Content-Disposition', 'attachment')
        .send(report.data);
    },
  );
  registerResearchJobs(app, options.exportsDir);
  registerWebSocket(app, ctx);

  app.addHook('onClose', async () => {
    try {
      await ctx.close();
    } finally {
      releaseOwner();
    }
  });

  return { app, ctx };
}
