import type { FastifyInstance, FastifyReply } from 'fastify';
import { requireOrganizer } from '../auth/guards.js';
import {
  EventError,
  createEvent,
  getOrganizerEvent,
  getPublicEvent,
  listOrganizerEvents,
  listPublicEvents,
  publishEvent,
  updateEvent
} from './service.js';

function handleEventError(err: unknown, reply: FastifyReply) {
  if (err instanceof EventError) {
    return reply
      .status(err.statusCode)
      .send({ error: err.code, message: err.message });
  }
  throw err;
}

export async function registerEventRoutes(app: FastifyInstance): Promise<void> {
  // Public storefront routes (only published events)
  app.get('/api/events', async (_request, reply) => {
    const events = await listPublicEvents(app.pool);
    return reply.status(200).send(events);
  });

  app.get<{ Params: { eventId: string } }>(
    '/api/events/:eventId',
    async (request, reply) => {
      const event = await getPublicEvent(app.pool, request.params.eventId);
      if (!event) {
        return reply.status(404).send({
          error: 'event_not_found',
          message: 'Evento não encontrado.'
        });
      }
      return reply.status(200).send(event);
    }
  );

  // Organizer-only routes (strict R13 ownership isolation)
  app.get(
    '/api/organizer/events',
    { preHandler: [requireOrganizer] },
    async (request, reply) => {
      const events = await listOrganizerEvents(app.pool, request.authUser!.id);
      return reply.status(200).send(events);
    }
  );

  app.post(
    '/api/organizer/events',
    { preHandler: [requireOrganizer] },
    async (request, reply) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      try {
        const event = await createEvent(app.pool, request.authUser!.id, {
          name: body.name,
          startsAt: body.startsAt,
          location: body.location,
          capacity: body.capacity,
          priceCents: body.priceCents
        });
        return reply.status(201).send(event);
      } catch (err) {
        return handleEventError(err, reply);
      }
    }
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/organizer/events/:eventId',
    { preHandler: [requireOrganizer] },
    async (request, reply) => {
      try {
        const event = await getOrganizerEvent(
          app.pool,
          request.authUser!.id,
          request.params.eventId
        );
        return reply.status(200).send(event);
      } catch (err) {
        return handleEventError(err, reply);
      }
    }
  );

  app.patch<{ Params: { eventId: string } }>(
    '/api/organizer/events/:eventId',
    { preHandler: [requireOrganizer] },
    async (request, reply) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      try {
        const event = await updateEvent(
          app.pool,
          request.authUser!.id,
          request.params.eventId,
          {
            name: body.name,
            startsAt: body.startsAt,
            location: body.location,
            capacity: body.capacity,
            priceCents: body.priceCents
          }
        );
        return reply.status(200).send(event);
      } catch (err) {
        return handleEventError(err, reply);
      }
    }
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/organizer/events/:eventId/publish',
    { preHandler: [requireOrganizer] },
    async (request, reply) => {
      try {
        const event = await publishEvent(
          app.pool,
          request.authUser!.id,
          request.params.eventId
        );
        return reply.status(200).send(event);
      } catch (err) {
        return handleEventError(err, reply);
      }
    }
  );
}
