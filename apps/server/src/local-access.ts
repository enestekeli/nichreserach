import type { FastifyInstance } from 'fastify';

const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function registerLocalAccessGuard(app: FastifyInstance) {
  const port = Number(process.env.HYPE_PORT ?? '5178');
  const origins = new Set<string>();
  for (const host of ['localhost', '127.0.0.1']) {
    for (const localPort of [5178, 5179, port]) {
      if (Number.isInteger(localPort) && localPort > 0 && localPort <= 65535) {
        origins.add(`http://${host}:${localPort}`);
      }
    }
  }
  // Registered before websocket: upgrades pass through the same onRequest hook.
  app.addHook('onRequest', async (request, reply) => {
    const host = request.headers.host;
    const origin = request.headers.origin;
    if (!host || !LOOPBACK_HOST.test(host) || (origin !== undefined && !origins.has(origin))) {
      return reply.code(403).send({ error: 'local_access_only', message: 'Yerel erişim gerekli' });
    }
    if (!SAFE_METHODS.has(request.method) && request.headers['x-hype-local-command'] !== '1') {
      return reply.code(403).send({
        error: 'local_command_required',
        message: 'Yerel komut başlığı gerekli',
      });
    }
  });
}
