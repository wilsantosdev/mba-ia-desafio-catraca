import crypto from 'node:crypto';
import type { Pool } from 'pg';
import type { AppConfig } from '../../config.js';
import {
  type EventStatus,
  countOccupiedSeats
} from '../events/availability.js';

export { countOccupiedSeats };

export type TicketStatus =
  | 'pending'
  | 'confirmed'
  | 'declined'
  | 'cancelled'
  | 'refunded';

export type TicketChannel = 'web' | 'partner';

export type GatewayOutcome = 'confirmed' | 'declined';

export type GatewayTimingConfig = Pick<
  AppConfig,
  | 'gatewayFastMinMs'
  | 'gatewayFastMaxMs'
  | 'gatewaySlowMinMs'
  | 'gatewaySlowMaxMs'
>;

export interface GatewayDecision {
  outcome: GatewayOutcome;
  delayMs: number;
}

export interface PurchaseTicketInput {
  eventId: string;
  userId?: string | null;
  buyerEmail: string;
  cardNumber: unknown;
  channel: TicketChannel;
}

export interface PurchaseTicketResult {
  ticketId: string;
  code: string;
  status: 'pending';
}

export interface TicketDetail {
  ticketId: string;
  code: string;
  eventId: string;
  status: TicketStatus;
  checkedIn: boolean;
  priceCents: number;
  channel: TicketChannel;
  buyerEmail: string;
  userId: string | null;
}

export interface UserTicket {
  ticketId: string;
  eventId: string;
  eventName: string;
  eventStartsAt: string;
  eventLocation: string;
  status: TicketStatus;
  code: string;
  priceCents: number;
  checkedIn: boolean;
  createdAt: string;
}

export class TicketError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(code: string, statusCode: number, message: string) {
    super(message);
    this.name = 'TicketError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_CODE_RETRIES = 5;

function generateTicketId(): string {
  const bytes = crypto.randomBytes(12);
  let suffix = '';
  for (let i = 0; i < 12; i += 1) {
    suffix += ID_ALPHABET[bytes[i]! % ID_ALPHABET.length];
  }
  return `tkt_${suffix}`;
}

function generateTicketCode(): string {
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i += 1) {
    code += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return code;
}

function randomDelayBetween(minMs: number, maxMs: number): number {
  const safeMin = Math.max(0, Math.floor(minMs));
  const safeMax = Math.max(safeMin, Math.floor(maxMs));
  if (safeMax === safeMin) {
    return safeMin;
  }
  return crypto.randomInt(safeMin, safeMax + 1);
}

export function isValidCardNumber(cardNumber: unknown): cardNumber is string {
  return typeof cardNumber === 'string' && /^\d{16}$/.test(cardNumber);
}

export function determineGatewayDecision(
  cardNumber: string,
  config: GatewayTimingConfig
): GatewayDecision {
  if (cardNumber.endsWith('0001')) {
    return {
      outcome: 'confirmed',
      delayMs: randomDelayBetween(
        config.gatewayFastMinMs,
        config.gatewayFastMaxMs
      )
    };
  }

  if (cardNumber.endsWith('0002')) {
    return {
      outcome: 'declined',
      delayMs: randomDelayBetween(
        config.gatewayFastMinMs,
        config.gatewayFastMaxMs
      )
    };
  }

  if (cardNumber.endsWith('0003')) {
    return {
      outcome: 'confirmed',
      delayMs: randomDelayBetween(
        config.gatewaySlowMinMs,
        config.gatewaySlowMaxMs
      )
    };
  }

  if (cardNumber.endsWith('0004')) {
    return {
      outcome: 'declined',
      delayMs: randomDelayBetween(
        config.gatewaySlowMinMs,
        config.gatewaySlowMaxMs
      )
    };
  }

  return {
    outcome: 'declined',
    delayMs: randomDelayBetween(
      config.gatewayFastMinMs,
      config.gatewayFastMaxMs
    )
  };
}

interface LockedEventRow {
  id: string;
  capacity: number;
  price_cents: number;
  status: EventStatus;
}

interface PgErrorWithCode {
  code?: string;
}

export async function purchaseTicket(
  pool: Pool,
  config: GatewayTimingConfig,
  input: PurchaseTicketInput
): Promise<PurchaseTicketResult> {
  // 1. Validate 16-digit card number BEFORE touching DB (R06 / Partner API ordering)
  if (!isValidCardNumber(input.cardNumber)) {
    throw new TicketError(
      'invalid_request',
      422,
      'Número de cartão inválido. Informe exatamente 16 dígitos numéricos.'
    );
  }

  const buyerEmail =
    typeof input.buyerEmail === 'string' ? input.buyerEmail.trim() : '';
  if (!buyerEmail) {
    throw new TicketError(
      'invalid_request',
      422,
      'E-mail do comprador é obrigatório.'
    );
  }

  const decision = determineGatewayDecision(input.cardNumber, config);
  const cardLast4 = input.cardNumber.slice(-4);
  const userId = input.userId ?? null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 2. Pessimistic lock on event row (R07)
    const eventResult = await client.query<LockedEventRow>(
      `SELECT id, capacity, price_cents, status
       FROM events
       WHERE id = $1
       FOR UPDATE`,
      [input.eventId]
    );

    const event = eventResult.rows[0];
    // 3. Only published events can be purchased (R02, R11)
    if (!event || event.status !== 'published') {
      await client.query('ROLLBACK');
      throw new TicketError(
        'event_not_available',
        404,
        'Evento não está disponível para compra.'
      );
    }

    // 4. Count currently occupied seats (pending + confirmed) (R05)
    const occupiedResult = await client.query<{ occupied: string | number }>(
      `SELECT COUNT(*)::int AS occupied
       FROM tickets
       WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [event.id]
    );

    const occupied = Number(occupiedResult.rows[0]?.occupied ?? 0);
    // 5. Reject if sold out (R07)
    if (occupied >= event.capacity) {
      await client.query('ROLLBACK');
      throw new TicketError('sold_out', 409, 'Ingressos esgotados');
    }

    // 6-7. Insert pending ticket with price snapshot (R03, R06) and retry on unique collision
    let ticketId = '';
    let code = '';
    let inserted = false;

    for (let attempt = 0; attempt < MAX_CODE_RETRIES; attempt += 1) {
      ticketId = generateTicketId();
      code = generateTicketCode();
      await client.query('SAVEPOINT insert_ticket');
      try {
        await client.query(
          `INSERT INTO tickets (
             id, event_id, user_id, buyer_email, channel, code, price_cents, status, checked_in
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', FALSE)`,
          [
            ticketId,
            event.id,
            userId,
            buyerEmail,
            input.channel,
            code,
            event.price_cents
          ]
        );
        await client.query('RELEASE SAVEPOINT insert_ticket');
        inserted = true;
        break;
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT insert_ticket');
        const pgErr = err as PgErrorWithCode;
        if (pgErr.code === '23505' && attempt < MAX_CODE_RETRIES - 1) {
          continue;
        }
        throw err;
      }
    }

    if (!inserted) {
      throw new Error('Failed to generate unique ticket code');
    }

    // 8. Schedule simulated asynchronous gateway job (R06, R08)
    await client.query(
      `INSERT INTO payment_jobs (ticket_id, card_last4, desired_outcome, execute_at)
       VALUES ($1, $2, $3, NOW() + ($4 * INTERVAL '1 millisecond'))`,
      [ticketId, cardLast4, decision.outcome, decision.delayMs]
    );

    // 9. Commit immediately without waiting for gateway (R06)
    await client.query('COMMIT');

    return {
      ticketId,
      code,
      status: 'pending'
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore if already rolled back
    }
    throw err;
  } finally {
    client.release();
  }
}

interface TicketDetailRow {
  id: string;
  code: string;
  event_id: string;
  status: TicketStatus;
  checked_in: boolean;
  price_cents: number;
  channel: TicketChannel;
  buyer_email: string;
  user_id: string | null;
}

export async function getTicketById(
  pool: Pool,
  ticketId: string
): Promise<TicketDetail | null> {
  const result = await pool.query<TicketDetailRow>(
    `SELECT id, code, event_id, status, checked_in, price_cents, channel, buyer_email, user_id
     FROM tickets
     WHERE id = $1`,
    [ticketId]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    ticketId: row.id,
    code: row.code,
    eventId: row.event_id,
    status: row.status,
    checkedIn: row.checked_in,
    priceCents: row.price_cents,
    channel: row.channel,
    buyerEmail: row.buyer_email,
    userId: row.user_id
  };
}

interface UserTicketRow {
  ticket_id: string;
  event_id: string;
  event_name: string;
  event_starts_at: Date;
  event_location: string;
  status: TicketStatus;
  code: string;
  price_cents: number;
  checked_in: boolean;
  created_at: Date;
}

export async function listUserTickets(
  pool: Pool,
  userId: string
): Promise<UserTicket[]> {
  const result = await pool.query<UserTicketRow>(
    `SELECT
       t.id AS ticket_id,
       t.event_id,
       e.name AS event_name,
       e.starts_at AS event_starts_at,
       e.location AS event_location,
       t.status,
       t.code,
       t.price_cents,
       t.checked_in,
       t.created_at
     FROM tickets t
     INNER JOIN events e ON e.id = t.event_id
     WHERE t.user_id = $1
     ORDER BY t.created_at DESC`,
    [userId]
  );

  return result.rows.map((row) => ({
    ticketId: row.ticket_id,
    eventId: row.event_id,
    eventName: row.event_name,
    eventStartsAt: row.event_starts_at.toISOString(),
    eventLocation: row.event_location,
    status: row.status,
    code: row.code,
    priceCents: row.price_cents,
    checkedIn: row.checked_in,
    createdAt: row.created_at.toISOString()
  }));
}
