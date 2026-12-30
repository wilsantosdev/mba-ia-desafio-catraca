import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import type { AppConfig } from '../../config.js';
import {
  type AuthUser,
  SESSION_COOKIE_NAME,
  getSessionUser
} from './service.js';

declare module 'fastify' {
  interface FastifyInstance {
    pool: Pool;
    config: AppConfig;
  }

  interface FastifyRequest {
    authUser: AuthUser | null;
  }
}

export function isValidPartnerApiKey(
  provided: string | undefined,
  expected: string
): boolean {
  if (!provided || !expected) {
    return false;
  }
  const providedDigest = crypto.createHash('sha256').update(provided).digest();
  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

export async function resolveAuthUser(
  request: FastifyRequest
): Promise<AuthUser | null> {
  if (request.authUser) {
    return request.authUser;
  }

  const sessionId = request.cookies?.[SESSION_COOKIE_NAME];
  if (!sessionId) {
    request.authUser = null;
    return null;
  }

  const user = await getSessionUser(request.server.pool, sessionId);
  request.authUser = user;
  return user;
}

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const user = await resolveAuthUser(request);
  if (!user) {
    return reply.status(401).send({
      error: 'unauthorized',
      message: 'Autenticação obrigatória.'
    });
  }
}

export async function requireParticipant(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const user = await resolveAuthUser(request);
  if (!user) {
    return reply.status(401).send({
      error: 'unauthorized',
      message: 'Autenticação obrigatória.'
    });
  }
  if (user.role !== 'participant') {
    return reply.status(403).send({
      error: 'forbidden',
      message: 'Acesso restrito a participantes.'
    });
  }
}

export async function requireOrganizer(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const user = await resolveAuthUser(request);
  if (!user) {
    return reply.status(401).send({
      error: 'unauthorized',
      message: 'Autenticação obrigatória.'
    });
  }
  if (user.role !== 'organizer') {
    return reply.status(403).send({
      error: 'forbidden',
      message: 'Acesso negado.'
    });
  }
}

export async function requirePartnerApiKey(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const headerValue = request.headers['x-api-key'];
  const provided = typeof headerValue === 'string' ? headerValue : undefined;
  const expected =
    request.server?.config?.partnerApiKey ??
    process.env.PARTNER_API_KEY ??
    'catraca-partner-key-dev-2026';

  if (!isValidPartnerApiKey(provided, expected)) {
    return reply.status(401).send({ error: 'unauthorized' });
  }
}
