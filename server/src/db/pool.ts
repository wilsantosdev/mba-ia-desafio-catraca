import { Pool } from 'pg';

export function createPool(databaseUrl: string): Pool {
  return new Pool({
    connectionString: databaseUrl,
    max: 50,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });
}
