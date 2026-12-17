import { resolve } from 'node:path';
import { openResearchGate, openResearchQueue, RESEARCH_JOB_KINDS } from '@hype/db';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('pipeline') }).strict(),
  z.object({ action: z.literal('enqueue'), kind: z.enum(RESEARCH_JOB_KINDS) }).strict(),
  z.object({ action: z.enum(['retry', 'cancel']), id: z.uuid() }).strict(),
]);

export function registerResearchJobs(app: FastifyInstance, exportsDir: string | undefined) {
  const directory = exportsDir ? resolve(exportsDir, 'monetization') : null;
  app.get('/api/research/jobs', async (_request, reply) => {
    if (!directory) return reply.code(503).send({ error: 'Research workspace unavailable' });
    const queue = openResearchQueue(resolve(directory, 'research-jobs.db'));
    try {
      const gate = openResearchGate(resolve(directory, 'research-gate.db'));
      try {
        const owner = gate.owner();
        return reply.header('Cache-Control', 'no-store').send({
          jobs: queue.list().map(({ token: _token, ...job }) => job),
          owner: owner
            ? { stage: owner.stage, pid: owner.pid, acquiredAt: owner.acquiredAt }
            : null,
        });
      } finally {
        gate.close();
      }
    } finally {
      queue.close();
    }
  });

  app.post('/api/research/jobs', async (request, reply) => {
    // Require a non-simple browser request. Do not expose recovery tokens or arbitrary commands.
    if (request.headers['x-hype-local-command'] !== '1') {
      return reply.code(403).send({ error: 'Local command header required' });
    }
    if (!directory) return reply.code(503).send({ error: 'Research workspace unavailable' });
    const parsed = command.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid research command' });
    const queue = openResearchQueue(resolve(directory, 'research-jobs.db'));
    try {
      const value = parsed.data;
      if (value.action === 'pipeline' || value.action === 'enqueue') {
        try {
          const ids = queue.enqueue(
            value.action === 'pipeline' ? ['scripts', 'media-review', 'benchmark'] : [value.kind],
          );
          return reply.code(201).send({ ids });
        } catch (error) {
          if ((error as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') {
            return reply.code(409).send({ error: 'A stage is already queued or running' });
          }
          throw error;
        }
      }
      const changed = value.action === 'retry' ? queue.retry(value.id) : queue.cancel(value.id);
      if (!changed) return reply.code(409).send({ error: 'Job state does not permit this action' });
      return reply.send({ changed: true });
    } finally {
      queue.close();
    }
  });
}
