import type { FastifyError, FastifyInstance } from 'fastify';
import { requirePartnerApiKey } from '../auth/guards.js';
import { listPublicEvents } from '../events/service.js';
import {
  TicketError,
  getTicketById,
  isValidCardNumber,
  purchaseTicket
} from '../tickets/service.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface PartnerPurchasePayload {
  buyerEmail: string;
  cardNumber: string;
}

function parsePartnerPurchaseBody(
  rawBody: unknown
): PartnerPurchasePayload | null {
  if (
    typeof rawBody !== 'object' ||
    rawBody === null ||
    Array.isArray(rawBody)
  ) {
    return null;
  }

  const body = rawBody as Record<string, unknown>;
  if (typeof body.buyerEmail !== 'string') {
    return null;
  }

  const buyerEmail = body.buyerEmail.trim();
  if (!EMAIL_REGEX.test(buyerEmail)) {
    return null;
  }

  if (!isValidCardNumber(body.cardNumber)) {
    return null;
  }

  return {
    buyerEmail,
    cardNumber: body.cardNumber
  };
}

export async function registerPartnerRoutes(
  app: FastifyInstance
): Promise<void> {
  await app.register(
    async (partnerApp) => {
      // Enforce X-Api-Key onRequest so auth runs BEFORE JSON body parsing,
      // payload validation, or any DB query on all 3 partner routes.
      partnerApp.addHook('onRequest', requirePartnerApiKey);

      partnerApp.setErrorHandler((err, _request, reply) => {
        if (err instanceof TicketError) {
          return reply.status(err.statusCode).send({ error: err.code });
        }

        const fastifyErr = err as FastifyError;
        const code = typeof fastifyErr.code === 'string' ? fastifyErr.code : '';
        if (
          code.startsWith('FST_ERR_CTP_') ||
          fastifyErr.statusCode === 400 ||
          fastifyErr.statusCode === 415 ||
          err instanceof SyntaxError
        ) {
          return reply.status(422).send({ error: 'invalid_request' });
        }

        throw err;
      });

      partnerApp.get('/events', async (_request, reply) => {
        const events = await listPublicEvents(partnerApp.pool);
        return reply.status(200).send(
          events.map((event) => ({
            id: event.id,
            name: event.name,
            startsAt: event.startsAt,
            priceCents: event.priceCents,
            availableSeats: event.availableSeats
          }))
        );
      });

      partnerApp.post<{ Params: { eventId: string } }>(
        '/events/:eventId/purchases',
        async (request, reply) => {
          const payload = parsePartnerPurchaseBody(request.body);
          if (!payload) {
            return reply.status(422).send({ error: 'invalid_request' });
          }

          try {
            const result = await purchaseTicket(
              partnerApp.pool,
              partnerApp.config,
              {
                eventId: request.params.eventId,
                userId: null,
                buyerEmail: payload.buyerEmail,
                cardNumber: payload.cardNumber,
                channel: 'partner'
              }
            );
            return reply.status(202).send({
              ticketId: result.ticketId,
              code: result.code,
              status: result.status
            });
          } catch (err) {
            if (err instanceof TicketError) {
              return reply.status(err.statusCode).send({ error: err.code });
            }
            throw err;
          }
        }
      );

      partnerApp.get<{ Params: { ticketId: string } }>(
        '/tickets/:ticketId',
        async (request, reply) => {
          const ticket = await getTicketById(
            partnerApp.pool,
            request.params.ticketId
          );
          if (!ticket) {
            return reply.status(404).send({ error: 'ticket_not_found' });
          }

          return reply.status(200).send({
            ticketId: ticket.ticketId,
            code: ticket.code,
            eventId: ticket.eventId,
            status: ticket.status,
            checkedIn: ticket.checkedIn
          });
        }
      );
    },
    { prefix: '/api/partner' }
  );
}
