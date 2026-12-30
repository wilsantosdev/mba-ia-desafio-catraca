import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { type AppConfig, loadConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { buildApp } from '../src/app.js';
import { getEventAvailability } from '../src/modules/events/availability.js';
import { getTicketById } from '../src/modules/tickets/service.js';
import { createGatewayWorker } from '../src/modules/tickets/gateway-worker.js';

function extractCookieHeader(setCookie: string | string[] | undefined): string {
  if (!setCookie) {
    return '';
  }
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

function futureIso(daysAhead = 10): string {
  return new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000).toISOString();
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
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
    await sleep(intervalMs);
    lastValue = await fn();
  }
  return lastValue;
}

describe('F06 — Cancelamento Irreversível & Estorno/Cancelamento em Massa', () => {
  let pool: Pool;
  let app: FastifyInstance;
  let testConfig: AppConfig;
  let orgACookie: string;
  let orgBCookie: string;
  let participantCookie: string;

  async function loginAs(email: string, password: string): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password }
    });
    expect(res.statusCode).toBe(200);
    return extractCookieHeader(res.headers['set-cookie']);
  }

  async function createEventAsOrgA(opts: {
    name: string;
    capacity?: number;
    priceCents?: number;
    publish?: boolean;
  }): Promise<string> {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/organizer/events',
      headers: { cookie: orgACookie },
      payload: {
        name: opts.name,
        startsAt: futureIso(12),
        location: 'Teatro Catraca',
        capacity: opts.capacity ?? 5,
        priceCents: opts.priceCents ?? 5000
      }
    });
    expect(createRes.statusCode).toBe(201);
    const eventId = createRes.json().id as string;

    if (opts.publish !== false) {
      const publishRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${eventId}/publish`,
        headers: { cookie: orgACookie }
      });
      expect(publishRes.statusCode).toBe(200);
    }

    return eventId;
  }

  async function purchaseAsParticipant(
    eventId: string,
    cardNumber: string
  ): Promise<{ ticketId: string; code: string; status: string }> {
    const res = await app.inject({
      method: 'POST',
      url: `/api/events/${eventId}/purchases`,
      headers: { cookie: participantCookie },
      payload: { cardNumber }
    });
    expect(res.statusCode).toBe(202);
    return res.json() as { ticketId: string; code: string; status: string };
  }

  beforeAll(async () => {
    const baseConfig = loadConfig();
    testConfig = {
      ...baseConfig,
      gatewayFastMinMs: 120,
      gatewayFastMaxMs: 200,
      gatewaySlowMinMs: 700,
      gatewaySlowMaxMs: 900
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
    orgBCookie = await loginAs(
      'organizador.b@catraca.local',
      'CatracaOrgB!2026'
    );
    participantCookie = await loginAs(
      'participante@catraca.local',
      'CatracaPart!2026'
    );
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  describe('F06-C1 / CF-11 — Cancelamento irreversível remove da vitrine e bloqueia operações (R02, R05, R11)', () => {
    it('remove evento cancelado da vitrine, zera availableSeats e bloqueia compras, edição e republicação', async () => {
      const eventId = await createEventAsOrgA({
        name: 'F06 Evento Vitrine & Bloqueio',
        capacity: 10,
        priceCents: 6000
      });

      // Confirm visible on storefront before cancel
      const beforeList = await app.inject({ method: 'GET', url: '/api/events' });
      expect(beforeList.statusCode).toBe(200);
      expect(
        (beforeList.json() as Array<{ id: string }>).some(
          (e) => e.id === eventId
        )
      ).toBe(true);

      // Cancel published event
      const cancelRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${eventId}/cancel`,
        headers: { cookie: orgACookie }
      });
      expect(cancelRes.statusCode).toBe(200);
      expect(cancelRes.json()).toEqual({
        id: eventId,
        status: 'cancelled',
        refundedCount: 0,
        cancelledCount: 0
      });

      // Removed from storefront list and public detail (R02, R11)
      const afterList = await app.inject({ method: 'GET', url: '/api/events' });
      expect(afterList.statusCode).toBe(200);
      expect(
        (afterList.json() as Array<{ id: string }>).some(
          (e) => e.id === eventId
        )
      ).toBe(false);

      const publicDetail = await app.inject({
        method: 'GET',
        url: `/api/events/${eventId}`
      });
      expect(publicDetail.statusCode).toBe(404);

      // Organizer detail shows cancelled status, cancelledAt, and availableSeats = 0 (R05)
      const orgDetail = await app.inject({
        method: 'GET',
        url: `/api/organizer/events/${eventId}`,
        headers: { cookie: orgACookie }
      });
      expect(orgDetail.statusCode).toBe(200);
      const detailBody = orgDetail.json();
      expect(detailBody.status).toBe('cancelled');
      expect(detailBody.cancelledAt).toBeTruthy();
      expect(detailBody.availableSeats).toBe(0);

      const availability = await getEventAvailability(pool, eventId);
      expect(availability?.availableSeats).toBe(0);

      // New purchases rejected with 404 event_not_available (R02, R11)
      const purchaseRes = await app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/purchases`,
        headers: { cookie: participantCookie },
        payload: { cardNumber: '4000000000000001' }
      });
      expect(purchaseRes.statusCode).toBe(404);
      expect(purchaseRes.json().error).toBe('event_not_available');

      // Editing rejected with 409 (R11)
      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/organizer/events/${eventId}`,
        headers: { cookie: orgACookie },
        payload: { name: 'Tentativa de edição pós-cancelamento' }
      });
      expect(patchRes.statusCode).toBe(409);
      expect(patchRes.json().error).toBe('event_cancelled');

      // Republishing rejected with 409 (R11)
      const republishRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${eventId}/publish`,
        headers: { cookie: orgACookie }
      });
      expect(republishRes.statusCode).toBe(409);
      expect(republishRes.json().error).toBe('event_cancelled');

      // Re-cancelling rejected with 409 cannot_cancel_event (irreversible)
      const secondCancelRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${eventId}/cancel`,
        headers: { cookie: orgACookie }
      });
      expect(secondCancelRes.statusCode).toBe(409);
      expect(secondCancelRes.json().error).toBe('cannot_cancel_event');
    });

    it('rejeita cancelamento de evento em rascunho (draft) com 409 e de evento inexistente com 404', async () => {
      const draftEventId = await createEventAsOrgA({
        name: 'F06 Evento Rascunho',
        publish: false
      });

      const cancelDraft = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${draftEventId}/cancel`,
        headers: { cookie: orgACookie }
      });
      expect(cancelDraft.statusCode).toBe(409);
      expect(cancelDraft.json().error).toBe('cannot_cancel_event');

      // Confirm draft remains draft
      const detail = await app.inject({
        method: 'GET',
        url: `/api/organizer/events/${draftEventId}`,
        headers: { cookie: orgACookie }
      });
      expect(detail.statusCode).toBe(200);
      expect(detail.json().status).toBe('draft');

      // Non-existent event returns 404
      const cancelMissing = await app.inject({
        method: 'POST',
        url: '/api/organizer/events/evt_inexistente_f06/cancel',
        headers: { cookie: orgACookie }
      });
      expect(cancelMissing.statusCode).toBe(404);
      expect(cancelMissing.json().error).toBe('event_not_found');
    });
  });

  describe('F06-C2 / CF-12 — Transição atômica de ingressos e imunidade a callback tardio (R05, R08, R11)', () => {
    it('transita confirmed -> refunded, pending -> cancelled e preserva declined imediatamente (<10s)', async () => {
      const eventId = await createEventAsOrgA({
        name: 'F06 Transição em Massa',
        capacity: 5,
        priceCents: 5000
      });

      const confirmedPurchase = await purchaseAsParticipant(
        eventId,
        '4000000000000001'
      );
      const declinedPurchase = await purchaseAsParticipant(
        eventId,
        '4000000000000002'
      );

      // Wait for fast tickets to settle
      const settledConfirmed = await waitFor(
        () => getTicketById(pool, confirmedPurchase.ticketId),
        (t) => t?.status === 'confirmed'
      );
      const settledDeclined = await waitFor(
        () => getTicketById(pool, declinedPurchase.ticketId),
        (t) => t?.status === 'declined'
      );
      expect(settledConfirmed?.status).toBe('confirmed');
      expect(settledDeclined?.status).toBe('declined');

      // Create two slow pending tickets (0003 slow-approve and 0004 slow-decline)
      const slowApprove = await purchaseAsParticipant(
        eventId,
        '4000000000000003'
      );
      const slowDecline = await purchaseAsParticipant(
        eventId,
        '4000000000000004'
      );

      expect((await getTicketById(pool, slowApprove.ticketId))?.status).toBe(
        'pending'
      );
      expect((await getTicketById(pool, slowDecline.ticketId))?.status).toBe(
        'pending'
      );

      // Before cancel: 3 seats occupied (1 confirmed + 2 pending) => 2 available
      const beforeAvail = await getEventAvailability(pool, eventId);
      expect(beforeAvail?.occupiedSeats).toBe(3);
      expect(beforeAvail?.availableSeats).toBe(2);

      // Cancel BEFORE slow gateway jobs fire
      const startedAt = Date.now();
      const cancelRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${eventId}/cancel`,
        headers: { cookie: orgACookie }
      });
      const elapsedMs = Date.now() - startedAt;

      expect(cancelRes.statusCode).toBe(200);
      expect(elapsedMs).toBeLessThan(10_000);
      expect(cancelRes.json()).toEqual({
        id: eventId,
        status: 'cancelled',
        refundedCount: 1,
        cancelledCount: 2
      });

      // Immediately verify ticket transitions
      const tConfirmedAfter = await getTicketById(
        pool,
        confirmedPurchase.ticketId
      );
      const tDeclinedAfter = await getTicketById(
        pool,
        declinedPurchase.ticketId
      );
      const tSlowApproveAfter = await getTicketById(pool, slowApprove.ticketId);
      const tSlowDeclineAfter = await getTicketById(pool, slowDecline.ticketId);

      expect(tConfirmedAfter?.status).toBe('refunded');
      expect(tDeclinedAfter?.status).toBe('declined');
      expect(tSlowApproveAfter?.status).toBe('cancelled');
      expect(tSlowDeclineAfter?.status).toBe('cancelled');

      // availableSeats is 0 (R05)
      const afterAvail = await getEventAvailability(pool, eventId);
      expect(afterAvail?.availableSeats).toBe(0);
      expect(afterAvail?.occupiedSeats).toBe(0);

      // Participant's "Meus ingressos" reflects refunded / cancelled / declined
      const mineRes = await app.inject({
        method: 'GET',
        url: '/api/tickets/mine',
        headers: { cookie: participantCookie }
      });
      expect(mineRes.statusCode).toBe(200);
      const mineById = new Map(
        (mineRes.json() as Array<{ ticketId: string; status: string }>).map(
          (t) => [t.ticketId, t.status]
        )
      );
      expect(mineById.get(confirmedPurchase.ticketId)).toBe('refunded');
      expect(mineById.get(declinedPurchase.ticketId)).toBe('declined');
      expect(mineById.get(slowApprove.ticketId)).toBe('cancelled');
      expect(mineById.get(slowDecline.ticketId)).toBe('cancelled');

      // Wait PAST slow gateway delay (gatewaySlowMaxMs = 900ms)
      await sleep(1200);

      // Late callbacks MUST NOT alter any ticket status (R11)
      expect((await getTicketById(pool, slowApprove.ticketId))?.status).toBe(
        'cancelled'
      );
      expect((await getTicketById(pool, slowDecline.ticketId))?.status).toBe(
        'cancelled'
      );
      expect(
        (await getTicketById(pool, confirmedPurchase.ticketId))?.status
      ).toBe('refunded');
      expect(
        (await getTicketById(pool, declinedPurchase.ticketId))?.status
      ).toBe('declined');
    });

    it('mantém defesa em profundidade contra callback tardio já em voo no worker do gateway (R11)', async () => {
      const eventId = await createEventAsOrgA({
        name: 'F06 Defesa Worker Tardio',
        capacity: 5,
        priceCents: 5000
      });

      const fastTicket = await purchaseAsParticipant(
        eventId,
        '4000000000000001'
      );
      const slowTicket = await purchaseAsParticipant(
        eventId,
        '4000000000000003'
      );

      await waitFor(
        () => getTicketById(pool, fastTicket.ticketId),
        (t) => t?.status === 'confirmed'
      );
      expect((await getTicketById(pool, slowTicket.ticketId))?.status).toBe(
        'pending'
      );

      // Cancel event while slowTicket is still pending
      const cancelRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${eventId}/cancel`,
        headers: { cookie: orgACookie }
      });
      expect(cancelRes.statusCode).toBe(200);
      expect(cancelRes.json()).toEqual({
        id: eventId,
        status: 'cancelled',
        refundedCount: 1,
        cancelledCount: 1
      });

      // Verify payment_jobs were closed on cancellation
      const closedJobs = await pool.query<{ processed_at: Date | null }>(
        `SELECT processed_at FROM payment_jobs WHERE ticket_id = $1`,
        [slowTicket.ticketId]
      );
      expect(closedJobs.rows[0]?.processed_at).not.toBeNull();

      // Simulate a late in-flight gateway callback executing after cancellation
      // by reopening the jobs and invoking the gateway worker directly
      await pool.query(
        `UPDATE payment_jobs
         SET processed_at = NULL, execute_at = NOW() - INTERVAL '1 second'
         WHERE ticket_id = ANY($1::text[])`,
        [[slowTicket.ticketId, fastTicket.ticketId]]
      );

      const manualWorker = createGatewayWorker(pool);
      const processed = await manualWorker.processDueJobs();
      expect(processed).toBeGreaterThanOrEqual(2);

      // Neither cancelled nor refunded ticket may be modified by late gateway callback
      expect((await getTicketById(pool, slowTicket.ticketId))?.status).toBe(
        'cancelled'
      );
      expect((await getTicketById(pool, fastTicket.ticketId))?.status).toBe(
        'refunded'
      );
    });
  });

  describe('F06-C3 / CF-10 — Isolamento de organizador e concorrência no cancelamento (R13)', () => {
    it('bloqueia cancelamento por Visitante (401), Participante (403) e Organizador B (404)', async () => {
      const eventId = await createEventAsOrgA({
        name: 'F06 Evento Isolado Org A',
        capacity: 5,
        priceCents: 4000
      });

      // Visitor (no cookie) -> 401
      const visitorRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${eventId}/cancel`
      });
      expect(visitorRes.statusCode).toBe(401);
      expect(visitorRes.json().error).toBe('unauthorized');

      // Participant -> 403
      const participantRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${eventId}/cancel`,
        headers: { cookie: participantCookie }
      });
      expect(participantRes.statusCode).toBe(403);
      expect(participantRes.json().error).toBe('forbidden');

      // Organizer B -> 404 (no data leakage)
      const orgBRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${eventId}/cancel`,
        headers: { cookie: orgBCookie }
      });
      expect(orgBRes.statusCode).toBe(404);
      expect(orgBRes.json().error).toBe('event_not_found');

      // Event remains published and on storefront
      const orgADetail = await app.inject({
        method: 'GET',
        url: `/api/organizer/events/${eventId}`,
        headers: { cookie: orgACookie }
      });
      expect(orgADetail.statusCode).toBe(200);
      expect(orgADetail.json().status).toBe('published');
    });

    it('serializa cancelamentos simultâneos com FOR UPDATE (apenas um 200, demais 409)', async () => {
      const eventId = await createEventAsOrgA({
        name: 'F06 Cancelamento Concorrente',
        capacity: 5,
        priceCents: 3000
      });

      const [res1, res2] = await Promise.all([
        app.inject({
          method: 'POST',
          url: `/api/organizer/events/${eventId}/cancel`,
          headers: { cookie: orgACookie }
        }),
        app.inject({
          method: 'POST',
          url: `/api/organizer/events/${eventId}/cancel`,
          headers: { cookie: orgACookie }
        })
      ]);

      const statuses = [res1.statusCode, res2.statusCode].sort();
      expect(statuses).toEqual([200, 409]);
    });
  });
});
