import { useAuthStore, type User } from '../stores/auth';

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';

// Every error from our API looks like { error: { code, message, details? } }.
// This class carries those parts so screens can react to the code (for example EMAIL_TAKEN).
export interface FieldIssue {
  field: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: FieldIssue[];

  constructor(status: number, code: string, message: string, details: FieldIssue[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface SessionResponse {
  user: User;
  accessToken: string;
}

// ---- Refreshing the session ----------------------------------------------------------

// If five requests fail with 401 at the same moment, we must refresh ONCE, not five times.
// The server rotates the refresh token on every use and treats a reused one as theft, so a
// second parallel refresh would log the user out. All callers share the same promise.
let refreshing: Promise<boolean> | null = null;

export function refreshSession(): Promise<boolean> {
  refreshing ??= doRefresh().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function doRefresh(): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include', // send the httpOnly refresh cookie
    });
    if (!res.ok) return false;
    const data = (await res.json()) as SessionResponse;
    useAuthStore.getState().setSession(data.user, data.accessToken);
    return true;
  } catch {
    return false; // network problem: treat as "not logged in" for now
  }
}

// ---- Making requests -----------------------------------------------------------------

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
  body?: unknown;
  // Public calls (login, register, invite) skip the token and the refresh-and-retry step.
  auth?: boolean;
}

async function send(path: string, { method = 'GET', body }: RequestOptions, token: string | null) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'include',
  });
}

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const data = (await res.json()) as {
      error?: { code?: string; message?: string; details?: FieldIssue[] };
    };
    return new ApiError(
      res.status,
      data.error?.code ?? 'UNKNOWN',
      data.error?.message ?? 'Something went wrong',
      data.error?.details,
    );
  } catch {
    return new ApiError(res.status, 'UNKNOWN', 'Something went wrong');
  }
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const useAuth = options.auth ?? true;
  const currentToken = () => useAuthStore.getState().accessToken;
  const token = useAuth ? currentToken() : null;
  let res = await send(path, options, token);

  // The access token lives only 15 minutes. On a 401, quietly get a new one and try once more.
  if (res.status === 401 && useAuth) {
    // While this request was on its way, another one may already have fetched a new token.
    const alreadyReplaced = currentToken() !== null && currentToken() !== token;
    if (alreadyReplaced || (await refreshSession())) {
      res = await send(path, options, currentToken());
    } else {
      useAuthStore.getState().clearSession(); // the guard then sends the user to /login
    }
  }

  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
