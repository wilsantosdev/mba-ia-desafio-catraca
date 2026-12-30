import type { FastifyInstance, FastifyReply } from 'fastify';
import { requireOrganizer } from '../auth/guards.js';
import {
  CheckinError,
  getEventDashboard,
  performCheckIn
} from './service.js';

function handleCheckinError(err: unknown, reply: FastifyReply) {
  if (err instanceof CheckinError) {
    return reply.status(err.statusCode).send({ error: err.code });
  }
  throw err;
}

export async function registerCheckinRoutes(
  app: FastifyInstance
): Promise<void> {
  app.post<{ Params: { eventId: string } }>(
    '/api/organizer/events/:eventId/check-in',
    { preHandler: [requireOrganizer] },
    async (request, reply) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      try {
        const result = await performCheckIn(
          app.pool,
          request.authUser!.id,
          request.params.eventId,
          body.code
        );
        return reply.status(200).send(result);
      } catch (err) {
        return handleCheckinError(err, reply);
      }
    }
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/organizer/events/:eventId/dashboard',
    { preHandler: [requireOrganizer] },
    async (request, reply) => {
      try {
        const dashboard = await getEventDashboard(
          app.pool,
          request.authUser!.id,
          request.params.eventId
        );
        return reply.status(200).send(dashboard);
      } catch (err) {
        return handleCheckinError(err, reply);
      }
    }
  );
}
