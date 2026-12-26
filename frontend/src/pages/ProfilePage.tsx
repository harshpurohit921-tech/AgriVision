import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Download,
  Home,
  Info,
  Lock,
  LogOut,
  MessageSquare,
  Pencil,
  Settings,
  ShieldCheck,
  Sprout,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { TRANSLATIONS, type Locale } from '../lib/i18n';
import { PROFILE_TEXT, pickLocale } from '../lib/uiText';
import { getInitials } from '../lib/supabase';
import {
  CROP_TYPES,
  getTotalFarmArea,
  loadWorkspaceData,
  type AgriVisionWorkspaceData,
} from '../lib/farmData';
import {
  DEFAULT_PREFERENCES,
  formatArea,
  loadProfilePreferences,
  loadUserPreferences,
  saveProfilePreferences,
  type AreaUnit,
  type UserPreferences,
} from '../lib/preferences';
import { AppNavigation, type NavItemId } from '../components/BottomNav';
import { LanguageSelector } from '../components/LanguageSelector';
import { Modal } from '../components/Modal';
import agriLogo from '../assets/agrivision-logo.png';


export function ProfilePage() {
  const { user, session, loading, displayName, locale, setLocale, signOut } =
    useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const t = TRANSLATIONS[locale];
  const P = pickLocale(PROFILE_TEXT as any, locale) as NonNullable<typeof PROFILE_TEXT.en>;

  const previewMode = searchParams.get('preview') === '1';

  const [workspace, setWorkspace] = useState<AgriVisionWorkspaceData>({
    farms: [],
    observations: [],
    scans: [],
    source: previewMode ? 'sample' : 'local',
  });
  const [prefs, setPrefs] = useState<UserPreferences>(() =>
    loadUserPreferences(user?.id ?? null, previewMode)
  );
  const [notifExpanded, setNotifExpanded] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [defaultFarmOpen, setDefaultFarmOpen] = useState(false);
  const [primaryCropsOpen, setPrimaryCropsOpen] = useState(false);
  const [unitsOpen, setUnitsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  useEffect(() => {
    if (!previewMode && !loading && !session) {
      navigate('/login', { replace: true });
    }
  }, [previewMode, loading, session, navigate]);

  useEffect(() => {
    let active = true;
    loadProfilePreferences(user?.id ?? null, previewMode)
      .then(({ prefs: loadedPrefs, preferredLanguage }) => {
        if (!active) return;
        setPrefs(loadedPrefs);
        if (preferredLanguage && preferredLanguage !== locale) {
          setLocale(preferredLanguage);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, previewMode]);

  useEffect(() => {
    if (!previewMode && !user) return;
    let active = true;
    loadWorkspaceData(user?.id ?? null, previewMode)
      .then((loaded) => {
        if (active) setWorkspace(loaded);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, previewMode]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(id);
  }, [toast]);

  const updatePrefs = (next: UserPreferences, notice?: string, lang?: Locale) => {
    setPrefs(next);
    void saveProfilePreferences(user?.id ?? null, previewMode, next, lang);
    if (notice) setToast(notice);
  };

  const farmSummary = useMemo(() => {
    const farmsCount = workspace.farms.length;
    const fieldsCount = workspace.farms.reduce(
      (sum, f) => sum + f.fields.length,
      0
    );
    const totalAcres = workspace.farms.reduce(
      (sum, f) => sum + (getTotalFarmArea(f) ?? 0),
      0
    );
    const attentionCount = workspace.farms.reduce(
      (sum, f) => sum + f.fields.filter((fl) => fl.status === 'attention').length,
      0
    );
    return {
      farmsCount,
      fieldsCount,
      totalAcres: totalAcres > 0 ? totalAcres : null,
      attentionCount,
    };
  }, [workspace.farms]);

  const effectiveName = previewMode
    ? 'Sample Farmer'
    : prefs.displayNameOverride.trim() || displayName;
  const effectivePhone = previewMode
    ? 'Preview mode — no phone linked'
    : prefs.phoneOverride.trim() || user?.phone || user?.email || '';
  const avatarUrl =
    !previewMode && typeof user?.user_metadata?.avatar_url === 'string'
      ? user.user_metadata.avatar_url
      : null;

  const defaultFarm = workspace.farms.find((f) => f.id === prefs.defaultFarmId);
  const shortAccountId =
    !previewMode && user?.id ? `#AV-${user.id.slice(0, 6).toUpperCase()}` : null;

  const handleExportLocalData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      mode: previewMode ? 'sample_preview' : 'local_user_workspace',
      preferences: prefs,
      farms: workspace.farms,
      observations: workspace.observations,
      scans: workspace.scans.map(({ previewDataUrl: _omit, ...rest }) => rest),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agrivision-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setToast('Exported your local AgriVision JSON summary.');
  };

  const handleClearLocalData = () => {
    if (!previewMode && user) {
      window.localStorage.removeItem(`agrivision_workspace_${user.id}`);
      window.localStorage.removeItem(`agrivision_prefs_${user.id}`);
      setPrefs(DEFAULT_PREFERENCES);
      setWorkspace({ farms: [], observations: [], scans: [], source: 'local' });
      setToast('Cleared local browser data for this account.');
    }
    setClearConfirmOpen(false);
    setPrivacyOpen(false);
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const handleNavSelect = (id: NavItemId) => {
    if (id === 'home') navigate(previewMode ? '/preview' : '/home');
    else if (id === 'scan') navigate(previewMode ? '/scan?preview=1' : '/scan');
    else if (id === 'farm') navigate(previewMode ? '/my-farm?preview=1' : '/my-farm');
    else if (id === 'insights') navigate(previewMode ? '/insights?preview=1' : '/insights');
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!previewMode && (loading || !session)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F2F7F4]">
        <img src={agriLogo} alt="AgriVision" className="h-10 w-auto opacity-90" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F7F4] lg:pl-64">
      <AppNavigation active="profile" onSelect={handleNavSelect} t={t} />

      {/* Header mirroring reference */}
      <header className="sticky top-0 z-30 border-b border-[#E6EFEA] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center lg:hidden">
            <img
              src={agriLogo}
              alt="AgriVision"
              className="h-7 w-auto max-w-[112px] object-contain sm:h-8 sm:max-w-[140px]"
            />
          </div>
          <h1 className="truncate text-sm font-bold text-[#142B3B] sm:text-lg">
            Profile & Settings
          </h1>
          <button
            type="button"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#384D59] transition hover:bg-[#F2F7F4] hover:text-[#176B45]"
            aria-label="Settings"
          >
            <Settings className="h-5 w-5" />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 px-3.5 pb-28 pt-4 sm:space-y-5 sm:px-6 lg:px-8 lg:pb-12">
        {toast && (
          <div
            className="rounded-xl border border-[#BFE3CC] bg-[#E8F6EE] px-4 py-2.5 text-xs font-semibold text-[#145537]"
            role="status"
          >
            {toast}
          </div>
        )}

        {previewMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7D4A3] bg-[#FFF8E6] px-3.5 py-2 text-xs text-[#6E4713]">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 shrink-0 text-[#B47A1E]" />
              <span>
                Visual preview mode — profile stats use clearly labelled sample data.
              </span>
            </div>
            <Link to="/login" className="font-semibold text-[#176B45] hover:underline">
              Sign In
            </Link>
          </div>
        )}

        {/* Farmer Profile Hero Card mirroring reference */}
        <section
          className="relative overflow-hidden rounded-[26px] border border-[#BDE0C9] p-5 shadow-[0_6px_22px_rgba(20,66,42,0.08)] sm:p-6"
          style={{
            background:
              'linear-gradient(135deg, #E3F6E9 0%, #CBEBD5 55%, #B8E4C7 100%)',
          }}
        >
          {/* Decorative soft leaf curves */}
          <div
            className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-white/25"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -bottom-16 -left-10 h-40 w-40 rounded-full bg-white/20"
            aria-hidden="true"
          />

          <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <div className="relative shrink-0">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={effectiveName}
                    className="h-20 w-20 rounded-full object-cover ring-4 ring-white shadow-sm sm:h-24 sm:w-24"
                  />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-[#2D8A5E] to-[#176B45] text-2xl font-extrabold text-white ring-4 ring-white shadow-sm sm:h-24 sm:w-24">
                    {getInitials(effectiveName)}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setEditProfileOpen(true)}
                  className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#176B45] text-white shadow-sm hover:bg-[#125637]"
                  aria-label="Edit profile"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-xl font-extrabold text-[#142B3B] sm:text-2xl">
                    {effectiveName}
                  </h2>
                  {previewMode && (
                    <span className="rounded-full bg-white/85 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#7A4B11] ring-1 ring-[#EAD08B]">
                      Sample
                    </span>
                  )}
                </div>

                <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#176B45] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {previewMode
                    ? 'Visual Preview Mode'
                    : `Authenticated Account${prefs.region ? ` • ${prefs.region}` : ''}`}
                </span>

                <p className="mt-1.5 truncate text-xs font-medium text-[#2E4B3B]">
                  {[effectivePhone, shortAccountId].filter(Boolean).join(' • ') ||
                    'No contact details saved'}
                </p>
              </div>
            </div>
          </div>

          {/* 3 crisp white stat tiles */}
          <div className="relative z-10 mt-5 grid grid-cols-3 gap-2.5 sm:gap-3.5">
            <StatTile value={String(farmSummary.farmsCount)} label={P.farms} />
            <StatTile value={String(farmSummary.fieldsCount)} label={P.fields} />
            <StatTile
              value={formatArea(farmSummary.totalAcres, prefs.areaUnit)}
              label={P.totalArea}
            />
          </div>

          <div className="relative z-10 mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => setEditProfileOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#8BBFA0] bg-white/85 px-5 py-1.5 text-xs font-semibold text-[#142B3B] shadow-2xs transition hover:bg-white"
            >
              <Pencil className="h-3.5 w-3.5 text-[#176B45]" />
              {P.editProfile}
            </button>
          </div>
        </section>

        {/* Farm Preferences Card mirroring reference */}
        <section className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.04)] sm:p-5">
          <h2 className="mb-2 text-base font-bold text-[#142B3B]">
            {P.farmPrefs}
          </h2>
          <div className="divide-y divide-[#EFF4F1]">
            <SettingRow
              icon={<Home className="h-4 w-4 text-[#176B45]" />}
              label={P.defaultFarm}
              value={
                defaultFarm
                  ? `${defaultFarm.name}${
                      getTotalFarmArea(defaultFarm) !== null
                        ? ` (${formatArea(getTotalFarmArea(defaultFarm), prefs.areaUnit)})`
                        : ''
                    }`
                  : P.notSet
              }
              onClick={() => setDefaultFarmOpen(true)}
            />
            <SettingRow
              icon={<Sprout className="h-4 w-4 text-[#176B45]" />}
              label={P.primaryCrops}
              value={
                prefs.primaryCrops.length > 0
                  ? prefs.primaryCrops.join(', ')
                  : P.notSelected
              }
              onClick={() => setPrimaryCropsOpen(true)}
            />
            <SettingRow
              icon={<ArrowLeftRight className="h-4 w-4 text-[#176B45]" />}
              label={P.areaUnits}
              value={prefs.areaUnit === 'acres' ? P.acres : P.hectares}
              onClick={() => setUnitsOpen(true)}
            />
          </div>
        </section>

        {/* App & Language Card mirroring reference */}
        <section className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.04)] sm:p-5">
          <h2 className="mb-3 text-base font-bold text-[#142B3B]">
            {P.appLanguage}
          </h2>

          {/* Unified 13-Language Searchable Floating Selector */}
          <LanguageSelector
            value={locale}
            onChange={(code) => {
              setLocale(code);
              void saveProfilePreferences(user?.id ?? null, previewMode, prefs, code);
            }}
            variant="full"
            align="left"
          />

          {/* Notifications toggle row */}
          <div className="mt-4 border-t border-[#EFF4F1] pt-3">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setNotifExpanded((e) => !e)}
                className="flex min-w-0 items-center gap-2.5 text-left"
              >
                <Bell className="h-4 w-4 shrink-0 text-[#176B45]" />
                <div>
                  <p className="text-sm font-semibold text-[#142B3B]">
                    {P.notifications}
                  </p>
                  <p className="text-[11px] text-[#5B707A]">
                    {prefs.notifications.enabled
                      ? `${P.enabled}${
                          farmSummary.attentionCount > 0
                            ? ` • ${farmSummary.attentionCount}`
                            : ''
                        }`
                      : P.paused}
                  </p>
                </div>
              </button>

              <ToggleSwitch
                checked={prefs.notifications.enabled}
                onChange={(checked) =>
                  updatePrefs({
                    ...prefs,
                    notifications: { ...prefs.notifications, enabled: checked },
                  })
                }
                label="Toggle notifications"
              />
            </div>

            {notifExpanded && prefs.notifications.enabled && (
              <div className="mt-3 space-y-2 rounded-xl bg-[#F6FAF7] p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#2E4350]">{P.cropAlerts}</span>
                  <ToggleSwitch
                    checked={prefs.notifications.cropAlerts}
                    onChange={(v) =>
                      updatePrefs({
                        ...prefs,
                        notifications: { ...prefs.notifications, cropAlerts: v },
                      })
                    }
                    label="Toggle crop alerts"
                    compact
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#2E4350]">{P.scanUpdates}</span>
                  <ToggleSwitch
                    checked={prefs.notifications.scanUpdates}
                    onChange={(v) =>
                      updatePrefs({
                        ...prefs,
                        notifications: { ...prefs.notifications, scanUpdates: v },
                      })
                    }
                    label="Toggle scan updates"
                    compact
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#2E4350]">{P.weeklySummary}</span>
                  <ToggleSwitch
                    checked={prefs.notifications.weeklySummary}
                    onChange={(v) =>
                      updatePrefs({
                        ...prefs,
                        notifications: { ...prefs.notifications, weeklySummary: v },
                      })
                    }
                    label="Toggle weekly summary"
                    compact
                  />
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Support & Security Card mirroring reference */}
        <section className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.04)] sm:p-5">
          <h2 className="mb-2 text-base font-bold text-[#142B3B]">
            {P.supportSecurity}
          </h2>
          <div className="divide-y divide-[#EFF4F1]">
            <SettingRow
              icon={<BookOpen className="h-4 w-4 text-[#176B45]" />}
              label={P.helpCenter}
              value="How to scan & manage farms"
              onClick={() => setHelpOpen(true)}
            />
            <SettingRow
              icon={<MessageSquare className="h-4 w-4 text-[#176B45]" />}
              label={P.contactSupport}
              value="Support setup info"
              onClick={() => setSupportOpen(true)}
            />
            <SettingRow
              icon={<Lock className="h-4 w-4 text-[#176B45]" />}
              label={P.privacyData}
              value="Password, export & local data"
              onClick={() => setPrivacyOpen(true)}
            />
          </div>
        </section>

        {/* About AgriVision subtle footer mirroring reference */}
        <div className="flex flex-col items-center gap-3 pt-1">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/80 px-4 py-1.5 text-xs font-medium text-[#526471] ring-1 ring-[#DCE7E0]">
            <img src={agriLogo} alt="AgriVision" className="h-4 w-auto object-contain" />
            <span>• Crop Health Monitoring</span>
          </div>

          {previewMode ? (
            <Link
              to="/login"
              className="inline-flex items-center gap-2 rounded-xl border border-[#176B45] bg-white px-7 py-2.5 text-sm font-semibold text-[#176B45] shadow-2xs transition hover:bg-[#EDF7F1]"
            >
              <LogOut className="h-4 w-4" />
              Go to Sign In
            </Link>
          ) : (
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-2 rounded-xl border border-red-300 bg-white px-7 py-2.5 text-sm font-semibold text-red-700 shadow-2xs transition hover:bg-red-50"
            >
              <LogOut className="h-4 w-4" />
              {t.signOut}
            </button>
          )}
        </div>
      </main>

      {/* Edit Profile Modal */}
      {editProfileOpen && (
        <EditProfileModal
          initialName={effectiveName}
          initialPhone={previewMode ? '' : prefs.phoneOverride || user?.phone || ''}
          initialRegion={prefs.region}
          previewMode={previewMode}
          onClose={() => setEditProfileOpen(false)}
          onSave={(name, phone, region) => {
            updatePrefs(
              {
                ...prefs,
                displayNameOverride: name,
                phoneOverride: phone,
                region,
              },
              previewMode
                ? 'Preview only — profile changes are not saved to an account.'
                : 'Profile preferences saved locally for your account.'
            );
            setEditProfileOpen(false);
          }}
        />
      )}

      {/* Default Farm Modal */}
      {defaultFarmOpen && (
        <Modal
          title="Default Farm"
          onClose={() => setDefaultFarmOpen(false)}
          hideFooterButton
        >
          {workspace.farms.length === 0 ? (
            <p className="text-sm text-[#526471]">
              Add a farm in My Farm first to choose a default farm.
            </p>
          ) : (
            <div className="space-y-2">
              {workspace.farms.map((farm) => {
                const selected = prefs.defaultFarmId === farm.id;
                return (
                  <button
                    key={farm.id}
                    type="button"
                    onClick={() => {
                      updatePrefs(
                        { ...prefs, defaultFarmId: farm.id },
                        `Default farm set to ${farm.name}.`
                      );
                      setDefaultFarmOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition ${
                      selected
                        ? 'border-[#176B45] bg-[#EBF6F0] font-semibold text-[#176B45]'
                        : 'border-[#DCE7E0] text-[#172B3A] hover:bg-[#F7FBF8]'
                    }`}
                  >
                    <span>{farm.name}</span>
                    {selected && <CheckCircle2 className="h-4 w-4" />}
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            onClick={() => setDefaultFarmOpen(false)}
            className="mt-4 w-full rounded-xl border border-[#DCE7E0] px-4 py-2 text-sm font-semibold text-[#172B3A]"
          >
            Close
          </button>
        </Modal>
      )}

      {/* Primary Crops Multi-Select Modal */}
      {primaryCropsOpen && (
        <Modal
          title="Primary Crops"
          onClose={() => setPrimaryCropsOpen(false)}
          hideFooterButton
        >
          <p className="mb-3 text-xs text-[#526471]">
            Select the crops you grow most often.
          </p>
          <div className="flex flex-wrap gap-2">
            {CROP_TYPES.map((crop) => {
              const selected = prefs.primaryCrops.includes(crop);
              return (
                <button
                  key={crop}
                  type="button"
                  onClick={() => {
                    const nextCrops = selected
                      ? prefs.primaryCrops.filter((c) => c !== crop)
                      : [...prefs.primaryCrops, crop];
                    updatePrefs({ ...prefs, primaryCrops: nextCrops });
                  }}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    selected
                      ? 'border-[#176B45] bg-[#176B45] text-white'
                      : 'border-[#D4E2DA] bg-white text-[#2E4350] hover:border-[#176B45]'
                  }`}
                >
                  {crop}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setPrimaryCropsOpen(false)}
            className="mt-5 w-full rounded-xl bg-[#176B45] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#125637]"
          >
            Done
          </button>
        </Modal>
      )}

      {/* Area Units Modal */}
      {unitsOpen && (
        <Modal
          title="Area Units"
          onClose={() => setUnitsOpen(false)}
          hideFooterButton
        >
          <div className="space-y-2">
            {([
              { id: 'acres', label: 'Acres (Ac)' },
              { id: 'hectares', label: 'Hectares (Ha)' },
            ] as Array<{ id: AreaUnit; label: string }>).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  updatePrefs(
                    { ...prefs, areaUnit: opt.id },
                    `Area unit set to ${opt.label}.`
                  );
                  setUnitsOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm ${
                  prefs.areaUnit === opt.id
                    ? 'border-[#176B45] bg-[#EBF6F0] font-semibold text-[#176B45]'
                    : 'border-[#DCE7E0] text-[#172B3A]'
                }`}
              >
                <span>{opt.label}</span>
                {prefs.areaUnit === opt.id && <CheckCircle2 className="h-4 w-4" />}
              </button>
            ))}
          </div>
        </Modal>
      )}

      {/* Help Center Modal */}
      {helpOpen && (
        <Modal
          title="Help Center & Guides"
          onClose={() => setHelpOpen(false)}
          closeLabel={t.close}
        >
          <ul className="space-y-2.5 text-sm text-[#384D59]">
            <li>
              <strong className="text-[#142B3B]">Scan Your Crop:</strong> Use clear natural daylight and keep the affected leaf in focus. Supports Single Image, Multiple Images, Live Scan, and Video Analysis.
            </li>
            <li>
              <strong className="text-[#142B3B]">My Farm:</strong> Create farms, manage individual fields, record planting dates and growth stages, and link crop scans.
            </li>
            <li>
              <strong className="text-[#142B3B]">Insights:</strong> View real farm summaries, crop health trends, Sentinel-2 satellite NDVI overlays, Open-Meteo weather, soil records, Explainable AI assessments, and downloadable PDF reports.
            </li>
          </ul>
        </Modal>
      )}

      {/* Contact Support Modal (honest — no fake contact info) */}
      {supportOpen && (
        <Modal
          title="Contact Support"
          onClose={() => setSupportOpen(false)}
          closeLabel={t.close}
        >
          <p className="text-sm leading-relaxed text-[#425763]">
            Email:{' '}
            <a
              href="mailto:harshpurohit921@gmail.com"
              className="font-semibold text-[#176B45] underline-offset-2 hover:underline"
            >
              harshpurohit921@gmail.com
            </a>
          </p>
        </Modal>
      )}

      {/* Data & Privacy Modal */}
      {privacyOpen && (
        <Modal
          title="Data & Privacy"
          onClose={() => setPrivacyOpen(false)}
          maxWidthClass="max-w-md"
          hideFooterButton
        >
          <div className="space-y-3 text-xs leading-relaxed text-[#425763]">
            <p className="rounded-xl bg-[#F4F8F5] p-3">
              Farmer data is isolated by authenticated user ID in Supabase PostgreSQL with Row Level Security (RLS). Crop images, field boundaries, and reports are stored privately per account.
            </p>

            <button
              type="button"
              onClick={handleExportLocalData}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#176B45] bg-white px-4 py-2.5 text-xs font-semibold text-[#176B45] hover:bg-[#EDF7F1]"
            >
              <Download className="h-4 w-4" />
              Export My Local Data (JSON)
            </button>

            {!previewMode && (
              <>
                <Link
                  to="/forgot-password"
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#DCE7E0] bg-white px-4 py-2.5 text-xs font-semibold text-[#172B3A] hover:bg-[#F7FBF8]"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Reset Account Password
                </Link>
                <button
                  type="button"
                  onClick={() => setClearConfirmOpen(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear Local Browser Data
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setPrivacyOpen(false)}
              className="w-full rounded-xl border border-[#DCE7E0] px-4 py-2 text-xs font-semibold text-[#172B3A]"
            >
              Close
            </button>
          </div>
        </Modal>
      )}

      {/* Clear Local Data Confirm Modal */}
      {clearConfirmOpen && (
        <Modal
          title="Clear Local Data?"
          onClose={() => setClearConfirmOpen(false)}
          hideFooterButton
        >
          <p className="text-sm text-[#425763]">
            This removes locally cached farms, fields, observations, scans, and preferences for your account in this browser. It does not delete your Supabase account.
          </p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setClearConfirmOpen(false)}
              className="flex-1 rounded-xl border border-[#DCE7E0] px-4 py-2 text-sm font-semibold text-[#172B3A]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleClearLocalData}
              className="flex-1 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
            >
              Clear Data
            </button>
          </div>
        </Modal>
      )}

    </div>
  );
}

function StatTile({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-2xl border border-white/80 bg-white/85 px-2 py-3 text-center shadow-2xs backdrop-blur-xs">
      <p className="text-lg font-extrabold leading-none text-[#142B3B] sm:text-xl">
        {value}
      </p>
      <p className="mt-1 text-[11px] font-medium text-[#4C626D]">{label}</p>
    </div>
  );
}

function SettingRow({
  icon,
  label,
  value,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between gap-3 py-3 text-left transition hover:bg-[#F7FBF8] sm:rounded-xl sm:px-2"
    >
      <span className="flex shrink-0 items-center gap-2.5 text-sm font-semibold text-[#142B3B]">
        {icon}
        {label}
      </span>
      <span className="flex min-w-0 items-center gap-1 text-right text-xs font-medium text-[#526471]">
        <span className="truncate">{value}</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-[#8A9BA5]" />
      </span>
    </button>
  );
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  compact,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex shrink-0 items-center rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45] focus-visible:ring-offset-1 ${
        compact ? 'h-5 w-9' : 'h-6 w-11'
      } ${checked ? 'bg-[#176B45]' : 'bg-[#C8D6CF]'}`}
    >
      <span
        className={`inline-block rounded-full bg-white shadow-xs transition-transform ${
          compact ? 'h-3.5 w-3.5' : 'h-4.5 w-4.5'
        } ${
          checked
            ? compact
              ? 'translate-x-[18px]'
              : 'translate-x-[22px]'
            : 'translate-x-1'
        }`}
      />
    </button>
  );
}

function EditProfileModal({
  initialName,
  initialPhone,
  initialRegion,
  previewMode,
  onClose,
  onSave,
}: {
  initialName: string;
  initialPhone: string;
  initialRegion: string;
  previewMode: boolean;
  onClose: () => void;
  onSave: (name: string, phone: string, region: string) => void;
}) {
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);
  const [region, setRegion] = useState(initialRegion);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(name.trim(), phone.trim(), region.trim());
  };

  return (
    <Modal
      title="Edit Profile"
      badge={previewMode ? 'Preview' : undefined}
      onClose={onClose}
      maxWidthClass="max-w-md"
      hideFooterButton
    >
      <form onSubmit={submit} className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-[#2E4350]">
            Display Name
          </span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-[#2E4350]">
            Phone Number (Optional)
          </span>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 ..."
            className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-[#2E4350]">
            Region / State (Optional)
          </span>
          <input
            type="text"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            placeholder="Your region"
            className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
          />
        </label>
        <p className="text-[11px] text-[#60747E]">
          Saved locally for your account in this browser. Server-side profile sync will connect in the database step.
        </p>
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-[#DCE7E0] px-4 py-2 text-sm font-semibold text-[#172B3A]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex-1 rounded-xl bg-[#176B45] px-4 py-2 text-sm font-semibold text-white hover:bg-[#125637]"
          >
            Save Changes
          </button>
        </div>
      </form>
    </Modal>
  );
}
