export type UserRole = 'participant' | 'organizer';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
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
