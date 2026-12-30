import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { hashPassword, verifyPassword } from './password.js';

export type UserRole = 'participant' | 'organizer';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface SessionResult {
  user: AuthUser;
  sessionId: string;
  expiresAt: Date;
}

export const SESSION_COOKIE_NAME = 'catraca_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class AuthError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(code: string, statusCode: number, message: string) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function createSession(
  pool: Pool,
  user: AuthUser
): Promise<SessionResult> {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await pool.query(
    `INSERT INTO sessions (id, user_id, expires_at)
     VALUES ($1, $2, $3)`,
    [sessionId, user.id, expiresAt]
  );

  return { user, sessionId, expiresAt };
}

export async function registerParticipant(
  pool: Pool,
  input: { name: unknown; email: unknown; password: unknown }
): Promise<SessionResult> {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const email = typeof input.email === 'string' ? normalizeEmail(input.email) : '';
  const password = typeof input.password === 'string' ? input.password : '';

  if (name.length === 0) {
    throw new AuthError('invalid_request', 400, 'Nome é obrigatório.');
  }
  if (!EMAIL_REGEX.test(email)) {
    throw new AuthError('invalid_request', 400, 'Informe um e-mail válido.');
  }
  if (password.length < 6) {
    throw new AuthError(
      'invalid_request',
      400,
      'A senha deve ter pelo menos 6 caracteres.'
    );
  }

  const id = `usr_${crypto.randomUUID()}`;
  const passwordHash = hashPassword(password);
  const role: UserRole = 'participant';

  try {
    await pool.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, name, email, passwordHash, role]
    );
  } catch (err: unknown) {
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      throw new AuthError('email_in_use', 409, 'E-mail já está em uso.');
    }
    throw err;
  }

  return createSession(pool, { id, name, email, role });
}

export async function loginUser(
  pool: Pool,
  input: { email: unknown; password: unknown }
): Promise<SessionResult> {
  const email = typeof input.email === 'string' ? normalizeEmail(input.email) : '';
  const password = typeof input.password === 'string' ? input.password : '';

  if (!email || !password) {
    throw new AuthError(
      'invalid_credentials',
      401,
      'E-mail ou senha inválidos.'
    );
  }

  const result = await pool.query<{
    id: string;
    name: string;
    email: string;
    password_hash: string;
    role: UserRole;
  }>(
    `SELECT id, name, email, password_hash, role
     FROM users
     WHERE email = $1`,
    [email]
  );

  const row = result.rows[0];
  if (!row || !verifyPassword(password, row.password_hash)) {
    throw new AuthError(
      'invalid_credentials',
      401,
      'E-mail ou senha inválidos.'
    );
  }

  const user: AuthUser = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role
  };

  return createSession(pool, user);
}

export async function getSessionUser(
  pool: Pool,
  sessionId: string | undefined
): Promise<AuthUser | null> {
  if (!sessionId) {
    return null;
  }

  const result = await pool.query<{
    id: string;
    name: string;
    email: string;
    role: UserRole;
  }>(
    `SELECT u.id, u.name, u.email, u.role
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.expires_at > NOW()`,
    [sessionId]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role
  };
}

export async function deleteSession(
  pool: Pool,
  sessionId: string | undefined
): Promise<void> {
  if (!sessionId) {
    return;
  }
  await pool.query('DELETE FROM sessions WHERE id = $1', [sessionId]);
}
