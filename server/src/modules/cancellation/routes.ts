import type { FastifyInstance, FastifyReply } from 'fastify';
import { requireOrganizer } from '../auth/guards.js';
import { CancellationError, cancelEvent } from './service.js';

function handleCancellationError(err: unknown, reply: FastifyReply) {
  if (err instanceof CancellationError) {
    return reply
      .status(err.statusCode)
      .send({ error: err.code, message: err.message });
  }
  throw err;
}

export async function registerCancellationRoutes(
  app: FastifyInstance
): Promise<void> {
  app.post<{ Params: { eventId: string } }>(
    '/api/organizer/events/:eventId/cancel',
    { preHandler: [requireOrganizer] },
    async (request, reply) => {
      try {
        const result = await cancelEvent(
          app.pool,
          request.authUser!.id,
          request.params.eventId
        );
        return reply.status(200).send(result);
      } catch (err) {
        return handleCancellationError(err, reply);
      }
    }
  );
}
