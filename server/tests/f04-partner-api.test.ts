import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { type AppConfig, loadConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { buildApp } from '../src/app.js';

function extractCookieHeader(setCookie: string | string[] | undefined): string {
  if (!setCookie) {
    return '';
  }
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

function futureIso(daysAhead = 7): string {
  return new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000).toISOString();
}

async function waitFor<T>(
  fn: () => Promise<T>,
  predicate: (value: T) => boolean,
  timeoutMs = 5000,
  intervalMs = 50
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastValue = await fn();
  while (!predicate(lastValue)) {
    if (Date.now() >= deadline) {
      return lastValue;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
    lastValue = await fn();
  }
  return lastValue;
}

describe('F04 — API de Parceiros (Contrato Fixo, CF-04, CF-05, CF-06, R07)', () => {
  let pool: Pool;
  let app: FastifyInstance;
  let testConfig: AppConfig;
  let orgACookie: string;
  let partnerKey: string;

  async function loginAs(email: string, password: string): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password }
    });
    expect(res.statusCode).toBe(200);
    return extractCookieHeader(res.headers['set-cookie']);
  }

  async function registerParticipant(prefix: string): Promise<{
    cookie: string;
    userId: string;
    email: string;
  }> {
    const email = `${prefix}.${Date.now()}.${Math.floor(Math.random() * 100000)}@catraca.local`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        name: `Participante ${prefix}`,
        email,
        password: 'Password123!'
      }
    });
    expect(res.statusCode).toBe(201);
    return {
      cookie: extractCookieHeader(res.headers['set-cookie']),
      userId: res.json().user.id as string,
      email
    };
  }

  async function createDraftEvent(opts: {
    name: string;
    capacity: number;
    priceCents: number;
  }): Promise<string> {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/organizer/events',
      headers: { cookie: orgACookie },
      payload: {
        name: opts.name,
        startsAt: futureIso(10),
        location: 'Bar Catraca F04',
        capacity: opts.capacity,
        priceCents: opts.priceCents
      }
    });
    expect(createRes.statusCode).toBe(201);
    return createRes.json().id as string;
  }

  async function publishEvent(eventId: string): Promise<void> {
    const publishRes = await app.inject({
      method: 'POST',
      url: `/api/organizer/events/${eventId}/publish`,
      headers: { cookie: orgACookie }
    });
    expect(publishRes.statusCode).toBe(200);
  }

  async function createPublishedEvent(opts: {
    name: string;
    capacity: number;
    priceCents: number;
  }): Promise<string> {
    const eventId = await createDraftEvent(opts);
    await publishEvent(eventId);
    return eventId;
  }

  beforeAll(async () => {
    const baseConfig = loadConfig();
    testConfig = {
      ...baseConfig,
      gatewayFastMinMs: 120,
      gatewayFastMaxMs: 220,
      gatewaySlowMinMs: 600,
      gatewaySlowMaxMs: 800
    };
    partnerKey = testConfig.partnerApiKey;

    pool = createPool(testConfig.databaseUrl);
    await runMigrations(pool);
    await runSeed(pool);
    app = await buildApp({
      pool,
      config: testConfig,
      startGatewayWorker: true,
      gatewayPollIntervalMs: 50
    });
    await app.ready();

    orgACookie = await loginAs(
      'organizador.a@catraca.local',
      'CatracaOrgA!2026'
    );
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  describe('F04-C1 / CF-04: Autenticação X-Api-Key obrigatória nas 3 rotas', () => {
    it('rejeita ausência de X-Api-Key com 401 {"error":"unauthorized"} nas 3 rotas', async () => {
      const getEvents = await app.inject({
        method: 'GET',
        url: '/api/partner/events'
      });
      expect(getEvents.statusCode).toBe(401);
      expect(getEvents.json()).toEqual({ error: 'unauthorized' });

      const postPurchase = await app.inject({
        method: 'POST',
        url: '/api/partner/events/evt_any/purchases',
        payload: {
          buyerEmail: 'ana@example.com',
          cardNumber: '4000000000000001'
        }
      });
      expect(postPurchase.statusCode).toBe(401);
      expect(postPurchase.json()).toEqual({ error: 'unauthorized' });

      const getTicket = await app.inject({
        method: 'GET',
        url: '/api/partner/tickets/tkt_any'
      });
      expect(getTicket.statusCode).toBe(401);
      expect(getTicket.json()).toEqual({ error: 'unauthorized' });
    });

    it('rejeita X-Api-Key inválida com 401 {"error":"unauthorized"} nas 3 rotas', async () => {
      const headers = { 'x-api-key': 'chave-invalida' };

      const getEvents = await app.inject({
        method: 'GET',
        url: '/api/partner/events',
        headers
      });
      expect(getEvents.statusCode).toBe(401);
      expect(getEvents.json()).toEqual({ error: 'unauthorized' });

      const postPurchase = await app.inject({
        method: 'POST',
        url: '/api/partner/events/evt_any/purchases',
        headers,
        payload: { buyerEmail: 'invalido', cardNumber: '123' }
      });
      expect(postPurchase.statusCode).toBe(401);
      expect(postPurchase.json()).toEqual({ error: 'unauthorized' });

      const getTicket = await app.inject({
        method: 'GET',
        url: '/api/partner/tickets/tkt_any',
        headers
      });
      expect(getTicket.statusCode).toBe(401);
      expect(getTicket.json()).toEqual({ error: 'unauthorized' });
    });

    it('rejeita com 401 ANTES de parsear JSON malformado quando X-Api-Key está ausente ou errada', async () => {
      const missingKeyRes = await app.inject({
        method: 'POST',
        url: '/api/partner/events/evt_any/purchases',
        headers: { 'content-type': 'application/json' },
        payload: '{json-quebrado'
      });
      expect(missingKeyRes.statusCode).toBe(401);
      expect(missingKeyRes.json()).toEqual({ error: 'unauthorized' });

      const wrongKeyRes = await app.inject({
        method: 'POST',
        url: '/api/partner/events/evt_any/purchases',
        headers: {
          'x-api-key': 'errada',
          'content-type': 'application/json'
        },
        payload: '{json-quebrado'
      });
      expect(wrongKeyRes.statusCode).toBe(401);
      expect(wrongKeyRes.json()).toEqual({ error: 'unauthorized' });
    });
  });

  describe('F04-C2 / CF-05: GET /api/partner/events lista apenas publicados com campos exatos e availableSeats real', () => {
    it('exclui rascunhos e cancelados, inclui publicados com campos exatos do contrato e reflete availableSeats', async () => {
      const draftId = await createDraftEvent({
        name: 'F04 Evento Rascunho',
        capacity: 10,
        priceCents: 5000
      });

      const cancelledId = await createPublishedEvent({
        name: 'F04 Evento Cancelado',
        capacity: 10,
        priceCents: 6000
      });
      await pool.query(
        `UPDATE events SET status = 'cancelled', cancelled_at = NOW() WHERE id = $1`,
        [cancelledId]
      );

      const listBeforePublish = await app.inject({
        method: 'GET',
        url: '/api/partner/events',
        headers: { 'x-api-key': partnerKey }
      });
      expect(listBeforePublish.statusCode).toBe(200);
      const eventsBefore = listBeforePublish.json() as Array<
        Record<string, unknown>
      >;
      expect(Array.isArray(eventsBefore)).toBe(true);
      expect(eventsBefore.find((e) => e.id === draftId)).toBeUndefined();
      expect(eventsBefore.find((e) => e.id === cancelledId)).toBeUndefined();

      // Publish the draft event
      await publishEvent(draftId);

      const listAfterPublish = await app.inject({
        method: 'GET',
        url: '/api/partner/events',
        headers: { 'x-api-key': partnerKey }
      });
      expect(listAfterPublish.statusCode).toBe(200);
      const eventsAfter = listAfterPublish.json() as Array<
        Record<string, unknown>
      >;
      const published = eventsAfter.find((e) => e.id === draftId);
      expect(published).toBeDefined();
      expect(Object.keys(published!).sort()).toEqual([
        'availableSeats',
        'id',
        'name',
        'priceCents',
        'startsAt'
      ]);
      expect(published).toMatchObject({
        id: draftId,
        name: 'F04 Evento Rascunho',
        priceCents: 5000,
        availableSeats: 10
      });
      expect(typeof published!.startsAt).toBe('string');
      expect(Number.isNaN(Date.parse(published!.startsAt as string))).toBe(
        false
      );

      // Buying a ticket with declined card (0002) occupies a seat while pending and releases on decline
      const declinedPurchase = await app.inject({
        method: 'POST',
        url: `/api/partner/events/${draftId}/purchases`,
        headers: { 'x-api-key': partnerKey },
        payload: {
          buyerEmail: 'recusado@example.com',
          cardNumber: '4000000000000002'
        }
      });
      expect(declinedPurchase.statusCode).toBe(202);
      const declinedTicketId = declinedPurchase.json().ticketId as string;

      const listWhilePending = await app.inject({
        method: 'GET',
        url: '/api/partner/events',
        headers: { 'x-api-key': partnerKey }
      });
      const pendingEvent = (
        listWhilePending.json() as Array<{ id: string; availableSeats: number }>
      ).find((e) => e.id === draftId);
      expect(pendingEvent?.availableSeats).toBe(9);

      // Wait for gateway decline
      const declinedState = await waitFor(
        async () => {
          const r = await app.inject({
            method: 'GET',
            url: `/api/partner/tickets/${declinedTicketId}`,
            headers: { 'x-api-key': partnerKey }
          });
          return r.json() as { status: string };
        },
        (t) => t.status === 'declined'
      );
      expect(declinedState.status).toBe('declined');

      const listAfterDecline = await app.inject({
        method: 'GET',
        url: '/api/partner/events',
        headers: { 'x-api-key': partnerKey }
      });
      const restoredEvent = (
        listAfterDecline.json() as Array<{ id: string; availableSeats: number }>
      ).find((e) => e.id === draftId);
      expect(restoredEvent?.availableSeats).toBe(10);
    });
  });

  describe('F04-C3 / CF-05: Precedência exata de erro na compra (422 → 404 → 409 → 202)', () => {
    it('retorna 422 {"error":"invalid_request"} antes de verificar existência do evento para payloads inválidos ou JSON malformado', async () => {
      const invalidPayloads: Array<Record<string, unknown>> = [
        { buyerEmail: 'ana@example.com', cardNumber: '123' },
        { buyerEmail: 'ana@example.com', cardNumber: '400000000000000a' },
        { buyerEmail: 'ana@example.com', cardNumber: '40000000000000001' },
        { buyerEmail: 'ana@example.com', cardNumber: 4000000000000001 },
        { buyerEmail: 'ana@example.com' },
        { buyerEmail: '', cardNumber: '4000000000000001' },
        { buyerEmail: 'sem-arroba', cardNumber: '4000000000000001' },
        { buyerEmail: 'sem-dominio@localhost', cardNumber: '4000000000000001' },
        { buyerEmail: 'com espaco@example.com', cardNumber: '4000000000000001' },
        { cardNumber: '4000000000000001' },
        {}
      ];

      for (const payload of invalidPayloads) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/partner/events/evt_inexistente/purchases',
          headers: { 'x-api-key': partnerKey },
          payload
        });
        expect(res.statusCode).toBe(422);
        expect(res.json()).toEqual({ error: 'invalid_request' });
      }

      // Malformed JSON with valid X-Api-Key
      const malformedRes = await app.inject({
        method: 'POST',
        url: '/api/partner/events/evt_inexistente/purchases',
        headers: {
          'x-api-key': partnerKey,
          'content-type': 'application/json'
        },
        payload: '{"buyerEmail":"ana@example.com", broken'
      });
      expect(malformedRes.statusCode).toBe(422);
      expect(malformedRes.json()).toEqual({ error: 'invalid_request' });

      // Empty JSON body with content-type application/json
      const emptyJsonRes = await app.inject({
        method: 'POST',
        url: '/api/partner/events/evt_inexistente/purchases',
        headers: {
          'x-api-key': partnerKey,
          'content-type': 'application/json'
        },
        payload: ''
      });
      expect(emptyJsonRes.statusCode).toBe(422);
      expect(emptyJsonRes.json()).toEqual({ error: 'invalid_request' });

      // Unsupported media type
      const textPlainRes = await app.inject({
        method: 'POST',
        url: '/api/partner/events/evt_inexistente/purchases',
        headers: {
          'x-api-key': partnerKey,
          'content-type': 'text/plain'
        },
        payload: 'not json'
      });
      expect(textPlainRes.statusCode).toBe(422);
      expect(textPlainRes.json()).toEqual({ error: 'invalid_request' });

      // Non-object JSON (array)
      const arrayJsonRes = await app.inject({
        method: 'POST',
        url: '/api/partner/events/evt_inexistente/purchases',
        headers: {
          'x-api-key': partnerKey,
          'content-type': 'application/json'
        },
        payload: '[]'
      });
      expect(arrayJsonRes.statusCode).toBe(422);
      expect(arrayJsonRes.json()).toEqual({ error: 'invalid_request' });
    });

    it('retorna 404 {"error":"event_not_available"} para evento inexistente, rascunho ou cancelado', async () => {
      const validBody = {
        buyerEmail: 'comprador@example.com',
        cardNumber: '4000000000000001'
      };

      const nonexistentRes = await app.inject({
        method: 'POST',
        url: '/api/partner/events/evt_inexistente/purchases',
        headers: { 'x-api-key': partnerKey },
        payload: validBody
      });
      expect(nonexistentRes.statusCode).toBe(404);
      expect(nonexistentRes.json()).toEqual({ error: 'event_not_available' });

      const draftId = await createDraftEvent({
        name: 'F04 Draft Purchase Check',
        capacity: 5,
        priceCents: 4000
      });
      const draftRes = await app.inject({
        method: 'POST',
        url: `/api/partner/events/${draftId}/purchases`,
        headers: { 'x-api-key': partnerKey },
        payload: validBody
      });
      expect(draftRes.statusCode).toBe(404);
      expect(draftRes.json()).toEqual({ error: 'event_not_available' });

      const cancelledId = await createPublishedEvent({
        name: 'F04 Cancelled Purchase Check',
        capacity: 5,
        priceCents: 4000
      });
      await pool.query(
        `UPDATE events SET status = 'cancelled', cancelled_at = NOW() WHERE id = $1`,
        [cancelledId]
      );
      const cancelledRes = await app.inject({
        method: 'POST',
        url: `/api/partner/events/${cancelledId}/purchases`,
        headers: { 'x-api-key': partnerKey },
        payload: validBody
      });
      expect(cancelledRes.statusCode).toBe(404);
      expect(cancelledRes.json()).toEqual({ error: 'event_not_available' });
    });

    it('retorna 202 com pending para compra válida e 409 {"error":"sold_out"} quando esgotado', async () => {
      const eventId = await createPublishedEvent({
        name: 'F04 Evento Lotacao 1',
        capacity: 1,
        priceCents: 7500
      });

      const okRes = await app.inject({
        method: 'POST',
        url: `/api/partner/events/${eventId}/purchases`,
        headers: { 'x-api-key': partnerKey },
        payload: {
          buyerEmail: 'ana@example.com',
          cardNumber: '4000000000000001'
        }
      });
      expect(okRes.statusCode).toBe(202);
      const okBody = okRes.json() as Record<string, unknown>;
      expect(Object.keys(okBody).sort()).toEqual([
        'code',
        'status',
        'ticketId'
      ]);
      expect(okBody.status).toBe('pending');
      expect(typeof okBody.ticketId).toBe('string');
      expect(typeof okBody.code).toBe('string');

      // Verify DB metadata: channel='partner', user_id=NULL, price_cents snapshot
      const dbRow = await pool.query<{
        user_id: string | null;
        channel: string;
        price_cents: number;
        buyer_email: string;
      }>(
        `SELECT user_id, channel, price_cents, buyer_email FROM tickets WHERE id = $1`,
        [okBody.ticketId]
      );
      expect(dbRow.rows[0]).toEqual({
        user_id: null,
        channel: 'partner',
        price_cents: 7500,
        buyer_email: 'ana@example.com'
      });

      // Second purchase on sold-out event -> 409 sold_out
      const soldOutRes = await app.inject({
        method: 'POST',
        url: `/api/partner/events/${eventId}/purchases`,
        headers: { 'x-api-key': partnerKey },
        payload: {
          buyerEmail: 'bruno@example.com',
          cardNumber: '4000000000000001'
        }
      });
      expect(soldOutRes.statusCode).toBe(409);
      expect(soldOutRes.json()).toEqual({ error: 'sold_out' });

      // Invalid payload on sold-out event STILL returns 422 before 409
      const invalidOnSoldOut = await app.inject({
        method: 'POST',
        url: `/api/partner/events/${eventId}/purchases`,
        headers: { 'x-api-key': partnerKey },
        payload: {
          buyerEmail: 'bruno@example.com',
          cardNumber: '123'
        }
      });
      expect(invalidOnSoldOut.statusCode).toBe(422);
      expect(invalidOnSoldOut.json()).toEqual({ error: 'invalid_request' });
    });
  });

  describe('F04-C4 / CF-06: GET /api/partner/tickets/:ticketId consulta qualquer canal e retorna 404 ticket_not_found', () => {
    it('retorna ingresso comprado pela API de parceiros e ingresso comprado pela vitrine com campos exatos, e 404 para inexistente', async () => {
      const eventId = await createPublishedEvent({
        name: 'F04 Consulta Canais',
        capacity: 5,
        priceCents: 9000
      });

      // 1. Partner channel ticket
      const partnerPurchase = await app.inject({
        method: 'POST',
        url: `/api/partner/events/${eventId}/purchases`,
        headers: { 'x-api-key': partnerKey },
        payload: {
          buyerEmail: 'parceiro.ticket@example.com',
          cardNumber: '4000000000000001'
        }
      });
      expect(partnerPurchase.statusCode).toBe(202);
      const partnerTicket = partnerPurchase.json() as {
        ticketId: string;
        code: string;
      };

      // 2. Storefront (web) channel ticket
      const participant = await registerParticipant('f04web');
      const webPurchase = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: participant.cookie },
        payload: { cardNumber: '4000000000000001' }
      });
      expect(webPurchase.statusCode).toBe(202);
      const webTicket = webPurchase.json() as {
        ticketId: string;
        code: string;
      };

      // Wait until both tickets are confirmed by gateway worker
      const confirmedPartner = await waitFor(
        async () => {
          const r = await app.inject({
            method: 'GET',
            url: `/api/partner/tickets/${partnerTicket.ticketId}`,
            headers: { 'x-api-key': partnerKey }
          });
          expect(r.statusCode).toBe(200);
          return r.json() as Record<string, unknown>;
        },
        (t) => t.status === 'confirmed'
      );

      expect(Object.keys(confirmedPartner).sort()).toEqual([
        'checkedIn',
        'code',
        'eventId',
        'status',
        'ticketId'
      ]);
      expect(confirmedPartner).toEqual({
        ticketId: partnerTicket.ticketId,
        code: partnerTicket.code,
        eventId,
        status: 'confirmed',
        checkedIn: false
      });

      const confirmedWeb = await waitFor(
        async () => {
          const r = await app.inject({
            method: 'GET',
            url: `/api/partner/tickets/${webTicket.ticketId}`,
            headers: { 'x-api-key': partnerKey }
          });
          expect(r.statusCode).toBe(200);
          return r.json() as Record<string, unknown>;
        },
        (t) => t.status === 'confirmed'
      );

      expect(Object.keys(confirmedWeb).sort()).toEqual([
        'checkedIn',
        'code',
        'eventId',
        'status',
        'ticketId'
      ]);
      expect(confirmedWeb).toEqual({
        ticketId: webTicket.ticketId,
        code: webTicket.code,
        eventId,
        status: 'confirmed',
        checkedIn: false
      });

      // Verify checkedIn: true is reflected accurately
      await pool.query(`UPDATE tickets SET checked_in = TRUE WHERE id = $1`, [
        webTicket.ticketId
      ]);
      const checkedInRes = await app.inject({
        method: 'GET',
        url: `/api/partner/tickets/${webTicket.ticketId}`,
        headers: { 'x-api-key': partnerKey }
      });
      expect(checkedInRes.statusCode).toBe(200);
      expect(checkedInRes.json()).toEqual({
        ticketId: webTicket.ticketId,
        code: webTicket.code,
        eventId,
        status: 'confirmed',
        checkedIn: true
      });

      // 3. Nonexistent ticket -> 404 ticket_not_found
      const notFoundRes = await app.inject({
        method: 'GET',
        url: '/api/partner/tickets/tkt_inexistente',
        headers: { 'x-api-key': partnerKey }
      });
      expect(notFoundRes.statusCode).toBe(404);
      expect(notFoundRes.json()).toEqual({ error: 'ticket_not_found' });
    });
  });

  describe('F04-C5 / CF-06 / R07: Concorrência 30 compras simultâneas em lotação 5 (2 rodadas)', () => {
    it('retorna exatamente 5×202 e 25×409 em 2 rodadas independentes e confirma 5 ingressos com availableSeats=0', async () => {
      for (const round of [1, 2]) {
        const eventId = await createPublishedEvent({
          name: `F04 Concorrencia Rodada ${round}`,
          capacity: 5,
          priceCents: 10000
        });

        const requests = Array.from({ length: 30 }, (_, idx) =>
          app.inject({
            method: 'POST',
            url: `/api/partner/events/${eventId}/purchases`,
            headers: { 'x-api-key': partnerKey },
            payload: {
              buyerEmail: `load.r${round}.${idx}@example.com`,
              cardNumber: '4000000000000001'
            }
          })
        );

        const responses = await Promise.all(requests);
        const accepted = responses.filter((r) => r.statusCode === 202);
        const soldOut = responses.filter((r) => r.statusCode === 409);

        expect(accepted).toHaveLength(5);
        expect(soldOut).toHaveLength(25);

        for (const r of soldOut) {
          expect(r.json()).toEqual({ error: 'sold_out' });
        }

        const ticketIds = new Set<string>();
        const codes = new Set<string>();
        for (const r of accepted) {
          const body = r.json() as {
            ticketId: string;
            code: string;
            status: string;
          };
          expect(body.status).toBe('pending');
          ticketIds.add(body.ticketId);
          codes.add(body.code);
        }
        expect(ticketIds.size).toBe(5);
        expect(codes.size).toBe(5);

        // Wait until all 5 tickets are confirmed by gateway worker
        const confirmedTickets = await waitFor(
          async () => {
            const statuses = await Promise.all(
              [...ticketIds].map(async (id) => {
                const res = await app.inject({
                  method: 'GET',
                  url: `/api/partner/tickets/${id}`,
                  headers: { 'x-api-key': partnerKey }
                });
                return res.json() as { status: string };
              })
            );
            return statuses;
          },
          (list) => list.every((t) => t.status === 'confirmed')
        );

        expect(confirmedTickets.every((t) => t.status === 'confirmed')).toBe(
          true
        );

        // Verify availableSeats === 0 in GET /api/partner/events
        const eventsRes = await app.inject({
          method: 'GET',
          url: '/api/partner/events',
          headers: { 'x-api-key': partnerKey }
        });
        const eventInList = (
          eventsRes.json() as Array<{ id: string; availableSeats: number }>
        ).find((e) => e.id === eventId);
        expect(eventInList?.availableSeats).toBe(0);

        // Verify exact row count in DB
        const dbCount = await pool.query<{ total: number; confirmed: number }>(
          `SELECT
             COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed
           FROM tickets
           WHERE event_id = $1`,
          [eventId]
        );
        expect(dbCount.rows[0]).toEqual({ total: 5, confirmed: 5 });
      }
    });
  });
});
