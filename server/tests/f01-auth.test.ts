import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { buildApp } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/modules/auth/password.js';
import {
  isValidPartnerApiKey,
  requireAuth,
  requireParticipant
} from '../src/modules/auth/guards.js';
import { SESSION_COOKIE_NAME } from '../src/modules/auth/service.js';

function extractCookieHeader(setCookie: string | string[] | undefined): string {
  if (!setCookie) {
    return '';
  }
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

describe('F01 — Identidade, Sessões, Seed & Guardas de Acesso', () => {
  let pool: Pool;
  let app: FastifyInstance;
  let partnerApiKey: string;

  beforeAll(async () => {
    const config = loadConfig();
    partnerApiKey = config.partnerApiKey;
    pool = createPool(config.databaseUrl);
    await runMigrations(pool);
    await runSeed(pool);
    app = await buildApp({ pool, config });

    // Auxiliary test routes to directly verify requireAuth & requireParticipant guards
    app.get(
      '/api/_test/auth-only',
      { preHandler: [requireAuth] },
      async (req) => ({ user: req.authUser })
    );
    app.get(
      '/api/_test/participant-only',
      { preHandler: [requireParticipant] },
      async (req) => ({ user: req.authUser })
    );
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  describe('Password hashing (scryptSync + timingSafeEqual)', () => {
    it('hashes with unique random salt and verifies securely', () => {
      const hash1 = hashPassword('SenhaForte!123');
      const hash2 = hashPassword('SenhaForte!123');

      expect(hash1).not.toBe(hash2);
      expect(verifyPassword('SenhaForte!123', hash1)).toBe(true);
      expect(verifyPassword('SenhaForte!123', hash2)).toBe(true);
      expect(verifyPassword('SenhaErrada!123', hash1)).toBe(false);
      expect(verifyPassword('SenhaForte!123', 'malformed-hash')).toBe(false);
      expect(verifyPassword('SenhaForte!123', 'salt:short')).toBe(false);
    });
  });

  describe('F01-AC1 / F01-C1 — Seed idempotente', () => {
    it('executa seed múltiplas vezes sem erro e autentica Organizador A, Organizador B e Participante', async () => {
      await expect(runSeed(pool)).resolves.toBeUndefined();
      await expect(runSeed(pool)).resolves.toBeUndefined();

      const accounts = [
        {
          email: 'organizador.a@catraca.local',
          password: 'CatracaOrgA!2026',
          expectedRole: 'organizer',
          expectedId: 'usr_org_a'
        },
        {
          email: 'organizador.b@catraca.local',
          password: 'CatracaOrgB!2026',
          expectedRole: 'organizer',
          expectedId: 'usr_org_b'
        },
        {
          email: 'participante@catraca.local',
          password: 'CatracaPart!2026',
          expectedRole: 'participant',
          expectedId: 'usr_part_1'
        }
      ];

      for (const acc of accounts) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { email: acc.email, password: acc.password }
        });

        expect(res.statusCode).toBe(200);
        const body = res.json();
        expect(body.user).toMatchObject({
          id: acc.expectedId,
          email: acc.email,
          role: acc.expectedRole
        });

        const rawCookie = res.headers['set-cookie'];
        const cookieStr = Array.isArray(rawCookie)
          ? rawCookie.join('; ')
          : String(rawCookie ?? '');
        expect(cookieStr).toContain(`${SESSION_COOKIE_NAME}=`);
        expect(cookieStr).toContain('HttpOnly');
      }
    });

    it('rejeita login com credenciais inválidas (401)', async () => {
      const wrongPass = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          email: 'organizador.a@catraca.local',
          password: 'WrongPassword!123'
        }
      });
      expect(wrongPass.statusCode).toBe(401);
      expect(wrongPass.json().error).toBe('invalid_credentials');

      const unknownEmail = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          email: 'naoexiste@catraca.local',
          password: 'Password123'
        }
      });
      expect(unknownEmail.statusCode).toBe(401);
      expect(unknownEmail.json().error).toBe('invalid_credentials');
    });
  });

  describe('F01-AC2 / F01-C2 — Cadastro, login, sessão e logout de participante', () => {
    const email = `novo.part.${Date.now()}@catraca.local`;

    it('cria participante ignorando role enviado, mantém sessão e invalida após logout', async () => {
      // 1. Register attempting role escalation
      const registerRes = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: {
          name: 'Maria Participante',
          email,
          password: 'MinhaSenha123',
          role: 'organizer'
        }
      });

      expect(registerRes.statusCode).toBe(201);
      const created = registerRes.json();
      expect(created.user).toMatchObject({
        name: 'Maria Participante',
        email,
        role: 'participant'
      });
      expect(created.user.id).toBeTruthy();

      const cookieHeader = extractCookieHeader(
        registerRes.headers['set-cookie']
      );
      expect(cookieHeader).toContain(`${SESSION_COOKIE_NAME}=`);

      // 2. GET /api/auth/me returns authenticated user
      const meBefore = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie: cookieHeader }
      });
      expect(meBefore.statusCode).toBe(200);
      expect(meBefore.json().user).toMatchObject({
        id: created.user.id,
        email,
        role: 'participant'
      });

      // 3. Duplicate email returns 409 email_in_use
      const dupRes = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: {
          name: 'Outra Maria',
          email: `  ${email.toUpperCase()}  `,
          password: 'OutraSenha123'
        }
      });
      expect(dupRes.statusCode).toBe(409);
      expect(dupRes.json().error).toBe('email_in_use');

      // 4. POST /api/auth/logout clears session
      const logoutRes = await app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers: { cookie: cookieHeader }
      });
      expect(logoutRes.statusCode).toBe(204);

      // 5. GET /api/auth/me with old cookie returns { user: null }
      const meAfter = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie: cookieHeader }
      });
      expect(meAfter.statusCode).toBe(200);
      expect(meAfter.json()).toEqual({ user: null });

      // 6. Login again with registered credentials
      const loginAgain = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password: 'MinhaSenha123' }
      });
      expect(loginAgain.statusCode).toBe(200);
      expect(loginAgain.json().user.role).toBe('participant');
    });

    it('valida campos obrigatórios no cadastro (nome, e-mail válido, senha >= 6)', async () => {
      const badName = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { name: '   ', email: 'a@b.com', password: 'password123' }
      });
      expect(badName.statusCode).toBe(400);

      const badEmail = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { name: 'João', email: 'invalido', password: 'password123' }
      });
      expect(badEmail.statusCode).toBe(400);

      const shortPass = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { name: 'João', email: 'joao@b.com', password: '123' }
      });
      expect(shortPass.statusCode).toBe(400);
    });

    it('retorna { user: null } em GET /api/auth/me para visitante sem cookie', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/auth/me' });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ user: null });
    });
  });

  describe('F01-AC3 / F01-C3 — Guardas de acesso e isolamento de organizador (R13)', () => {
    it('bloqueia visitante (401) e participante (403) em rotas de organizador e permite organizador (200)', async () => {
      // Visitor -> 401
      const visitorPing = await app.inject({
        method: 'GET',
        url: '/api/organizer/ping'
      });
      expect(visitorPing.statusCode).toBe(401);

      const visitorMe = await app.inject({
        method: 'GET',
        url: '/api/organizer/me'
      });
      expect(visitorMe.statusCode).toBe(401);

      // Participant -> 403
      const partLogin = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          email: 'participante@catraca.local',
          password: 'CatracaPart!2026'
        }
      });
      const partCookie = extractCookieHeader(partLogin.headers['set-cookie']);

      const partOrgPing = await app.inject({
        method: 'GET',
        url: '/api/organizer/ping',
        headers: { cookie: partCookie }
      });
      expect(partOrgPing.statusCode).toBe(403);

      const partOrgMe = await app.inject({
        method: 'GET',
        url: '/api/organizer/me',
        headers: { cookie: partCookie }
      });
      expect(partOrgMe.statusCode).toBe(403);

      // Organizer -> 200
      const orgLogin = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          email: 'organizador.a@catraca.local',
          password: 'CatracaOrgA!2026'
        }
      });
      const orgCookie = extractCookieHeader(orgLogin.headers['set-cookie']);

      const orgPing = await app.inject({
        method: 'GET',
        url: '/api/organizer/ping',
        headers: { cookie: orgCookie }
      });
      expect(orgPing.statusCode).toBe(200);
      expect(orgPing.json().user.id).toBe('usr_org_a');

      const orgMe = await app.inject({
        method: 'GET',
        url: '/api/organizer/me',
        headers: { cookie: orgCookie }
      });
      expect(orgMe.statusCode).toBe(200);
      expect(orgMe.json().user.role).toBe('organizer');

      // Also verify requireAuth and requireParticipant guards
      const authVisitor = await app.inject({
        method: 'GET',
        url: '/api/_test/auth-only'
      });
      expect(authVisitor.statusCode).toBe(401);

      const authOrg = await app.inject({
        method: 'GET',
        url: '/api/_test/auth-only',
        headers: { cookie: orgCookie }
      });
      expect(authOrg.statusCode).toBe(200);

      const partGuardVisitor = await app.inject({
        method: 'GET',
        url: '/api/_test/participant-only'
      });
      expect(partGuardVisitor.statusCode).toBe(401);

      const partGuardOrg = await app.inject({
        method: 'GET',
        url: '/api/_test/participant-only',
        headers: { cookie: orgCookie }
      });
      expect(partGuardOrg.statusCode).toBe(403);

      const partGuardPart = await app.inject({
        method: 'GET',
        url: '/api/_test/participant-only',
        headers: { cookie: partCookie }
      });
      expect(partGuardPart.statusCode).toBe(200);
    });

    it('rejeita sessões expiradas como não autenticadas', async () => {
      const expiredSessionId = `expired_${Date.now()}`;
      await pool.query(
        `INSERT INTO sessions (id, user_id, expires_at)
         VALUES ($1, 'usr_org_a', NOW() - INTERVAL '1 hour')`,
        [expiredSessionId]
      );

      const cookie = `${SESSION_COOKIE_NAME}=${expiredSessionId}`;
      const meRes = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie }
      });
      expect(meRes.statusCode).toBe(200);
      expect(meRes.json()).toEqual({ user: null });

      const orgRes = await app.inject({
        method: 'GET',
        url: '/api/organizer/ping',
        headers: { cookie }
      });
      expect(orgRes.statusCode).toBe(401);
    });
  });

  describe('F01-AC4 / F01-C4 — Guarda requirePartnerApiKey', () => {
    it('valida chave em tempo constante via isValidPartnerApiKey', () => {
      expect(isValidPartnerApiKey(partnerApiKey, partnerApiKey)).toBe(true);
      expect(isValidPartnerApiKey('invalida', partnerApiKey)).toBe(false);
      expect(isValidPartnerApiKey('', partnerApiKey)).toBe(false);
      expect(isValidPartnerApiKey(undefined, partnerApiKey)).toBe(false);
    });

    it('retorna 401 {"error":"unauthorized"} sem X-Api-Key ou com chave inválida e 200 com chave válida', async () => {
      const missingRes = await app.inject({
        method: 'GET',
        url: '/api/partner/ping'
      });
      expect(missingRes.statusCode).toBe(401);
      expect(missingRes.json()).toEqual({ error: 'unauthorized' });

      const invalidRes = await app.inject({
        method: 'GET',
        url: '/api/partner/ping',
        headers: { 'x-api-key': 'invalida' }
      });
      expect(invalidRes.statusCode).toBe(401);
      expect(invalidRes.json()).toEqual({ error: 'unauthorized' });

      const emptyRes = await app.inject({
        method: 'GET',
        url: '/api/partner/ping',
        headers: { 'x-api-key': '' }
      });
      expect(emptyRes.statusCode).toBe(401);
      expect(emptyRes.json()).toEqual({ error: 'unauthorized' });

      const validRes = await app.inject({
        method: 'GET',
        url: '/api/partner/ping',
        headers: { 'x-api-key': partnerApiKey }
      });
      expect(validRes.statusCode).toBe(200);
      expect(validRes.json()).toEqual({ ok: true });
    });
  });
});
