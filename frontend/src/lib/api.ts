import { supabase } from './supabase';

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL?.trim() || 'http://localhost:8000'
).replace(/\/+$/, '');

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  message?: string | null;
}

/**
 * Retrieves a valid Supabase access token (NEVER the refresh token).
 * Automatically calls `supabase.auth.refreshSession()` when `forceRefresh` is true
 * OR when the cached access token is missing/expiring within 60 seconds.
 */
export async function getAccessToken(forceRefresh = false): Promise<string | null> {
  if (!supabase) return null;

  if (forceRefresh) {
    const { data, error } = await supabase.auth.refreshSession();
    if (error || !data.session?.access_token) return null;
    return data.session.access_token;
  }

  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session?.access_token) {
    const refreshed = await supabase.auth.refreshSession();
    return refreshed.data.session?.access_token ?? null;
  }

  const expiresAtMs = session.expires_at ? session.expires_at * 1000 : 0;
  if (!expiresAtMs || expiresAtMs <= Date.now() + 60_000) {
    const refreshed = await supabase.auth.refreshSession();
    if (!refreshed.error && refreshed.data.session?.access_token) {
      return refreshed.data.session.access_token;
    }
    return null;
  }

  return session.access_token;
}

/**
 * Authenticated fetch wrapper with automatic Supabase session refresh and
 * single retry on HTTP 401. Never fabricates sessions or bypasses auth.
 */
export async function fetchWithAuthRetry(
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  const token = await getAccessToken(false);
  if (!token) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  const buildHeaders = (accessToken: string) => {
    const headers = new Headers(options.headers);
    headers.set('Authorization', `Bearer ${accessToken}`);
    if (
      options.body &&
      !(options.body instanceof FormData) &&
      !headers.has('Content-Type')
    ) {
      headers.set('Content-Type', 'application/json');
    }
    return headers;
  };

  let res = await fetch(url, {
    ...options,
    headers: buildHeaders(token),
  });

  if (res.status === 401) {
    const freshToken = await getAccessToken(true);
    if (!freshToken) {
      throw new Error('Your session has expired. Please sign in again.');
    }
    res = await fetch(url, {
      ...options,
      headers: buildHeaders(freshToken),
    });
    if (res.status === 401) {
      throw new Error('Your session has expired. Please sign in again.');
    }
  }

  return res;
}

/**
 * Authenticated request helper for the FastAPI backend (`/api/v1/*`).
 * Automatically attaches and refreshes the signed-in user's Supabase JWT Bearer token.
 */
export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetchWithAuthRetry(`${API_BASE_URL}${path}`, options);

  const payload = (await res.json().catch(() => null)) as
    | (ApiEnvelope<T> & { error?: string })
    | null;

  if (!res.ok) {
    throw new Error(payload?.error || `API request failed (${res.status})`);
  }

  if (payload && 'data' in payload) {
    return payload.data;
  }
  return payload as T;
}

export async function checkBackendHealth(): Promise<{
  ok: boolean;
  databaseConnected: boolean;
}> {
  try {
    const res = await fetch(`${API_BASE_URL}/health/db`);
    if (!res.ok) return { ok: false, databaseConnected: false };
    const data = (await res.json()) as {
      status?: string;
      database?: { connected?: boolean };
    };
    return {
      ok: data.status === 'ok' || data.status === 'degraded',
      databaseConnected: Boolean(data.database?.connected),
    };
  } catch {
    return { ok: false, databaseConnected: false };
  }
}

export { API_BASE_URL };
