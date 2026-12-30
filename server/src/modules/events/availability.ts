import type { Pool, PoolClient } from 'pg';

export type EventStatus = 'draft' | 'published' | 'cancelled';

export type Queryable = Pick<Pool | PoolClient, 'query'>;

export interface EventAvailability {
  eventId: string;
  status: EventStatus;
  capacity: number;
  occupiedSeats: number;
  availableSeats: number;
}

export type OccupiedSeatsCounter = (
  db: Queryable,
  eventId: string
) => Promise<number>;

async function hasTicketsTable(db: Queryable): Promise<boolean> {
  const result = await db.query<{ exists: string | null }>(
    `SELECT to_regclass('public.tickets') AS exists`
  );
  return Boolean(result.rows[0]?.exists);
}

export async function defaultCountOccupiedSeats(
  db: Queryable,
  eventId: string
): Promise<number> {
  if (!(await hasTicketsTable(db))) {
    return 0;
  }

  const result = await db.query<{ occupied: string | number }>(
    `SELECT COUNT(*)::int AS occupied
     FROM tickets
     WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
    [eventId]
  );

  return Number(result.rows[0]?.occupied ?? 0);
}

let occupiedSeatsCounter: OccupiedSeatsCounter = defaultCountOccupiedSeats;

export function setOccupiedSeatsCounter(counter: OccupiedSeatsCounter): void {
  occupiedSeatsCounter = counter;
}

export function resetOccupiedSeatsCounter(): void {
  occupiedSeatsCounter = defaultCountOccupiedSeats;
}

export async function countOccupiedSeats(
  db: Queryable,
  eventId: string
): Promise<number> {
  return occupiedSeatsCounter(db, eventId);
}

export async function countOccupiedSeatsMap(
  db: Queryable,
  eventIds: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (eventIds.length === 0) {
    return counts;
  }

  if (occupiedSeatsCounter !== defaultCountOccupiedSeats) {
    for (const id of eventIds) {
      counts.set(id, await occupiedSeatsCounter(db, id));
    }
    return counts;
  }

  if (!(await hasTicketsTable(db))) {
    for (const id of eventIds) {
      counts.set(id, 0);
    }
    return counts;
  }

  const result = await db.query<{
    event_id: string;
    occupied: string | number;
  }>(
    `SELECT event_id, COUNT(*)::int AS occupied
     FROM tickets
     WHERE event_id = ANY($1::text[]) AND status IN ('pending', 'confirmed')
     GROUP BY event_id`,
    [eventIds]
  );

  for (const id of eventIds) {
    counts.set(id, 0);
  }
  for (const row of result.rows) {
    counts.set(row.event_id, Number(row.occupied));
  }

  return counts;
}

export function computeAvailableSeats(
  status: EventStatus,
  capacity: number,
  occupiedSeats: number
): number {
  if (status === 'cancelled') {
    return 0;
  }
  return Math.max(0, capacity - occupiedSeats);
}

export async function getEventAvailability(
  db: Queryable,
  eventId: string
): Promise<EventAvailability | null> {
  const result = await db.query<{
    id: string;
    status: EventStatus;
    capacity: number;
  }>(
    `SELECT id, status, capacity
     FROM events
     WHERE id = $1`,
    [eventId]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  const occupiedSeats = await countOccupiedSeats(db, row.id);
  const availableSeats = computeAvailableSeats(
    row.status,
    row.capacity,
    occupiedSeats
  );

  return {
    eventId: row.id,
    status: row.status,
    capacity: row.capacity,
    occupiedSeats,
    availableSeats
  };
}
