import React, { createContext, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  getFarmerDisplayName,
  isSupabaseConfigured,
  parseIdentifier,
  supabase,
} from './supabase';
import { SUPPORTED_LOCALES, type Locale } from './i18n';

interface AuthResult {
  error: string | null;
  message?: string;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
  isConfigured: boolean;
  displayName: string;
  locale: Locale;
  setLocale: (next: Locale) => void;
  signIn: (identifier: string, password: string) => Promise<AuthResult>;
  signUp: (fullName: string, identifier: string, password: string) => Promise<AuthResult>;
  resetPassword: (identifier: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const LOCALE_STORAGE_KEY = 'agrivision_locale';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [locale, setLocaleState] = useState<Locale>(() => {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY) as Locale | null;
    return saved && (SUPPORTED_LOCALES as readonly string[]).includes(saved) ? saved : 'en';
  });

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
  };

  useEffect(() => {
    document.documentElement.lang = locale;
    // Keep document shell strictly LTR so page chrome, centered card, icons, and
    // top-right language dropdown never flip or shift; components apply dir="rtl"
    // locally on Urdu text blocks only.
    document.documentElement.dir = 'ltr';
  }, [locale]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted) {
          setSession(data.session ?? null);
          setLoading(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setSession(null);
          setLoading(false);
        }
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) {
        setSession(nextSession ?? null);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const signIn = async (identifier: string, password: string): Promise<AuthResult> => {
    if (!supabase) {
      return {
        error:
          'Supabase authentication is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable sign-in.',
      };
    }

    const parsed = parseIdentifier(identifier);
    if (parsed.kind === 'invalid') {
      return { error: 'Enter a valid email address or phone number.' };
    }

    const credentials =
      parsed.kind === 'email'
        ? { email: parsed.value, password }
        : { phone: parsed.value, password };

    const { error } = await supabase.auth.signInWithPassword(credentials);
    if (error) {
      return { error: error.message };
    }
    return { error: null };
  };

  const signUp = async (
    fullName: string,
    identifier: string,
    password: string
  ): Promise<AuthResult> => {
    if (!supabase) {
      return {
        error:
          'Supabase authentication is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to create an account.',
      };
    }

    const parsed = parseIdentifier(identifier);
    if (parsed.kind === 'invalid') {
      return { error: 'Enter a valid email address or phone number.' };
    }

    const trimmedName = fullName.trim();
    const payload =
      parsed.kind === 'email'
        ? {
            email: parsed.value,
            password,
            options: { data: { full_name: trimmedName } },
          }
        : {
            phone: parsed.value,
            password,
            options: { data: { full_name: trimmedName } },
          };

    const { data, error } = await supabase.auth.signUp(payload);
    if (error) {
      return { error: error.message };
    }

    if (!data.session) {
      return {
        error: null,
        message:
          parsed.kind === 'email'
            ? 'Account created. Please verify your email before signing in.'
            : 'Account created. Please complete verification before signing in.',
      };
    }

    return { error: null };
  };

  const resetPassword = async (identifier: string): Promise<AuthResult> => {
    if (!supabase) {
      return {
        error:
          'Supabase authentication is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to reset passwords.',
      };
    }

    const parsed = parseIdentifier(identifier);
    if (parsed.kind !== 'email') {
      return { error: 'Password reset links require a valid email address.' };
    }

    const { error } = await supabase.auth.resetPasswordForEmail(parsed.value, {
      redirectTo: `${window.location.origin}/login`,
    });

    if (error) {
      return { error: error.message };
    }

    return {
      error: null,
      message: 'If an account exists for that email, a password reset link has been sent.',
    };
  };

  const signOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
  };

  const user = session?.user ?? null;

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        loading,
        isConfigured: isSupabaseConfigured,
        displayName: getFarmerDisplayName(user),
        locale,
        setLocale,
        signIn,
        signUp,
        resetPassword,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
