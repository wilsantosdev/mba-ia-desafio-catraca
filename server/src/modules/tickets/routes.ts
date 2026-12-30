import type { FastifyInstance, FastifyReply } from 'fastify';
import { requireParticipant } from '../auth/guards.js';
import { TicketError, listUserTickets, purchaseTicket } from './service.js';

function handleTicketError(err: unknown, reply: FastifyReply) {
  if (err instanceof TicketError) {
    return reply
      .status(err.statusCode)
      .send({ error: err.code, message: err.message });
  }
  throw err;
}

export async function registerTicketRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/purchases',
    { preHandler: [requireParticipant] },
    async (request, reply) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      try {
        const result = await purchaseTicket(app.pool, app.config, {
          eventId: request.params.eventId,
          userId: request.authUser!.id,
          buyerEmail: request.authUser!.email,
          cardNumber: body.cardNumber,
          channel: 'web'
        });
        return reply.status(202).send(result);
      } catch (err) {
        return handleTicketError(err, reply);
      }
    }
  );

  app.get(
    '/api/tickets/mine',
    { preHandler: [requireParticipant] },
    async (request, reply) => {
      const tickets = await listUserTickets(app.pool, request.authUser!.id);
      return reply.status(200).send(tickets);
    }
  );
}
