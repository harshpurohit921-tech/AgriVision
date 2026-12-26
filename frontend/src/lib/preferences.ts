import { supabase } from './supabase';
import type { Locale } from './i18n';

export type AreaUnit = 'acres' | 'hectares';

export interface NotificationPrefs {
  enabled: boolean;
  cropAlerts: boolean;
  scanUpdates: boolean;
  weeklySummary: boolean;
}

export interface UserPreferences {
  displayNameOverride: string;
  phoneOverride: string;
  region: string;
  defaultFarmId: string;
  primaryCrops: string[];
  areaUnit: AreaUnit;
  notifications: NotificationPrefs;
  localOnlyMode: boolean;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  displayNameOverride: '',
  phoneOverride: '',
  region: '',
  defaultFarmId: '',
  primaryCrops: [],
  areaUnit: 'acres',
  notifications: {
    enabled: true,
    cropAlerts: true,
    scanUpdates: true,
    weeklySummary: false,
  },
  localOnlyMode: true,
};

function getKey(userId: string | null, previewMode: boolean): string {
  if (previewMode || !userId) return 'agrivision_prefs_preview';
  return `agrivision_prefs_${userId}`;
}

export function loadUserPreferences(
  userId: string | null,
  previewMode: boolean
): UserPreferences {
  if (previewMode || !userId) {
    return DEFAULT_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(getKey(userId, false));
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      primaryCrops: Array.isArray(parsed.primaryCrops) ? parsed.primaryCrops : [],
      notifications: {
        ...DEFAULT_PREFERENCES.notifications,
        ...(parsed.notifications ?? {}),
      },
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function saveUserPreferences(
  userId: string | null,
  previewMode: boolean,
  prefs: UserPreferences
): void {
  if (previewMode || !userId) return;
  try {
    window.localStorage.setItem(getKey(userId, false), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

/**
 * Loads the authenticated farmer's profile row from `public.profiles`.
 * Returns `source: 'supabase'` when live, or falls back to localStorage.
 */
export async function loadProfilePreferences(
  userId: string | null,
  previewMode: boolean
): Promise<{
  prefs: UserPreferences;
  preferredLanguage: Locale | null;
  source: 'supabase' | 'local';
}> {
  const local = loadUserPreferences(userId, previewMode);
  if (previewMode || !userId || !supabase) {
    return { prefs: local, preferredLanguage: null, source: 'local' };
  }

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error || !data) {
      return { prefs: local, preferredLanguage: null, source: 'local' };
    }

    const row = data as Record<string, unknown>;
    const lang = row.preferred_language;
    const preferredLanguage: Locale | null =
      lang === 'en' || lang === 'hi' || lang === 'mr' ? lang : null;

    const merged: UserPreferences = {
      displayNameOverride: String(row.full_name ?? local.displayNameOverride),
      phoneOverride: String(row.phone ?? local.phoneOverride),
      region: String(row.region ?? local.region),
      defaultFarmId: String(row.default_farm_id ?? local.defaultFarmId),
      primaryCrops: Array.isArray(row.primary_crops)
        ? row.primary_crops.map(String)
        : local.primaryCrops,
      areaUnit: row.area_unit === 'hectares' ? 'hectares' : 'acres',
      notifications: {
        enabled:
          typeof row.notifications_enabled === 'boolean'
            ? row.notifications_enabled
            : local.notifications.enabled,
        cropAlerts:
          typeof row.notify_crop_alerts === 'boolean'
            ? row.notify_crop_alerts
            : local.notifications.cropAlerts,
        scanUpdates:
          typeof row.notify_scan_updates === 'boolean'
            ? row.notify_scan_updates
            : local.notifications.scanUpdates,
        weeklySummary:
          typeof row.notify_weekly_summary === 'boolean'
            ? row.notify_weekly_summary
            : local.notifications.weeklySummary,
      },
      localOnlyMode: false,
    };

    saveUserPreferences(userId, false, merged);
    return { prefs: merged, preferredLanguage, source: 'supabase' };
  } catch {
    return { prefs: local, preferredLanguage: null, source: 'local' };
  }
}

/**
 * Upserts the authenticated farmer's profile row into `public.profiles`.
 * Always mirrors to localStorage as cache.
 */
export async function saveProfilePreferences(
  userId: string | null,
  previewMode: boolean,
  prefs: UserPreferences,
  preferredLanguage?: Locale
): Promise<'supabase' | 'local'> {
  saveUserPreferences(userId, previewMode, prefs);
  if (previewMode || !userId || !supabase) return 'local';

  try {
    const payload: Record<string, unknown> = {
      id: userId,
      full_name: prefs.displayNameOverride.trim(),
      phone: prefs.phoneOverride.trim() || null,
      region: prefs.region.trim() || null,
      default_farm_id: prefs.defaultFarmId || null,
      primary_crops: prefs.primaryCrops,
      area_unit: prefs.areaUnit,
      notifications_enabled: prefs.notifications.enabled,
      notify_crop_alerts: prefs.notifications.cropAlerts,
      notify_scan_updates: prefs.notifications.scanUpdates,
      notify_weekly_summary: prefs.notifications.weeklySummary,
    };
    if (preferredLanguage) {
      payload.preferred_language = preferredLanguage;
    }

    const { error } = await supabase
      .from('profiles')
      .upsert(payload, { onConflict: 'id' });

    return error ? 'local' : 'supabase';
  } catch {
    return 'local';
  }
}

export function formatArea(acres: number | null, unit: AreaUnit): string {
  if (acres === null || !Number.isFinite(acres)) return '—';
  if (unit === 'hectares') {
    return `${(acres * 0.404686).toFixed(1)} Ha`;
  }
  return `${acres.toFixed(1)} Ac`;
}
