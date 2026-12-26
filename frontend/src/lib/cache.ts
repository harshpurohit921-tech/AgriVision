/**
 * Lightweight in-memory stale-while-revalidate (SWR) TTL cache for AgriVision API responses.
 * Prevents slow repeated round-trips to remote Supabase PostgreSQL when switching
 * between Home, My Farm, Scan, Reports, and Insights, while invalidating immediately on writes.
 */

interface CacheEntry<T> {
  value: T;
  updatedAt: number;
  expiresAt: number;
}

const store = new Map<string, CacheEntry<unknown>>();
const DEFAULT_TTL_MS = 300_000; // 5 minutes (invalidated immediately on every create/edit/delete write)
const DEFAULT_FRESH_MS = 60_000; // 1 minute fresh window; 1m–5m serves instantly & refreshes in background

export function getCached<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.value as T;
}

export function isCacheFresh(key: string, freshMs: number = DEFAULT_FRESH_MS): boolean {
  const entry = store.get(key);
  if (!entry) return false;
  const now = Date.now();
  return now <= entry.expiresAt && now - entry.updatedAt <= freshMs;
}

export function setCached<T>(key: string, value: T, ttlMs: number = DEFAULT_TTL_MS): void {
  const now = Date.now();
  store.set(key, { value, updatedAt: now, expiresAt: now + ttlMs });
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const k of Array.from(store.keys())) {
    if (k.startsWith(prefix)) store.delete(k);
  }
}
