import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { hashPassword } from '../modules/auth/password.js';
import { loadConfig } from '../config.js';
import { createPool } from './pool.js';
import { runMigrations } from './migrate.js';

interface SeedUser {
  id: string;
  name: string;
  email: string;
  password: string;
  role: 'organizer' | 'participant';
}

export const SEED_USERS: readonly SeedUser[] = [
  {
    id: 'usr_org_a',
    name: 'Organizador A',
    email: 'organizador.a@catraca.local',
    password: 'CatracaOrgA!2026',
    role: 'organizer'
  },
  {
    id: 'usr_org_b',
    name: 'Organizador B',
    email: 'organizador.b@catraca.local',
    password: 'CatracaOrgB!2026',
    role: 'organizer'
  },
  {
    id: 'usr_part_1',
    name: 'Participante Padrão',
    email: 'participante@catraca.local',
    password: 'CatracaPart!2026',
    role: 'participant'
  }
];

export async function runSeed(pool: Pool): Promise<void> {
  for (const user of SEED_USERS) {
    const passwordHash = hashPassword(user.password);
    await pool.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE
       SET name = EXCLUDED.name,
           password_hash = EXCLUDED.password_hash,
           role = EXCLUDED.role`,
      [user.id, user.name, user.email.toLowerCase(), passwordHash, user.role]
    );
  }
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === currentFile) {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  runMigrations(pool)
    .then(() => runSeed(pool))
    .then(async () => {
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Seed error:', err);
      await pool.end();
      process.exit(1);
    });
}
