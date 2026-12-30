import crypto from 'node:crypto';
import type { Pool } from 'pg';
import {
  type EventStatus,
  computeAvailableSeats,
  countOccupiedSeats,
  countOccupiedSeatsMap
} from './availability.js';

export type { EventStatus } from './availability.js';

export interface PublicEvent {
  id: string;
  name: string;
  startsAt: string;
  location: string;
  capacity: number;
  priceCents: number;
  availableSeats: number;
}

export interface OrganizerEvent {
  id: string;
  organizerId: string;
  name: string;
  startsAt: string;
  location: string;
  capacity: number;
  priceCents: number;
  status: EventStatus;
  availableSeats: number;
  occupiedSeats: number;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  starts_at: Date;
  location: string;
  capacity: number;
  price_cents: number;
  status: EventStatus;
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface CreateEventInput {
  name: unknown;
  startsAt: unknown;
  location: unknown;
  capacity: unknown;
  priceCents: unknown;
}

export interface UpdateEventInput {
  name?: unknown;
  startsAt?: unknown;
  location?: unknown;
  capacity?: unknown;
  priceCents?: unknown;
}

export class EventError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(code: string, statusCode: number, message: string) {
    super(message);
    this.name = 'EventError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

function generateEventId(): string {
  const bytes = crypto.randomBytes(8);
  let suffix = '';
  for (let i = 0; i < 8; i += 1) {
    suffix += ID_ALPHABET[bytes[i]! % ID_ALPHABET.length];
  }
  return `evt_${suffix}`;
}

function validateNonEmptyString(
  value: unknown,
  fieldLabel: string
): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new EventError(
      'invalid_request',
      422,
      `${fieldLabel} é obrigatório.`
    );
  }
  return value.trim();
}

function validateFutureStartsAt(value: unknown, nowMs = Date.now()): Date {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new EventError(
      'invalid_request',
      422,
      'Data de início é obrigatória.'
    );
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new EventError(
      'invalid_request',
      422,
      'Data de início inválida.'
    );
  }
  if (parsed.getTime() <= nowMs) {
    throw new EventError(
      'starts_at_must_be_future',
      422,
      'A data de início deve estar no futuro.'
    );
  }
  return parsed;
}

function validateCapacity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new EventError(
      'invalid_capacity',
      422,
      'A lotação deve ser um número inteiro maior ou igual a 1.'
    );
  }
  return value;
}

function validatePriceCents(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new EventError(
      'invalid_price',
      422,
      'O preço do ingresso deve ser maior que zero.'
    );
  }
  return value;
}

function mapPublicEvent(row: EventRow, occupiedSeats: number): PublicEvent {
  return {
    id: row.id,
    name: row.name,
    startsAt: row.starts_at.toISOString(),
    location: row.location,
    capacity: row.capacity,
    priceCents: row.price_cents,
    availableSeats: computeAvailableSeats(
      row.status,
      row.capacity,
      occupiedSeats
    )
  };
}

function mapOrganizerEvent(
  row: EventRow,
  occupiedSeats: number
): OrganizerEvent {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    name: row.name,
    startsAt: row.starts_at.toISOString(),
    location: row.location,
    capacity: row.capacity,
    priceCents: row.price_cents,
    status: row.status,
    occupiedSeats,
    availableSeats: computeAvailableSeats(
      row.status,
      row.capacity,
      occupiedSeats
    ),
    cancelledAt: row.cancelled_at ? row.cancelled_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

export async function listPublicEvents(pool: Pool): Promise<PublicEvent[]> {
  const result = await pool.query<EventRow>(
    `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents,
            status, cancelled_at, created_at, updated_at
     FROM events
     WHERE status = 'published'
     ORDER BY starts_at ASC, created_at ASC`
  );

  const ids = result.rows.map((r) => r.id);
  const occupiedMap = await countOccupiedSeatsMap(pool, ids);

  return result.rows.map((row) =>
    mapPublicEvent(row, occupiedMap.get(row.id) ?? 0)
  );
}

export async function getPublicEvent(
  pool: Pool,
  eventId: string
): Promise<PublicEvent | null> {
  const result = await pool.query<EventRow>(
    `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents,
            status, cancelled_at, created_at, updated_at
     FROM events
     WHERE id = $1 AND status = 'published'`,
    [eventId]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  const occupiedSeats = await countOccupiedSeats(pool, row.id);
  return mapPublicEvent(row, occupiedSeats);
}

export async function listOrganizerEvents(
  pool: Pool,
  organizerId: string
): Promise<OrganizerEvent[]> {
  const result = await pool.query<EventRow>(
    `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents,
            status, cancelled_at, created_at, updated_at
     FROM events
     WHERE organizer_id = $1
     ORDER BY created_at DESC, starts_at ASC`,
    [organizerId]
  );

  const ids = result.rows.map((r) => r.id);
  const occupiedMap = await countOccupiedSeatsMap(pool, ids);

  return result.rows.map((row) =>
    mapOrganizerEvent(row, occupiedMap.get(row.id) ?? 0)
  );
}

export async function getOrganizerEvent(
  pool: Pool,
  organizerId: string,
  eventId: string
): Promise<OrganizerEvent> {
  const result = await pool.query<EventRow>(
    `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents,
            status, cancelled_at, created_at, updated_at
     FROM events
     WHERE id = $1 AND organizer_id = $2`,
    [eventId, organizerId]
  );

  const row = result.rows[0];
  if (!row) {
    throw new EventError('event_not_found', 404, 'Evento não encontrado.');
  }

  const occupiedSeats = await countOccupiedSeats(pool, row.id);
  return mapOrganizerEvent(row, occupiedSeats);
}

export async function createEvent(
  pool: Pool,
  organizerId: string,
  input: CreateEventInput
): Promise<OrganizerEvent> {
  const name = validateNonEmptyString(input.name, 'Nome do evento');
  const location = validateNonEmptyString(input.location, 'Local do evento');
  const startsAt = validateFutureStartsAt(input.startsAt);
  const capacity = validateCapacity(input.capacity);
  const priceCents = validatePriceCents(input.priceCents);

  const id = generateEventId();

  const result = await pool.query<EventRow>(
    `INSERT INTO events (
       id, organizer_id, name, starts_at, location, capacity, price_cents, status
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
     RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents,
               status, cancelled_at, created_at, updated_at`,
    [id, organizerId, name, startsAt, location, capacity, priceCents]
  );

  return mapOrganizerEvent(result.rows[0]!, 0);
}

export async function updateEvent(
  pool: Pool,
  organizerId: string,
  eventId: string,
  input: UpdateEventInput
): Promise<OrganizerEvent> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingResult = await client.query<EventRow>(
      `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents,
              status, cancelled_at, created_at, updated_at
       FROM events
       WHERE id = $1
       FOR UPDATE`,
      [eventId]
    );

    const existing = existingResult.rows[0];
    if (!existing || existing.organizer_id !== organizerId) {
      await client.query('ROLLBACK');
      throw new EventError('event_not_found', 404, 'Evento não encontrado.');
    }

    if (existing.status === 'cancelled') {
      await client.query('ROLLBACK');
      throw new EventError(
        'event_cancelled',
        409,
        'Eventos cancelados não podem ser editados.'
      );
    }

    const nextName =
      input.name !== undefined
        ? validateNonEmptyString(input.name, 'Nome do evento')
        : existing.name;

    const nextLocation =
      input.location !== undefined
        ? validateNonEmptyString(input.location, 'Local do evento')
        : existing.location;

    const nextStartsAt =
      input.startsAt !== undefined
        ? validateFutureStartsAt(input.startsAt)
        : existing.starts_at;

    const nextCapacity =
      input.capacity !== undefined
        ? validateCapacity(input.capacity)
        : existing.capacity;

    const nextPriceCents =
      input.priceCents !== undefined
        ? validatePriceCents(input.priceCents)
        : existing.price_cents;

    const occupiedSeats = await countOccupiedSeats(client, eventId);
    if (nextCapacity < occupiedSeats) {
      await client.query('ROLLBACK');
      throw new EventError(
        'capacity_below_occupied',
        422,
        'A lotação não pode ser menor que o número de vagas já ocupadas.'
      );
    }

    const updatedResult = await client.query<EventRow>(
      `UPDATE events
       SET name = $1,
           starts_at = $2,
           location = $3,
           capacity = $4,
           price_cents = $5,
           updated_at = NOW()
       WHERE id = $6
       RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents,
                 status, cancelled_at, created_at, updated_at`,
      [
        nextName,
        nextStartsAt,
        nextLocation,
        nextCapacity,
        nextPriceCents,
        eventId
      ]
    );

    await client.query('COMMIT');
    return mapOrganizerEvent(updatedResult.rows[0]!, occupiedSeats);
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

export async function publishEvent(
  pool: Pool,
  organizerId: string,
  eventId: string
): Promise<OrganizerEvent> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingResult = await client.query<EventRow>(
      `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents,
              status, cancelled_at, created_at, updated_at
       FROM events
       WHERE id = $1
       FOR UPDATE`,
      [eventId]
    );

    const existing = existingResult.rows[0];
    if (!existing || existing.organizer_id !== organizerId) {
      await client.query('ROLLBACK');
      throw new EventError('event_not_found', 404, 'Evento não encontrado.');
    }

    if (existing.status === 'cancelled') {
      await client.query('ROLLBACK');
      throw new EventError(
        'event_cancelled',
        409,
        'Eventos cancelados não podem ser publicados.'
      );
    }

    let row = existing;
    if (existing.status === 'draft') {
      const updatedResult = await client.query<EventRow>(
        `UPDATE events
         SET status = 'published',
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents,
                   status, cancelled_at, created_at, updated_at`,
        [eventId]
      );
      row = updatedResult.rows[0]!;
    }

    const occupiedSeats = await countOccupiedSeats(client, eventId);
    await client.query('COMMIT');
    return mapOrganizerEvent(row, occupiedSeats);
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
