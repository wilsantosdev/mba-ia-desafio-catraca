import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { type AppConfig, loadConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { buildApp } from '../src/app.js';
import {
  determineGatewayDecision,
  getTicketById,
  isValidCardNumber
} from '../src/modules/tickets/service.js';

function extractCookieHeader(setCookie: string | string[] | undefined): string {
  if (!setCookie) {
    return '';
  }
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

function futureIso(daysAhead = 5): string {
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

describe('F03 — Motor de Compras, Concorrência (R07), Gateway Assíncrono & Meus Ingressos', () => {
  let pool: Pool;
  let app: FastifyInstance;
  let testConfig: AppConfig;
  let orgACookie: string;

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

  async function createAndPublishEvent(opts: {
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
        location: 'Casa Catraca',
        capacity: opts.capacity,
        priceCents: opts.priceCents
      }
    });
    expect(createRes.statusCode).toBe(201);
    const eventId = createRes.json().id as string;

    const publishRes = await app.inject({
      method: 'POST',
      url: `/api/organizer/events/${eventId}/publish`,
      headers: { cookie: orgACookie }
    });
    expect(publishRes.statusCode).toBe(200);

    return eventId;
  }

  beforeAll(async () => {
    const baseConfig = loadConfig();
    testConfig = {
      ...baseConfig,
      gatewayFastMinMs: 150,
      gatewayFastMaxMs: 250,
      gatewaySlowMinMs: 600,
      gatewaySlowMaxMs: 800
    };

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

  describe('Regras de cartão e intervalos padrão do gateway simulado (R06, R08)', () => {
    it('valida cartões de exatamente 16 dígitos numéricos', () => {
      expect(isValidCardNumber('4000000000000001')).toBe(true);
      expect(isValidCardNumber('0000000000009999')).toBe(true);
      expect(isValidCardNumber('123')).toBe(false);
      expect(isValidCardNumber('400000000000000')).toBe(false);
      expect(isValidCardNumber('40000000000000011')).toBe(false);
      expect(isValidCardNumber('4000-0000-0000-0001')).toBe(false);
      expect(isValidCardNumber('400000000000000a')).toBe(false);
      expect(isValidCardNumber(4000000000000001)).toBe(false);
      expect(isValidCardNumber(null)).toBe(false);
      expect(isValidCardNumber(undefined)).toBe(false);
    });

    it('usa intervalos padrão do brief (2–5s rápidos e 30–40s lentos) no loadConfig()', () => {
      const savedFastMin = process.env.GATEWAY_FAST_MIN_MS;
      const savedFastMax = process.env.GATEWAY_FAST_MAX_MS;
      const savedSlowMin = process.env.GATEWAY_SLOW_MIN_MS;
      const savedSlowMax = process.env.GATEWAY_SLOW_MAX_MS;
      delete process.env.GATEWAY_FAST_MIN_MS;
      delete process.env.GATEWAY_FAST_MAX_MS;
      delete process.env.GATEWAY_SLOW_MIN_MS;
      delete process.env.GATEWAY_SLOW_MAX_MS;

      try {
        const defaultCfg = loadConfig();
        expect(defaultCfg.gatewayFastMinMs).toBeGreaterThanOrEqual(2000);
        expect(defaultCfg.gatewayFastMaxMs).toBeLessThanOrEqual(5000);
        expect(defaultCfg.gatewayFastMinMs).toBeLessThanOrEqual(
          defaultCfg.gatewayFastMaxMs
        );
        expect(defaultCfg.gatewaySlowMinMs).toBeGreaterThanOrEqual(30000);
        expect(defaultCfg.gatewaySlowMaxMs).toBeLessThanOrEqual(40000);
        expect(defaultCfg.gatewaySlowMinMs).toBeLessThanOrEqual(
          defaultCfg.gatewaySlowMaxMs
        );

        const d1 = determineGatewayDecision('4000000000000001', defaultCfg);
        expect(d1.outcome).toBe('confirmed');
        expect(d1.delayMs).toBeGreaterThanOrEqual(2000);
        expect(d1.delayMs).toBeLessThanOrEqual(5000);

        const d2 = determineGatewayDecision('4000000000000002', defaultCfg);
        expect(d2.outcome).toBe('declined');
        expect(d2.delayMs).toBeGreaterThanOrEqual(2000);
        expect(d2.delayMs).toBeLessThanOrEqual(5000);

        const d3 = determineGatewayDecision('4000000000000003', defaultCfg);
        expect(d3.outcome).toBe('confirmed');
        expect(d3.delayMs).toBeGreaterThanOrEqual(30000);
        expect(d3.delayMs).toBeLessThanOrEqual(40000);

        const d4 = determineGatewayDecision('4000000000000004', defaultCfg);
        expect(d4.outcome).toBe('declined');
        expect(d4.delayMs).toBeGreaterThanOrEqual(30000);
        expect(d4.delayMs).toBeLessThanOrEqual(40000);

        const dOther = determineGatewayDecision('4000000000009876', defaultCfg);
        expect(dOther.outcome).toBe('declined');
        expect(dOther.delayMs).toBeGreaterThanOrEqual(2000);
        expect(dOther.delayMs).toBeLessThanOrEqual(5000);
      } finally {
        if (savedFastMin !== undefined) {
          process.env.GATEWAY_FAST_MIN_MS = savedFastMin;
        }
        if (savedFastMax !== undefined) {
          process.env.GATEWAY_FAST_MAX_MS = savedFastMax;
        }
        if (savedSlowMin !== undefined) {
          process.env.GATEWAY_SLOW_MIN_MS = savedSlowMin;
        }
        if (savedSlowMax !== undefined) {
          process.env.GATEWAY_SLOW_MAX_MS = savedSlowMax;
        }
      }
    });
  });

  describe('F03-AC1 / F03-AC4 / F03-C1 / CF-02 — Compra imediata pending, reserva vaga e confirma com 0001', () => {
    it('responde 202 pending imediatamente, reserva vaga, confirma com 0001 e lista em Meus ingressos', async () => {
      const eventId = await createAndPublishEvent({
        name: 'Show F03 Aprovação',
        capacity: 2,
        priceCents: 10000
      });
      const participant = await registerParticipant('f03_c1');

      // Visitor and organizer cannot buy via web participant endpoint or list /api/tickets/mine
      const visitorBuy = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        payload: { cardNumber: '4000000000000001' }
      });
      expect(visitorBuy.statusCode).toBe(401);

      const orgBuy = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: orgACookie },
        payload: { cardNumber: '4000000000000001' }
      });
      expect(orgBuy.statusCode).toBe(403);

      const visitorMine = await app.inject({
        method: 'GET',
        url: '/api/tickets/mine'
      });
      expect(visitorMine.statusCode).toBe(401);

      // Participant purchases ticket with card ending 0001
      const startedAt = Date.now();
      const buyRes = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: participant.cookie },
        payload: { cardNumber: '4000000000000001' }
      });
      const elapsedMs = Date.now() - startedAt;

      expect(buyRes.statusCode).toBe(202);
      // Must return immediately without waiting for gateway (R06)
      expect(elapsedMs).toBeLessThan(testConfig.gatewayFastMinMs);

      const body = buyRes.json() as {
        ticketId: string;
        code: string;
        status: string;
      };
      expect(body.ticketId).toMatch(/^tkt_[a-z0-9]{12}$/);
      expect(body.code).toMatch(/^[A-Z0-9]{8}$/);
      expect(body.status).toBe('pending');

      // Seat is already reserved while pending (R05)
      const eventsBefore = await app.inject({
        method: 'GET',
        url: '/api/events'
      });
      const evtBefore = (
        eventsBefore.json() as Array<{ id: string; availableSeats: number }>
      ).find((e) => e.id === eventId);
      expect(evtBefore?.availableSeats).toBe(1);

      // Ticket immediately appears in /api/tickets/mine as pending
      const mineBefore = await app.inject({
        method: 'GET',
        url: '/api/tickets/mine',
        headers: { cookie: participant.cookie }
      });
      expect(mineBefore.statusCode).toBe(200);
      const mineListBefore = mineBefore.json() as Array<Record<string, unknown>>;
      expect(mineListBefore).toHaveLength(1);
      expect(mineListBefore[0]).toMatchObject({
        ticketId: body.ticketId,
        eventId,
        eventName: 'Show F03 Aprovação',
        status: 'pending',
        code: body.code,
        priceCents: 10000,
        checkedIn: false
      });

      // Wait for async gateway worker to confirm ticket
      const confirmedDetail = await waitFor(
        () => getTicketById(pool, body.ticketId),
        (t) => t?.status === 'confirmed',
        3000
      );
      expect(confirmedDetail).toMatchObject({
        ticketId: body.ticketId,
        code: body.code,
        eventId,
        status: 'confirmed',
        checkedIn: false,
        priceCents: 10000,
        channel: 'web',
        buyerEmail: participant.email,
        userId: participant.userId
      });

      // /api/tickets/mine reflects confirmed status (R09)
      const mineAfter = await app.inject({
        method: 'GET',
        url: '/api/tickets/mine',
        headers: { cookie: participant.cookie }
      });
      expect(mineAfter.statusCode).toBe(200);
      expect(mineAfter.json()[0]).toMatchObject({
        ticketId: body.ticketId,
        status: 'confirmed',
        code: body.code,
        eventName: 'Show F03 Aprovação'
      });

      // Available seats remains 1
      const evtAfter = await app.inject({
        method: 'GET',
        url: `/api/events/${eventId}`
      });
      expect(evtAfter.json().availableSeats).toBe(1);

      // Non-existent ticket returns null
      expect(await getTicketById(pool, 'tkt_nonexistent')).toBeNull();
    });
  });

  describe('F03-AC2 / F03-C2 — Validação de cartão 16 dígitos e recusa liberando vaga (R05, R08)', () => {
    it('rejeita cartão inválido com 422 sem criar ingresso e libera vaga em recusas 0002, 0004 e outro final', async () => {
      const eventId = await createAndPublishEvent({
        name: 'Workshop F03 Recusas',
        capacity: 1,
        priceCents: 8000
      });
      const participant = await registerParticipant('f03_c2');

      // Invalid card -> 422 invalid_request, zero tickets created
      const badCardRes = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: participant.cookie },
        payload: { cardNumber: '123' }
      });
      expect(badCardRes.statusCode).toBe(422);
      expect(badCardRes.json().error).toBe('invalid_request');

      const ticketCountAfterBad = await pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM tickets WHERE event_id = $1`,
        [eventId]
      );
      expect(ticketCountAfterBad.rows[0]?.count).toBe(0);

      // Test 0002 (fast decline), unknown ending 5555 (fast decline), and 0004 (slow decline)
      const declineCards = [
        '4000000000000002',
        '4000000000005555',
        '4000000000000004'
      ];

      for (const cardNumber of declineCards) {
        const res = await app.inject({
          method: 'POST',
          url: `/api/events/${eventId}/purchases`,
          headers: { cookie: participant.cookie },
          payload: { cardNumber }
        });
        expect(res.statusCode).toBe(202);
        const { ticketId } = res.json() as { ticketId: string };

        // Immediately occupied -> availableSeats = 0
        const evtDuring = await app.inject({
          method: 'GET',
          url: `/api/events/${eventId}`
        });
        expect(evtDuring.json().availableSeats).toBe(0);

        // Concurrent/immediate second purchase while pending -> 409 sold_out
        const soldOutWhilePending = await app.inject({
          method: 'POST',
          url: `/api/events/${eventId}/purchases`,
          headers: { cookie: participant.cookie },
          payload: { cardNumber: '4000000000000001' }
        });
        expect(soldOutWhilePending.statusCode).toBe(409);
        expect(soldOutWhilePending.json().error).toBe('sold_out');

        // Wait for decline -> status = declined and availableSeats returns to 1
        const declined = await waitFor(
          () => getTicketById(pool, ticketId),
          (t) => t?.status === 'declined',
          3000
        );
        expect(declined?.status).toBe('declined');

        const evtAfter = await app.inject({
          method: 'GET',
          url: `/api/events/${eventId}`
        });
        expect(evtAfter.json().availableSeats).toBe(1);
      }

      // Now card 0003 (slow approve) succeeds and permanently occupies the 1 seat
      const slowApproveRes = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: participant.cookie },
        payload: { cardNumber: '4000000000000003' }
      });
      expect(slowApproveRes.statusCode).toBe(202);
      const slowTicketId = slowApproveRes.json().ticketId as string;

      const confirmed = await waitFor(
        () => getTicketById(pool, slowTicketId),
        (t) => t?.status === 'confirmed',
        3000
      );
      expect(confirmed?.status).toBe('confirmed');

      const evtFinal = await app.inject({
        method: 'GET',
        url: `/api/events/${eventId}`
      });
      expect(evtFinal.json().availableSeats).toBe(0);
    });
  });

  describe('F03-AC3 / F03-C3 — Concorrência R07 (30 compras simultâneas × lotação 5, 2 rodadas)', () => {
    it('aceita exatamente 5x202 e rejeita 25x409 em cada uma das 2 rodadas simultâneas', async () => {
      const participant = await registerParticipant('f03_r07');

      for (const round of [1, 2]) {
        const eventId = await createAndPublishEvent({
          name: `Concorrência R07 Rodada ${round}`,
          capacity: 5,
          priceCents: 12000
        });

        const responses = await Promise.all(
          Array.from({ length: 30 }, () =>
            app.inject({
              method: 'POST',
              url: `/api/events/${eventId}/purchases`,
              headers: { cookie: participant.cookie },
              payload: { cardNumber: '4000000000000001' }
            })
          )
        );

        const accepted = responses.filter((r) => r.statusCode === 202);
        const rejected = responses.filter((r) => r.statusCode === 409);

        expect(accepted).toHaveLength(5);
        expect(rejected).toHaveLength(25);
        for (const r of rejected) {
          expect(r.json().error).toBe('sold_out');
        }

        // All 5 ticket codes must be unique
        const codes = new Set(accepted.map((r) => r.json().code as string));
        expect(codes.size).toBe(5);

        // Wait until all 5 are confirmed
        const confirmedCount = await waitFor(
          async () => {
            const res = await pool.query<{ count: number }>(
              `SELECT COUNT(*)::int AS count
               FROM tickets
               WHERE event_id = $1 AND status = 'confirmed'`,
              [eventId]
            );
            return res.rows[0]?.count ?? 0;
          },
          (count) => count === 5,
          3000
        );
        expect(confirmedCount).toBe(5);

        // Total tickets in DB for this event never exceeded 5
        const totalRes = await pool.query<{ count: number }>(
          `SELECT COUNT(*)::int AS count FROM tickets WHERE event_id = $1`,
          [eventId]
        );
        expect(totalRes.rows[0]?.count).toBe(5);

        // Storefront shows availableSeats = 0
        const evtRes = await app.inject({
          method: 'GET',
          url: `/api/events/${eventId}`
        });
        expect(evtRes.json().availableSeats).toBe(0);
      }
    });
  });

  describe('F03-AC5 / F03-C4 / CF-03 — Integração com F02 (rascunho, lotação mínima e snapshot de preço)', () => {
    it('recusa rascunho (404), bloqueia redução de lotação abaixo de ocupadas (422) e preserva snapshot de preço (R03)', async () => {
      const participant = await registerParticipant('f03_c4');

      // 1. Create draft event
      const draftRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: {
          name: 'Evento F03 Integração F02',
          startsAt: futureIso(12),
          location: 'Sala F03',
          capacity: 2,
          priceCents: 10000
        }
      });
      expect(draftRes.statusCode).toBe(201);
      const eventId = draftRes.json().id as string;

      // Purchase on draft event -> 404 event_not_available (R02)
      const draftBuy = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: participant.cookie },
        payload: { cardNumber: '4000000000000001' }
      });
      expect(draftBuy.statusCode).toBe(404);
      expect(draftBuy.json().error).toBe('event_not_available');

      // Purchase on unknown event -> 404 event_not_available
      const unknownBuy = await app.inject({
        method: 'POST',
        url: '/api/events/evt_naoexiste/purchases',
        headers: { cookie: participant.cookie },
        payload: { cardNumber: '4000000000000001' }
      });
      expect(unknownBuy.statusCode).toBe(404);
      expect(unknownBuy.json().error).toBe('event_not_available');

      // Publish event and sell 2 tickets at 10000 cents
      const pubRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${eventId}/publish`,
        headers: { cookie: orgACookie }
      });
      expect(pubRes.statusCode).toBe(200);

      const buy1 = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: participant.cookie },
        payload: { cardNumber: '4000000000000001' }
      });
      const buy2 = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: participant.cookie },
        payload: { cardNumber: '4000000000000001' }
      });
      expect(buy1.statusCode).toBe(202);
      expect(buy2.statusCode).toBe(202);

      const ticket1Id = buy1.json().ticketId as string;
      const ticket2Id = buy2.json().ticketId as string;

      // 2. Reducing capacity below 2 occupied -> 422 capacity_below_occupied (R03)
      const reduceRes = await app.inject({
        method: 'PATCH',
        url: `/api/organizer/events/${eventId}`,
        headers: { cookie: orgACookie },
        payload: { capacity: 1 }
      });
      expect(reduceRes.statusCode).toBe(422);
      expect(reduceRes.json().error).toBe('capacity_below_occupied');

      // 3. Increasing capacity to 3 and changing price to 15000 succeeds
      const updateRes = await app.inject({
        method: 'PATCH',
        url: `/api/organizer/events/${eventId}`,
        headers: { cookie: orgACookie },
        payload: { capacity: 3, priceCents: 15000 }
      });
      expect(updateRes.statusCode).toBe(200);
      expect(updateRes.json()).toMatchObject({
        capacity: 3,
        priceCents: 15000,
        occupiedSeats: 2,
        availableSeats: 1
      });

      // Buy 3rd ticket at new price 15000
      const buy3 = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: participant.cookie },
        payload: { cardNumber: '4000000000000001' }
      });
      expect(buy3.statusCode).toBe(202);
      const ticket3Id = buy3.json().ticketId as string;

      // Verify price snapshot: earlier tickets keep 10000, new ticket has 15000
      const [t1, t2, t3] = await Promise.all([
        getTicketById(pool, ticket1Id),
        getTicketById(pool, ticket2Id),
        getTicketById(pool, ticket3Id)
      ]);
      expect(t1?.priceCents).toBe(10000);
      expect(t2?.priceCents).toBe(10000);
      expect(t3?.priceCents).toBe(15000);

      // Verify /api/tickets/mine also returns exact price snapshots
      const mineRes = await app.inject({
        method: 'GET',
        url: '/api/tickets/mine',
        headers: { cookie: participant.cookie }
      });
      expect(mineRes.statusCode).toBe(200);
      const mineById = new Map(
        (mineRes.json() as Array<{ ticketId: string; priceCents: number }>).map(
          (t) => [t.ticketId, t.priceCents]
        )
      );
      expect(mineById.get(ticket1Id)).toBe(10000);
      expect(mineById.get(ticket2Id)).toBe(10000);
      expect(mineById.get(ticket3Id)).toBe(15000);
    });
  });

  describe('Guarda condicional do gateway contra evento cancelado (R11 readiness)', () => {
    it('não sobrescreve status de ingresso se evento for cancelado antes da resposta tardia do gateway', async () => {
      const eventId = await createAndPublishEvent({
        name: 'Evento Cancelado Antes do Gateway',
        capacity: 5,
        priceCents: 9000
      });
      const participant = await registerParticipant('f03_r11');

      // Buy two slow-approve (0003) tickets
      const buyCancelledTicket = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: participant.cookie },
        payload: { cardNumber: '4000000000000003' }
      });
      const buyStillPendingOnCancelledEvent = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: participant.cookie },
        payload: { cardNumber: '4000000000000003' }
      });

      expect(buyCancelledTicket.statusCode).toBe(202);
      expect(buyStillPendingOnCancelledEvent.statusCode).toBe(202);

      const ticketCancelledId = buyCancelledTicket.json().ticketId as string;
      const ticketPendingId = buyStillPendingOnCancelledEvent.json()
        .ticketId as string;

      // Cancel event in DB before slow gateway fires (600-800ms)
      await pool.query(
        `UPDATE events SET status = 'cancelled', cancelled_at = NOW() WHERE id = $1`,
        [eventId]
      );
      await pool.query(
        `UPDATE tickets SET status = 'cancelled', updated_at = NOW() WHERE id = $1`,
        [ticketCancelledId]
      );

      // Wait until both payment_jobs are marked processed
      const processedCount = await waitFor(
        async () => {
          const res = await pool.query<{ count: number }>(
            `SELECT COUNT(*)::int AS count
             FROM payment_jobs
             WHERE ticket_id = ANY($1::text[]) AND processed_at IS NOT NULL`,
            [[ticketCancelledId, ticketPendingId]]
          );
          return res.rows[0]?.count ?? 0;
        },
        (count) => count === 2,
        3000
      );
      expect(processedCount).toBe(2);

      // Neither ticket should have been overwritten to 'confirmed'
      const tCancelled = await getTicketById(pool, ticketCancelledId);
      const tPending = await getTicketById(pool, ticketPendingId);
      expect(tCancelled?.status).toBe('cancelled');
      expect(tPending?.status).toBe('pending');
    });
  });
});
