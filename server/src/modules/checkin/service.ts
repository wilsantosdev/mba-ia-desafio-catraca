import type { Pool } from 'pg';
import {
  type EventStatus,
  computeAvailableSeats
} from '../events/availability.js';
import type { TicketStatus } from '../tickets/service.js';

export type CheckInMessage =
  | 'Ingresso inválido para este evento'
  | 'Evento cancelado'
  | 'Ingresso não confirmado'
  | 'Ingresso já utilizado'
  | 'Entrada liberada';

export interface CheckInResult {
  allowed: boolean;
  message: CheckInMessage;
}

export interface EventDashboard {
  confirmed: number;
  pending: number;
  checkedIn: number;
  availableSeats: number;
  revenueCents: number;
  refunded: number;
}

export class CheckinError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(code: string, statusCode: number, message: string) {
    super(message);
    this.name = 'CheckinError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

interface EventOwnershipRow {
  id: string;
  organizer_id: string;
  status: EventStatus;
}

interface TicketCheckInRow {
  id: string;
  event_id: string;
  status: TicketStatus;
  checked_in: boolean;
}

interface EventStatusRow {
  status: EventStatus;
}

interface DashboardRow {
  capacity: number;
  status: EventStatus;
  confirmed: string | number;
  pending: string | number;
  checked_in: string | number;
  revenue_cents: string | number;
  refunded: string | number;
}

export async function performCheckIn(
  pool: Pool,
  organizerId: string,
  eventId: string,
  rawCode: unknown
): Promise<CheckInResult> {
  const code = typeof rawCode === 'string' ? rawCode.trim() : '';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // R13: Verify event exists AND belongs to the authenticated organizer
    const eventOwnershipResult = await client.query<EventOwnershipRow>(
      `SELECT id, organizer_id, status
       FROM events
       WHERE id = $1`,
      [eventId]
    );

    const ownedEvent = eventOwnershipResult.rows[0];
    if (!ownedEvent || ownedEvent.organizer_id !== organizerId) {
      await client.query('ROLLBACK');
      throw new CheckinError('event_not_found', 404, 'Evento não encontrado.');
    }

    // R10 Step 1: Ticket must exist and belong to this event
    if (!code) {
      await client.query('ROLLBACK');
      return {
        allowed: false,
        message: 'Ingresso inválido para este evento'
      };
    }

    const ticketResult = await client.query<TicketCheckInRow>(
      `SELECT id, event_id, status, checked_in
       FROM tickets
       WHERE code = $1 AND event_id = $2
       FOR UPDATE`,
      [code, eventId]
    );

    const ticket = ticketResult.rows[0];
    if (!ticket) {
      await client.query('ROLLBACK');
      return {
        allowed: false,
        message: 'Ingresso inválido para este evento'
      };
    }

    // R10 Step 2: Check event status (re-read inside transaction after locking ticket)
    const currentEventResult = await client.query<EventStatusRow>(
      `SELECT status
       FROM events
       WHERE id = $1`,
      [eventId]
    );
    const currentStatus = currentEventResult.rows[0]?.status ?? ownedEvent.status;
    if (currentStatus === 'cancelled') {
      await client.query('ROLLBACK');
      return {
        allowed: false,
        message: 'Evento cancelado'
      };
    }

    // R10 Step 3: Ticket must be confirmed
    if (ticket.status !== 'confirmed') {
      await client.query('ROLLBACK');
      return {
        allowed: false,
        message: 'Ingresso não confirmado'
      };
    }

    // R10 Step 4: Ticket must not have been checked in yet
    if (ticket.checked_in) {
      await client.query('ROLLBACK');
      return {
        allowed: false,
        message: 'Ingresso já utilizado'
      };
    }

    // R10 Step 5: Mark ticket as checked in and allow entry
    await client.query(
      `UPDATE tickets
       SET checked_in = TRUE,
           checked_in_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [ticket.id]
    );

    await client.query('COMMIT');
    return {
      allowed: true,
      message: 'Entrada liberada'
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback errors if already rolled back
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function getEventDashboard(
  pool: Pool,
  organizerId: string,
  eventId: string
): Promise<EventDashboard> {
  const result = await pool.query<DashboardRow>(
    `SELECT
       e.capacity,
       e.status,
       COUNT(t.id) FILTER (WHERE t.status = 'confirmed')::int AS confirmed,
       COUNT(t.id) FILTER (WHERE t.status = 'pending')::int AS pending,
       COUNT(t.id) FILTER (WHERE t.status = 'confirmed' AND t.checked_in = TRUE)::int AS checked_in,
       COALESCE(SUM(t.price_cents) FILTER (WHERE t.status = 'confirmed'), 0)::bigint AS revenue_cents,
       COUNT(t.id) FILTER (WHERE t.status = 'refunded')::int AS refunded
     FROM events e
     LEFT JOIN tickets t ON t.event_id = e.id
     WHERE e.id = $1 AND e.organizer_id = $2
     GROUP BY e.id, e.capacity, e.status`,
    [eventId, organizerId]
  );

  const row = result.rows[0];
  if (!row) {
    throw new CheckinError('event_not_found', 404, 'Evento não encontrado.');
  }

  const confirmed = Number(row.confirmed);
  const pending = Number(row.pending);
  const checkedIn = Number(row.checked_in);
  const revenueCents = Number(row.revenue_cents);
  const refunded = Number(row.refunded);
  const availableSeats = computeAvailableSeats(
    row.status,
    row.capacity,
    confirmed + pending
  );

  return {
    confirmed,
    pending,
    checkedIn,
    availableSeats,
    revenueCents,
    refunded
  };
}
