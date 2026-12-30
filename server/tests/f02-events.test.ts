import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { buildApp } from '../src/app.js';
import {
  computeAvailableSeats,
  getEventAvailability,
  resetOccupiedSeatsCounter,
  setOccupiedSeatsCounter
} from '../src/modules/events/availability.js';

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

function pastIso(daysAgo = 1): string {
  return new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString();
}

describe('F02 — Gestão de Eventos & Vitrine Pública', () => {
  let pool: Pool;
  let app: FastifyInstance;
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

  beforeAll(async () => {
    const config = loadConfig();
    pool = createPool(config.databaseUrl);
    await runMigrations(pool);
    await runSeed(pool);
    app = await buildApp({ pool, config });
    await app.ready();

    orgACookie = await loginAs('organizador.a@catraca.local', 'CatracaOrgA!2026');
    orgBCookie = await loginAs('organizador.b@catraca.local', 'CatracaOrgB!2026');
    participantCookie = await loginAs(
      'participante@catraca.local',
      'CatracaPart!2026'
    );
  });

  afterEach(() => {
    resetOccupiedSeatsCounter();
  });

  afterAll(async () => {
    resetOccupiedSeatsCounter();
    await app.close();
    await pool.end();
  });

  describe('computeAvailableSeats (R05)', () => {
    it('calcula vagas disponíveis corretamente para draft, published e cancelled', () => {
      expect(computeAvailableSeats('draft', 10, 0)).toBe(10);
      expect(computeAvailableSeats('published', 10, 3)).toBe(7);
      expect(computeAvailableSeats('published', 10, 12)).toBe(0);
      expect(computeAvailableSeats('cancelled', 10, 0)).toBe(0);
      expect(computeAvailableSeats('cancelled', 10, 3)).toBe(0);
    });
  });

  describe('F02-AC1 / F02-C1 — Validação de campos e data futura (R01)', () => {
    it('rejeita criação com data no passado, lotação inválida, preço inválido ou campos vazios', async () => {
      const base = {
        name: 'Show de Jazz',
        startsAt: futureIso(3),
        location: 'Bar Central',
        capacity: 50,
        priceCents: 10000
      };

      const pastRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: { ...base, startsAt: pastIso(1) }
      });
      expect(pastRes.statusCode).toBe(422);
      expect(pastRes.json().error).toBe('starts_at_must_be_future');

      const invalidDateRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: { ...base, startsAt: 'not-a-date' }
      });
      expect(invalidDateRes.statusCode).toBe(422);

      const zeroCapRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: { ...base, capacity: 0 }
      });
      expect(zeroCapRes.statusCode).toBe(422);
      expect(zeroCapRes.json().error).toBe('invalid_capacity');

      const floatCapRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: { ...base, capacity: 2.5 }
      });
      expect(floatCapRes.statusCode).toBe(422);

      const zeroPriceRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: { ...base, priceCents: 0 }
      });
      expect(zeroPriceRes.statusCode).toBe(422);
      expect(zeroPriceRes.json().error).toBe('invalid_price');

      const negativePriceRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: { ...base, priceCents: -500 }
      });
      expect(negativePriceRes.statusCode).toBe(422);

      const emptyNameRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: { ...base, name: '   ' }
      });
      expect(emptyNameRes.statusCode).toBe(422);

      const emptyLocRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: { ...base, location: '' }
      });
      expect(emptyLocRes.statusCode).toBe(422);
    });

    it('cria evento válido com 201 e rejeita PATCH com data no passado ou valores inválidos', async () => {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: {
          name: 'Workshop TypeScript',
          startsAt: futureIso(4),
          location: 'Sala 201',
          capacity: 20,
          priceCents: 15000
        }
      });

      expect(createRes.statusCode).toBe(201);
      const created = createRes.json();
      expect(created.id).toMatch(/^evt_[a-z0-9]{8}$/);
      expect(created.status).toBe('draft');
      expect(created.organizerId).toBe('usr_org_a');
      expect(created.capacity).toBe(20);
      expect(created.priceCents).toBe(15000);
      expect(created.availableSeats).toBe(20);

      const patchPast = await app.inject({
        method: 'PATCH',
        url: `/api/organizer/events/${created.id}`,
        headers: { cookie: orgACookie },
        payload: { startsAt: pastIso(2) }
      });
      expect(patchPast.statusCode).toBe(422);
      expect(patchPast.json().error).toBe('starts_at_must_be_future');

      const patchZeroCap = await app.inject({
        method: 'PATCH',
        url: `/api/organizer/events/${created.id}`,
        headers: { cookie: orgACookie },
        payload: { capacity: 0 }
      });
      expect(patchZeroCap.statusCode).toBe(422);

      const patchZeroPrice = await app.inject({
        method: 'PATCH',
        url: `/api/organizer/events/${created.id}`,
        headers: { cookie: orgACookie },
        payload: { priceCents: 0 }
      });
      expect(patchZeroPrice.statusCode).toBe(422);
    });
  });

  describe('F02-AC2 / F02-C2 — Rascunho fora da vitrine e publicado visível na vitrine (R02)', () => {
    it('mantém evento em rascunho oculto na vitrine e exibe após publicação', async () => {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: {
          name: 'Meetup Catraca E1',
          startsAt: futureIso(7),
          location: 'Auditório Principal',
          capacity: 2,
          priceCents: 10000
        }
      });
      expect(createRes.statusCode).toBe(201);
      const event = createRes.json();
      expect(event.status).toBe('draft');

      // Visitor cannot see draft event in list or detail
      const publicBefore = await app.inject({
        method: 'GET',
        url: '/api/events'
      });
      expect(publicBefore.statusCode).toBe(200);
      const beforeList = publicBefore.json() as Array<{ id: string }>;
      expect(beforeList.find((e) => e.id === event.id)).toBeUndefined();

      const publicDetailBefore = await app.inject({
        method: 'GET',
        url: `/api/events/${event.id}`
      });
      expect(publicDetailBefore.statusCode).toBe(404);

      // Publish event
      const publishRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${event.id}/publish`,
        headers: { cookie: orgACookie }
      });
      expect(publishRes.statusCode).toBe(200);
      expect(publishRes.json().status).toBe('published');

      // Publishing again is idempotent (200)
      const publishAgainRes = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${event.id}/publish`,
        headers: { cookie: orgACookie }
      });
      expect(publishAgainRes.statusCode).toBe(200);
      expect(publishAgainRes.json().status).toBe('published');

      // Visitor sees published event in storefront
      const publicAfter = await app.inject({
        method: 'GET',
        url: '/api/events'
      });
      expect(publicAfter.statusCode).toBe(200);
      const afterList = publicAfter.json() as Array<Record<string, unknown>>;
      const found = afterList.find((e) => e.id === event.id);
      expect(found).toBeDefined();
      expect(found).toMatchObject({
        id: event.id,
        name: 'Meetup Catraca E1',
        location: 'Auditório Principal',
        capacity: 2,
        priceCents: 10000,
        availableSeats: 2
      });
      expect(found?.organizerId).toBeUndefined();

      // Visitor sees published event detail
      const publicDetailAfter = await app.inject({
        method: 'GET',
        url: `/api/events/${event.id}`
      });
      expect(publicDetailAfter.statusCode).toBe(200);
      expect(publicDetailAfter.json()).toMatchObject({
        id: event.id,
        availableSeats: 2,
        priceCents: 10000
      });
    });

    it('oculta evento cancelado da vitrine, zera availableSeats e bloqueia edição/republicação', async () => {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: {
          name: 'Show Cancelado Teste',
          startsAt: futureIso(8),
          location: 'Palco B',
          capacity: 15,
          priceCents: 8000
        }
      });
      const event = createRes.json();

      await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${event.id}/publish`,
        headers: { cookie: orgACookie }
      });

      // Mark cancelled directly in DB to verify F02 guards before F06
      await pool.query(
        `UPDATE events SET status = 'cancelled', cancelled_at = NOW() WHERE id = $1`,
        [event.id]
      );

      const storefrontRes = await app.inject({ method: 'GET', url: '/api/events' });
      const storefrontList = storefrontRes.json() as Array<{ id: string }>;
      expect(storefrontList.find((e) => e.id === event.id)).toBeUndefined();

      const detailRes = await app.inject({
        method: 'GET',
        url: `/api/events/${event.id}`
      });
      expect(detailRes.statusCode).toBe(404);

      const orgDetail = await app.inject({
        method: 'GET',
        url: `/api/organizer/events/${event.id}`,
        headers: { cookie: orgACookie }
      });
      expect(orgDetail.statusCode).toBe(200);
      expect(orgDetail.json().status).toBe('cancelled');
      expect(orgDetail.json().availableSeats).toBe(0);

      const patchCancelled = await app.inject({
        method: 'PATCH',
        url: `/api/organizer/events/${event.id}`,
        headers: { cookie: orgACookie },
        payload: { priceCents: 9000 }
      });
      expect(patchCancelled.statusCode).toBe(409);
      expect(patchCancelled.json().error).toBe('event_cancelled');

      const publishCancelled = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${event.id}/publish`,
        headers: { cookie: orgACookie }
      });
      expect(publishCancelled.statusCode).toBe(409);
      expect(publishCancelled.json().error).toBe('event_cancelled');
    });
  });

  describe('F02-AC3 / F02-AC5 / F02-C3 — Edição de evento e proteção de lotação mínima (R03, R04, R05)', () => {
    it('edita preço, lotação, nome, local e data em evento publicado e respeita hook de vagas ocupadas', async () => {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: {
          name: 'Show Original',
          startsAt: futureIso(10),
          location: 'Bar Original',
          capacity: 5,
          priceCents: 10000
        }
      });
      const event = createRes.json();

      await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${event.id}/publish`,
        headers: { cookie: orgACookie }
      });

      // Edit price and increase capacity
      const newDate = futureIso(12);
      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/organizer/events/${event.id}`,
        headers: { cookie: orgACookie },
        payload: {
          name: 'Show Atualizado',
          location: 'Bar Novo',
          startsAt: newDate,
          capacity: 8,
          priceCents: 15000
        }
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json()).toMatchObject({
        id: event.id,
        name: 'Show Atualizado',
        location: 'Bar Novo',
        capacity: 8,
        priceCents: 15000,
        availableSeats: 8
      });

      // Simulate 4 occupied seats via R03 hook
      setOccupiedSeatsCounter(async (_db, id) => (id === event.id ? 4 : 0));

      const availability = await getEventAvailability(pool, event.id);
      expect(availability).toEqual({
        eventId: event.id,
        status: 'published',
        capacity: 8,
        occupiedSeats: 4,
        availableSeats: 4
      });

      // Storefront reflects real availableSeats = 8 - 4 = 4
      const publicDetail = await app.inject({
        method: 'GET',
        url: `/api/events/${event.id}`
      });
      expect(publicDetail.statusCode).toBe(200);
      expect(publicDetail.json().availableSeats).toBe(4);

      // Reducing capacity below 4 (occupied) must fail with 422 capacity_below_occupied (R03)
      const belowRes = await app.inject({
        method: 'PATCH',
        url: `/api/organizer/events/${event.id}`,
        headers: { cookie: orgACookie },
        payload: { capacity: 3 }
      });
      expect(belowRes.statusCode).toBe(422);
      expect(belowRes.json().error).toBe('capacity_below_occupied');

      // Reducing capacity to exactly 4 (equal to occupied) succeeds
      const equalRes = await app.inject({
        method: 'PATCH',
        url: `/api/organizer/events/${event.id}`,
        headers: { cookie: orgACookie },
        payload: { capacity: 4 }
      });
      expect(equalRes.statusCode).toBe(200);
      expect(equalRes.json()).toMatchObject({
        capacity: 4,
        occupiedSeats: 4,
        availableSeats: 0
      });
    });
  });

  describe('F02-AC4 / F02-C4 / CF-01 — Isolamento estrito de organizador (R13)', () => {
    it('impede Organizador B, Participante e Visitante de listar, ver, editar ou publicar evento do Organizador A sem vazamento de dados', async () => {
      const secretName = `Evento Secreto Org A ${Date.now()}`;
      const secretLocation = 'Local Privado XYZ 999';

      const createARes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie },
        payload: {
          name: secretName,
          startsAt: futureIso(15),
          location: secretLocation,
          capacity: 33,
          priceCents: 12345
        }
      });
      expect(createARes.statusCode).toBe(201);
      const eventA = createARes.json();

      const createBRes = await app.inject({
        method: 'POST',
        url: '/api/organizer/events',
        headers: { cookie: orgBCookie },
        payload: {
          name: 'Evento Org B',
          startsAt: futureIso(16),
          location: 'Local Org B',
          capacity: 10,
          priceCents: 5000
        }
      });
      expect(createBRes.statusCode).toBe(201);
      const eventB = createBRes.json();

      // List isolation: Org A only sees own events, Org B only sees own events
      const listARes = await app.inject({
        method: 'GET',
        url: '/api/organizer/events',
        headers: { cookie: orgACookie }
      });
      expect(listARes.statusCode).toBe(200);
      const listA = listARes.json() as Array<{ id: string; organizerId: string }>;
      expect(listA.some((e) => e.id === eventA.id)).toBe(true);
      expect(listA.some((e) => e.id === eventB.id)).toBe(false);
      expect(listA.every((e) => e.organizerId === 'usr_org_a')).toBe(true);

      const listBRes = await app.inject({
        method: 'GET',
        url: '/api/organizer/events',
        headers: { cookie: orgBCookie }
      });
      expect(listBRes.statusCode).toBe(200);
      const listB = listBRes.json() as Array<{ id: string; organizerId: string }>;
      expect(listB.some((e) => e.id === eventB.id)).toBe(true);
      expect(listB.some((e) => e.id === eventA.id)).toBe(false);
      expect(listB.every((e) => e.organizerId === 'usr_org_b')).toBe(true);

      const assertNoLeak = (rawBody: string) => {
        expect(rawBody).not.toContain(secretName);
        expect(rawBody).not.toContain(secretLocation);
        expect(rawBody).not.toContain('12345');
        expect(rawBody).not.toContain('usr_org_a');
      };

      // Organizer B direct GET / PATCH / POST publish on Organizer A's event -> 404 with zero leak
      const orgBGetA = await app.inject({
        method: 'GET',
        url: `/api/organizer/events/${eventA.id}`,
        headers: { cookie: orgBCookie }
      });
      expect(orgBGetA.statusCode).toBe(404);
      expect(orgBGetA.json().error).toBe('event_not_found');
      assertNoLeak(orgBGetA.body);

      const orgBPatchA = await app.inject({
        method: 'PATCH',
        url: `/api/organizer/events/${eventA.id}`,
        headers: { cookie: orgBCookie },
        payload: { name: 'Hackeado', capacity: 999 }
      });
      expect(orgBPatchA.statusCode).toBe(404);
      expect(orgBPatchA.json().error).toBe('event_not_found');
      assertNoLeak(orgBPatchA.body);

      const orgBPublishA = await app.inject({
        method: 'POST',
        url: `/api/organizer/events/${eventA.id}/publish`,
        headers: { cookie: orgBCookie }
      });
      expect(orgBPublishA.statusCode).toBe(404);
      expect(orgBPublishA.json().error).toBe('event_not_found');
      assertNoLeak(orgBPublishA.body);

      // Participant blocked (403) with zero leak on all organizer event routes
      for (const req of [
        { method: 'GET' as const, url: '/api/organizer/events' },
        { method: 'GET' as const, url: `/api/organizer/events/${eventA.id}` },
        {
          method: 'PATCH' as const,
          url: `/api/organizer/events/${eventA.id}`,
          payload: { name: 'Tentativa' }
        },
        {
          method: 'POST' as const,
          url: `/api/organizer/events/${eventA.id}/publish`
        },
        {
          method: 'POST' as const,
          url: '/api/organizer/events',
          payload: {
            name: 'Participante Evento',
            startsAt: futureIso(5),
            location: 'Local',
            capacity: 5,
            priceCents: 1000
          }
        }
      ]) {
        const res = await app.inject({
          ...req,
          headers: { cookie: participantCookie }
        });
        expect(res.statusCode).toBe(403);
        assertNoLeak(res.body);
      }

      // Visitor blocked (401) with zero leak on all organizer event routes
      for (const req of [
        { method: 'GET' as const, url: '/api/organizer/events' },
        { method: 'GET' as const, url: `/api/organizer/events/${eventA.id}` },
        {
          method: 'PATCH' as const,
          url: `/api/organizer/events/${eventA.id}`,
          payload: { name: 'Tentativa' }
        },
        {
          method: 'POST' as const,
          url: `/api/organizer/events/${eventA.id}/publish`
        },
        {
          method: 'POST' as const,
          url: '/api/organizer/events',
          payload: {
            name: 'Visitante Evento',
            startsAt: futureIso(5),
            location: 'Local',
            capacity: 5,
            priceCents: 1000
          }
        }
      ]) {
        const res = await app.inject(req);
        expect(res.statusCode).toBe(401);
        assertNoLeak(res.body);
      }

      // Confirm Organizer A's event remained untouched
      const verifyA = await app.inject({
        method: 'GET',
        url: `/api/organizer/events/${eventA.id}`,
        headers: { cookie: orgACookie }
      });
      expect(verifyA.statusCode).toBe(200);
      expect(verifyA.json()).toMatchObject({
        id: eventA.id,
        name: secretName,
        location: secretLocation,
        capacity: 33,
        priceCents: 12345,
        status: 'draft'
      });
    });
  });
});
