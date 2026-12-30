export type UserRole = 'participant' | 'organizer';

export type EventStatus = 'draft' | 'published' | 'cancelled';

export type TicketStatus =
  | 'pending'
  | 'confirmed'
  | 'declined'
  | 'cancelled'
  | 'refunded';

export interface PurchaseTicketResponse {
  ticketId: string;
  code: string;
  status: 'pending';
}

export interface MyTicket {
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

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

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

export interface CreateEventPayload {
  name: string;
  startsAt: string;
  location: string;
  capacity: number;
  priceCents: number;
}

export interface UpdateEventPayload {
  name?: string;
  startsAt?: string;
  location?: string;
  capacity?: number;
  priceCents?: number;
}

export interface CancelEventResponse {
  id: string;
  status: 'cancelled';
  refundedCount: number;
  cancelledCount: number;
}

export interface EventDashboard {
  confirmed: number;
  pending: number;
  checkedIn: number;
  availableSeats: number;
  revenueCents: number;
  refunded: number;
}

export interface CheckInResponse {
  allowed: boolean;
  message: string;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...options,
    credentials: 'include',
    headers
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const errObj = (data ?? {}) as { error?: string; message?: string };
    throw new ApiError(
      response.status,
      errObj.error || 'request_failed',
      errObj.message || 'Erro ao processar requisição.'
    );
  }

  return data as T;
}

export async function getMe(): Promise<AuthUser | null> {
  const data = await apiFetch<{ user: AuthUser | null }>('/api/auth/me');
  return data.user;
}

export async function loginRequest(
  email: string,
  password: string
): Promise<AuthUser> {
  const data = await apiFetch<{ user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  });
  return data.user;
}

export async function registerRequest(
  name: string,
  email: string,
  password: string
): Promise<AuthUser> {
  const data = await apiFetch<{ user: AuthUser }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name, email, password })
  });
  return data.user;
}

export async function logoutRequest(): Promise<void> {
  await apiFetch<void>('/api/auth/logout', { method: 'POST' });
}

export async function listPublicEvents(): Promise<PublicEvent[]> {
  return apiFetch<PublicEvent[]>('/api/events');
}

export async function getPublicEvent(eventId: string): Promise<PublicEvent> {
  return apiFetch<PublicEvent>(`/api/events/${encodeURIComponent(eventId)}`);
}

export async function listOrganizerEvents(): Promise<OrganizerEvent[]> {
  return apiFetch<OrganizerEvent[]>('/api/organizer/events');
}

export async function createOrganizerEvent(
  payload: CreateEventPayload
): Promise<OrganizerEvent> {
  return apiFetch<OrganizerEvent>('/api/organizer/events', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function getOrganizerEvent(
  eventId: string
): Promise<OrganizerEvent> {
  return apiFetch<OrganizerEvent>(
    `/api/organizer/events/${encodeURIComponent(eventId)}`
  );
}

export async function updateOrganizerEvent(
  eventId: string,
  payload: UpdateEventPayload
): Promise<OrganizerEvent> {
  return apiFetch<OrganizerEvent>(
    `/api/organizer/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload)
    }
  );
}

export async function publishOrganizerEvent(
  eventId: string
): Promise<OrganizerEvent> {
  return apiFetch<OrganizerEvent>(
    `/api/organizer/events/${encodeURIComponent(eventId)}/publish`,
    {
      method: 'POST'
    }
  );
}

export async function cancelOrganizerEvent(
  eventId: string
): Promise<CancelEventResponse> {
  return apiFetch<CancelEventResponse>(
    `/api/organizer/events/${encodeURIComponent(eventId)}/cancel`,
    {
      method: 'POST'
    }
  );
}

export async function purchaseEventTicket(
  eventId: string,
  cardNumber: string
): Promise<PurchaseTicketResponse> {
  return apiFetch<PurchaseTicketResponse>(
    `/api/events/${encodeURIComponent(eventId)}/purchases`,
    {
      method: 'POST',
      body: JSON.stringify({ cardNumber })
    }
  );
}

export async function listMyTickets(): Promise<MyTicket[]> {
  return apiFetch<MyTicket[]>('/api/tickets/mine');
}

export async function getOrganizerEventDashboard(
  eventId: string
): Promise<EventDashboard> {
  return apiFetch<EventDashboard>(
    `/api/organizer/events/${encodeURIComponent(eventId)}/dashboard`
  );
}

export async function checkInOrganizerEventTicket(
  eventId: string,
  code: string
): Promise<CheckInResponse> {
  return apiFetch<CheckInResponse>(
    `/api/organizer/events/${encodeURIComponent(eventId)}/check-in`,
    {
      method: 'POST',
      body: JSON.stringify({ code })
    }
  );
}
