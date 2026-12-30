import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { buildApp } from '../src/app.js';

describe('Harness health & migrations', () => {
  let pool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    const config = loadConfig();
    pool = createPool(config.databaseUrl);
    await runMigrations(pool);
    await runSeed(pool);
    app = await buildApp({ pool, config });
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('responds 200 on GET /health in simulated gateway mode', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', gatewayMode: 'simulated' });
  });
});
