import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

const rawUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const rawAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const isSupabaseConfigured: boolean =
  Boolean(rawUrl && rawAnonKey) &&
  isValidHttpUrl(rawUrl) &&
  !rawUrl.includes('your-project') &&
  !rawAnonKey.includes('your-anon-key');

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function getFarmerDisplayName(user: User | null): string {
  if (!user) return 'Farmer';
  const meta = user.user_metadata ?? {};
  const candidate =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    (typeof meta.display_name === 'string' && meta.display_name.trim()) ||
    '';

  if (candidate) {
    // Use first name for friendly greeting while preserving full name in profile
    return candidate;
  }

  if (user.email) {
    const prefix = user.email.split('@')[0]?.replace(/[._-]+/g, ' ').trim();
    if (prefix) {
      return prefix.charAt(0).toUpperCase() + prefix.slice(1);
    }
  }

  return 'Farmer';
}

export function getFirstName(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0];
  return first || 'Farmer';
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'F';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function parseIdentifier(raw: string):
  | { kind: 'email'; value: string }
  | { kind: 'phone'; value: string }
  | { kind: 'invalid' } {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'invalid' };

  if (trimmed.includes('@')) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    return emailRegex.test(trimmed)
      ? { kind: 'email', value: trimmed.toLowerCase() }
      : { kind: 'invalid' };
  }

  // Strip spaces, dashes, parentheses for phone validation
  const compact = trimmed.replace(/[\s\-()]/g, '');
  const phoneRegex = /^\+?\d{10,15}$/;
  if (phoneRegex.test(compact)) {
    return { kind: 'phone', value: compact };
  }

  return { kind: 'invalid' };
}
