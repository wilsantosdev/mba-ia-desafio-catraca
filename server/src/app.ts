import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import type { Pool } from 'pg';
import type { AppConfig } from './config.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerEventRoutes } from './modules/events/routes.js';
import { registerTicketRoutes } from './modules/tickets/routes.js';
import { registerPartnerRoutes } from './modules/partner/routes.js';
import { registerCheckinRoutes } from './modules/checkin/routes.js';
import { registerCancellationRoutes } from './modules/cancellation/routes.js';
import { createGatewayWorker } from './modules/tickets/gateway-worker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface BuildAppOptions {
  pool: Pool;
  config: AppConfig;
  logger?: boolean;
  startGatewayWorker?: boolean;
  gatewayPollIntervalMs?: number;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const {
    pool,
    config,
    logger = false,
    startGatewayWorker = true,
    gatewayPollIntervalMs = 150
  } = options;

  const app = Fastify({ logger });

  app.decorate('pool', pool);
  app.decorate('config', config);
  app.decorateRequest('authUser', null);

  await app.register(cookie, {
    secret: config.sessionSecret
  });

  app.get('/health', async (_request, reply) => {
    await pool.query('SELECT 1');
    return reply.status(200).send({
      status: 'ok',
      gatewayMode: config.gatewayMode
    });
  });

  // Feature route plugins
  await app.register(registerAuthRoutes);
  await app.register(registerEventRoutes);
  await app.register(registerTicketRoutes);
  await app.register(registerPartnerRoutes);
  await app.register(registerCheckinRoutes);
  await app.register(registerCancellationRoutes);

  if (startGatewayWorker) {
    const gatewayWorker = createGatewayWorker(pool, {
      pollIntervalMs: gatewayPollIntervalMs,
      onError: (err) => {
        app.log.error({ err }, 'Gateway worker error');
      }
    });
    gatewayWorker.start();
    app.addHook('onClose', async () => {
      await gatewayWorker.stop();
    });
  }

  // Serve built React frontend in production / container mode
  const webDistPath = [
    path.resolve(__dirname, '../..', 'web', 'dist'),
    path.resolve(__dirname, '../../..', 'web', 'dist')
  ].find((candidate) => fs.existsSync(candidate));
  if (webDistPath) {
    await app.register(fastifyStatic, {
      root: webDistPath,
      prefix: '/'
    });

    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.status(404).send({ error: 'not_found' });
      }
      return reply.sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler(async (_request, reply) => {
      return reply.status(404).send({ error: 'not_found' });
    });
  }

  return app;
}
