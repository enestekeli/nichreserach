import websocket from '@fastify/websocket';
import { LocalJobRequestSchema, MarketPlanEditSchema, ScheduleRequestSchema } from '@hype/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { AppContext } from './composition.js';
import { readIntelligence } from './intelligence-dashboard.js';
import { LocalJobManager, runLocalStep } from './local-jobs.js';
import { LocalSchedule } from './local-schedule.js';
import { MarketPlanConflict, readMarketPlan, saveMarketPlan } from './market-plan-editor.js';
import { registerRoutes } from './routes.js';
import { registerWebSocket } from './ws/handler.js';

export interface CreateAppOptions {
  dbPath: string;
  exportsDir?: string;
  repoRoot?: string;
  /** pino seçenekleri; testlerde `false` verilerek susturulur. */
  logger?: object | boolean;
}

export interface CreatedApp {
  app: FastifyInstance;
  ctx: AppContext;
}

export async function createApp(options: CreateAppOptions): Promise<CreatedApp> {
  const app = Fastify({ logger: options.logger ?? true });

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

  const ctx = new AppContext({ dbPath: options.dbPath, logger: app.log });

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

  await app.register(websocket);
  registerRoutes(app, ctx);
  app.get('/api/intelligence', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return readIntelligence(options.exportsDir);
  });
  const runner = options.repoRoot ? runLocalStep(options.repoRoot, options.dbPath) : null;
  const jobs = runner
    ? new LocalJobManager(async (step, signal, output) => {
        if (step === 'probe') {
          if (!options.exportsDir) throw new Error('Market exports disabled');
          await ctx.probeMarket(options.exportsDir, signal, output);
        } else {
          await runner(step, signal, output);
        }
      })
    : null;
  const schedule = jobs ? new LocalSchedule(jobs) : null;
  schedule?.start();
  app.get('/api/intelligence/jobs', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return {
      enabled: jobs !== null,
      job: jobs?.snapshot() ?? null,
      schedule: schedule?.snapshot() ?? null,
    };
  });
  app.post('/api/intelligence/jobs', async (request, reply) => {
    if (request.headers['x-hype-local-job'] !== '1') {
      return reply.code(403).send({ error: 'local_request_required' });
    }
    if (!jobs) return reply.code(503).send({ error: 'jobs_disabled' });
    const parsed = LocalJobRequestSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_job' });
    if (parsed.data.kind === 'probe' && ctx.isBusy) {
      return reply.code(409).send({ error: 'radar_active' });
    }
    const job = jobs.start(parsed.data.kind);
    if (!job) return reply.code(409).send({ error: 'job_active' });
    return reply.code(202).send(job);
  });
  app.put('/api/intelligence/schedule', async (request, reply) => {
    if (request.headers['x-hype-local-job'] !== '1') {
      return reply.code(403).send({ error: 'local_request_required' });
    }
    if (!schedule) return reply.code(503).send({ error: 'jobs_disabled' });
    const parsed = ScheduleRequestSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_schedule' });
    schedule.setEnabled(parsed.data.enabled);
    return schedule.snapshot();
  });
  app.post('/api/intelligence/jobs/cancel', async (request, reply) => {
    if (request.headers['x-hype-local-job'] !== '1') {
      return reply.code(403).send({ error: 'local_request_required' });
    }
    if (!jobs?.cancel()) return reply.code(409).send({ error: 'no_active_job' });
    return reply.send(jobs.snapshot());
  });
  app.get('/api/intelligence/market-plan', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!options.exportsDir) return reply.code(503).send({ error: 'plan_disabled' });
    return readMarketPlan(options.exportsDir);
  });
  app.put('/api/intelligence/market-plan', async (request, reply) => {
    if (request.headers['x-hype-local-job'] !== '1') {
      return reply.code(403).send({ error: 'local_request_required' });
    }
    if (!options.exportsDir) return reply.code(503).send({ error: 'plan_disabled' });
    const parsed = MarketPlanEditSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_plan_edit' });
    if (jobs?.isActive) return reply.code(409).send({ error: 'job_active' });
    try {
      return saveMarketPlan(options.exportsDir, parsed.data);
    } catch (error) {
      if (error instanceof MarketPlanConflict) {
        return reply.code(409).send({ error: error.message });
      }
      throw error;
    }
  });
  registerWebSocket(app, ctx);

  app.addHook('onClose', async () => {
    schedule?.close();
    await jobs?.close();
    await ctx.close();
  });

  return { app, ctx };
}
