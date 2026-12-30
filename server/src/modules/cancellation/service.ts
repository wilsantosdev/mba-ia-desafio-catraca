import type { Pool } from 'pg';
import type { EventStatus } from '../events/availability.js';

export interface CancelEventResult {
  id: string;
  status: 'cancelled';
  refundedCount: number;
  cancelledCount: number;
}

export class CancellationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(code: string, statusCode: number, message: string) {
    super(message);
    this.name = 'CancellationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

interface LockedEventRow {
  id: string;
  organizer_id: string;
  status: EventStatus;
}

interface UpdatedTicketStatusRow {
  status: 'refunded' | 'cancelled';
}

export async function cancelEvent(
  pool: Pool,
  organizerId: string,
  eventId: string
): Promise<CancelEventResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Pessimistic lock on the event row (R11, R13)
    const eventResult = await client.query<LockedEventRow>(
      `SELECT id, organizer_id, status
       FROM events
       WHERE id = $1
       FOR UPDATE`,
      [eventId]
    );

    const event = eventResult.rows[0];
    // 2. Ownership isolation (R13)
    if (!event || event.organizer_id !== organizerId) {
      await client.query('ROLLBACK');
      throw new CancellationError(
        'event_not_found',
        404,
        'Evento não encontrado.'
      );
    }

    // 3. Only published events can be cancelled; cancellation is irreversible (R11)
    if (event.status !== 'published') {
      await client.query('ROLLBACK');
      const message =
        event.status === 'cancelled'
          ? 'Este evento já foi cancelado.'
          : 'Apenas eventos publicados podem ser cancelados.';
      throw new CancellationError('cannot_cancel_event', 409, message);
    }

    // 4. Mark event as cancelled irreversibly
    await client.query(
      `UPDATE events
       SET status = 'cancelled',
           cancelled_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [event.id]
    );

    // 5-6. Atomically transition confirmed -> refunded and pending -> cancelled
    // Single statement guarantees no ticket escapes if an in-flight gateway callback
    // transitions pending -> confirmed concurrently under READ COMMITTED.
    const ticketsResult = await client.query<UpdatedTicketStatusRow>(
      `UPDATE tickets
       SET status = CASE
                      WHEN status = 'confirmed' THEN 'refunded'
                      WHEN status = 'pending' THEN 'cancelled'
                    END,
           updated_at = NOW()
       WHERE event_id = $1 AND status IN ('confirmed', 'pending')
       RETURNING status`,
      [event.id]
    );

    let refundedCount = 0;
    let cancelledCount = 0;
    for (const row of ticketsResult.rows) {
      if (row.status === 'refunded') {
        refundedCount += 1;
      } else if (row.status === 'cancelled') {
        cancelledCount += 1;
      }
    }

    // 7. Close pending gateway jobs (SKIP LOCKED prevents deadlock with an in-flight
    // gateway worker, which itself guards on t.status = 'pending' AND e.status = 'published')
    await client.query(
      `UPDATE payment_jobs
       SET processed_at = NOW()
       WHERE ticket_id IN (
         SELECT pj.ticket_id
         FROM payment_jobs pj
         INNER JOIN tickets t ON t.id = pj.ticket_id
         WHERE t.event_id = $1 AND pj.processed_at IS NULL
         FOR UPDATE OF pj SKIP LOCKED
       )`,
      [event.id]
    );

    await client.query('COMMIT');

    return {
      id: event.id,
      status: 'cancelled',
      refundedCount,
      cancelledCount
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
