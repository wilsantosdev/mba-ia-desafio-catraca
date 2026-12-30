import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  AuthError,
  SESSION_COOKIE_NAME,
  deleteSession,
  loginUser,
  registerParticipant
} from './service.js';
import {
  requireOrganizer,
  requirePartnerApiKey,
  resolveAuthUser
} from './guards.js';

function setSessionCookie(
  reply: FastifyReply,
  sessionId: string,
  expiresAt: Date
): void {
  reply.setCookie(SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt
  });
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/auth/register', async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    try {
      const { user, sessionId, expiresAt } = await registerParticipant(
        app.pool,
        {
          name: body.name,
          email: body.email,
          password: body.password
        }
      );
      setSessionCookie(reply, sessionId, expiresAt);
      return reply.status(201).send({ user });
    } catch (err) {
      if (err instanceof AuthError) {
        return reply
          .status(err.statusCode)
          .send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  app.post('/api/auth/login', async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    try {
      const { user, sessionId, expiresAt } = await loginUser(app.pool, {
        email: body.email,
        password: body.password
      });
      setSessionCookie(reply, sessionId, expiresAt);
      return reply.status(200).send({ user });
    } catch (err) {
      if (err instanceof AuthError) {
        return reply
          .status(err.statusCode)
          .send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const sessionId = request.cookies?.[SESSION_COOKIE_NAME];
    await deleteSession(app.pool, sessionId);
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return reply.status(204).send();
  });

  app.get('/api/auth/me', async (request, reply) => {
    const user = await resolveAuthUser(request);
    return reply.status(200).send({ user });
  });

  app.get(
    '/api/organizer/ping',
    { preHandler: [requireOrganizer] },
    async (request, reply) => {
      return reply.status(200).send({ ok: true, user: request.authUser });
    }
  );

  app.get(
    '/api/organizer/me',
    { preHandler: [requireOrganizer] },
    async (request, reply) => {
      return reply.status(200).send({ user: request.authUser });
    }
  );

  app.get(
    '/api/partner/ping',
    { preHandler: [requirePartnerApiKey] },
    async (_request, reply) => {
      return reply.status(200).send({ ok: true });
    }
  );
}
