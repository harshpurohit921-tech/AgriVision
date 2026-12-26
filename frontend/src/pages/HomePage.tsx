import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Info,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { TRANSLATIONS } from '../lib/i18n';
import { API_BASE_URL, getAccessToken } from '../lib/api';
import { getCached, isCacheFresh, setCached } from '../lib/cache';
import { prefetchWorkspaceData } from '../lib/farmData';
import { getFirstName, getInitials } from '../lib/supabase';
import {
  formatRelativeDate,
} from '../lib/farmData';
import {
  SAMPLE_ACTIVITIES,
  SAMPLE_ALERT,
  SAMPLE_METRICS,
  type DashboardActivity,
  type DashboardAlert,
  type DashboardMetrics,
} from '../lib/sampleData';
import { GreetingBanner } from '../components/GreetingBanner';
import { AppNavigation, type NavItemId } from '../components/BottomNav';
import { LanguageSelector } from '../components/LanguageSelector';
import { Modal } from '../components/Modal';
import agriLogo from '../assets/agrivision-logo.png';
import cropHeroImg from '../assets/crop-hero.jpg';

interface HomePageProps {
  previewMode?: boolean;
}


export function HomePage({ previewMode = false }: HomePageProps) {
  const { user, session, displayName, locale, setLocale, signOut, loading } =
    useAuth();
  const navigate = useNavigate();
  const t = TRANSLATIONS[locale];

  const [activeNav, setActiveNav] = useState<NavItemId>('home');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [, setLangOpen] = useState(false);
  const [alertModal, setAlertModal] = useState<(DashboardAlert & { link?: string }) | null>(null);
  const [dashSummary, setDashSummary] = useState<{
    farms_count: number;
    fields_count: number;
    overall_crop_health: {
      status: 'not_assessed' | 'assessed_numeric' | 'assessed_qualitative';
      display_value: string;
      hint: string;
      avg_score: number | null;
      assessed_fields: number;
      unassessed_fields: number;
    };
    alert: {
      id: string;
      field_label: string;
      summary: string;
      details: string;
      link: string;
    } | null;
    recent_activity: Array<{
      id: string;
      kind: 'scan' | 'observation';
      title: string;
      subtitle: string;
      created_at: string;
      link: string;
    }>;
  } | null>(() => (!previewMode && user?.id ? getCached(`dash:${user.id}`) : null));
  const [dashLoading, setDashLoading] = useState(
    () => !previewMode && !(user?.id && getCached(`dash:${user.id}`))
  );
  const [dashError, setDashError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Array<{
    id: string;
    kind: string;
    severity: 'warning' | 'info';
    title: string;
    body: string;
    created_at: string;
    link: string;
  }>>(() => (!previewMode && user?.id ? getCached(`notif:${user.id}`) ?? [] : []));
  const [readIds, setReadIds] = useState<Set<string>>(() => {
    try {
      if (!user?.id) return new Set();
      const raw = localStorage.getItem(`agrivision_notif_read_${user.id}`);
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
    } catch {
      return new Set();
    }
  });

  const markRead = (id: string) => {
    setReadIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      if (user?.id) {
        try {
          localStorage.setItem(`agrivision_notif_read_${user.id}`, JSON.stringify(Array.from(next)));
        } catch {}
      }
      return next;
    });
  };

  const markAllRead = () => {
    setReadIds((prev) => {
      const next = new Set(prev);
      notifications.forEach((n) => next.add(n.id));
      if (user?.id) {
        try {
          localStorage.setItem(`agrivision_notif_read_${user.id}`, JSON.stringify(Array.from(next)));
        } catch {}
      }
      return next;
    });
  };

  const headerControlsRef = useRef<HTMLDivElement>(null);

  const loadDashboard = async (force = false) => {
    if (previewMode || !user?.id) return;
    const cacheKey = `dash:${user.id}`;
    const notifKey = `notif:${user.id}`;
    const cachedDash = getCached<typeof dashSummary>(cacheKey);
    const cachedNotif = getCached<typeof notifications>(notifKey);
    if (!force) {
      if (cachedDash) {
        setDashSummary(cachedDash);
        setDashLoading(false);
        setDashError(null);
      }
      if (cachedNotif) setNotifications(cachedNotif);
      if (cachedDash && cachedNotif && isCacheFresh(cacheKey, 60_000) && isCacheFresh(notifKey, 60_000)) {
        return;
      }
    }
    setDashError(null);
    if (!cachedDash && !dashSummary) setDashLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setDashError('Please sign in again to load your farm dashboard.');
        setDashLoading(false);
        return;
      }
      const [dRes, nRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/intelligence/dashboard`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_BASE_URL}/api/v1/intelligence/notifications`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      if (!dRes.ok) {
        setDashError(`Could not load dashboard data (HTTP ${dRes.status}).`);
      } else {
        const json = await dRes.json();
        if (json?.data) {
          setDashSummary(json.data);
          setCached(cacheKey, json.data, 300_000);
        }
      }
      if (nRes.ok) {
        const nJson = await nRes.json();
        if (Array.isArray(nJson?.data)) {
          setNotifications(nJson.data);
          setCached(notifKey, nJson.data, 300_000);
        }
      }
    } catch {
      setDashError('Unable to reach the AgriVision backend server. Check that it is running and retry.');
    } finally {
      setDashLoading(false);
    }
  };

  // Fetch single authoritative Home Dashboard summary + real Notifications from PostgreSQL,
  // and warm up workspace cache in the background so switching to My Farm/Scan/Insights is instant.
  useEffect(() => {
    if (previewMode || !user?.id) return;
    void loadDashboard(false);
    const prefetchTimer = window.setTimeout(() => {
      prefetchWorkspaceData(user.id);
    }, 150);
    const onFocus = () => {
      void loadDashboard(false);
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') void loadDashboard(false);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearTimeout(prefetchTimer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [previewMode, user?.id]);

  // Redirect unauthenticated users unless explicitly viewing /preview
  useEffect(() => {
    if (!previewMode && !loading && !session) {
      navigate('/login', { replace: true });
    }
  }, [previewMode, loading, session, navigate]);

  // Close popovers when clicking outside
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (
        headerControlsRef.current &&
        !headerControlsRef.current.contains(e.target as Node)
      ) {
        setNotifOpen(false);
        setProfileOpen(false);
        setLangOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  if (!previewMode && (loading || !session)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F2F7F4]">
        <div className="flex flex-col items-center gap-3 text-sm font-medium text-[#176B45]">
          <img src={agriLogo} alt="AgriVision" className="h-10 w-auto opacity-90" />
          <span>Loading workspace…</span>
        </div>
      </div>
    );
  }

  const isSample = previewMode;
  const fullName = isSample ? 'Farmer' : displayName;
  const firstName = getFirstName(fullName);
  const avatarUrl =
    !isSample && typeof user?.user_metadata?.avatar_url === 'string'
      ? user.user_metadata.avatar_url
      : null;

  // Bind strictly to authoritative PostgreSQL summary (zero unlinked/orphan scan mixing)
  const metrics: DashboardMetrics = isSample
    ? SAMPLE_METRICS
    : {
        farmsCount: dashSummary ? dashSummary.farms_count : dashLoading ? null : 0,
        fieldsCount: dashSummary ? dashSummary.fields_count : dashLoading ? null : 0,
        healthPercent: dashSummary?.overall_crop_health.avg_score ?? null,
        isSample: false,
      };

  const healthCardValue = isSample
    ? `${SAMPLE_METRICS.healthPercent}%`
    : dashLoading && !dashSummary
    ? '…'
    : dashSummary?.overall_crop_health.display_value ?? 'Not assessed';
  const healthCardHint = isSample
    ? ''
    : dashSummary?.overall_crop_health.hint ?? 'No crop assessments yet';

  const activeAlert: (DashboardAlert & { link?: string }) | null = isSample
    ? SAMPLE_ALERT
    : dashSummary?.alert
    ? {
        id: dashSummary.alert.id,
        title: t.needsAttention,
        fieldLabel: dashSummary.alert.field_label,
        summary: dashSummary.alert.summary,
        details: dashSummary.alert.details,
        isSample: false,
        link: dashSummary.alert.link,
      }
    : null;

  type LinkedActivity = DashboardActivity & { link?: string };
  const activities: LinkedActivity[] = isSample
    ? SAMPLE_ACTIVITIES
    : (dashSummary?.recent_activity ?? []).map((item) => ({
        id: item.id,
        title: item.title,
        subtitle: item.subtitle,
        timestampLabel: formatRelativeDate(item.created_at),
        thumbnail: '',
        isSample: false,
        link: item.link,
      }));
  const unreadCount = isSample
    ? activeAlert ? 1 : 0
    : notifications.filter((n) => !readIds.has(n.id)).length;
  const notificationsCount = unreadCount;

  const handleNavSelect = (id: NavItemId) => {
    if (id === 'home') {
      setActiveNav('home');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (id === 'scan') {
      navigate(previewMode ? '/scan?preview=1' : '/scan');
      return;
    }
    if (id === 'farm') {
      navigate(previewMode ? '/my-farm?preview=1' : '/my-farm');
      return;
    }
    if (id === 'insights') {
      navigate(previewMode ? '/insights?preview=1' : '/insights');
      return;
    }
    if (id === 'profile') {
      navigate(previewMode ? '/profile?preview=1' : '/profile');
      return;
    }
    navigate(previewMode ? '/insights?preview=1' : '/insights');
  };

  const handleSignOut = async () => {
    setProfileOpen(false);
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#F2F7F4] lg:pl-64">
      <AppNavigation active={activeNav} onSelect={handleNavSelect} t={t} />

      {/* Header bar mirroring reference 2 */}
      <header className="sticky top-0 z-30 border-b border-[#E6EFEA] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-3 sm:h-[70px] sm:px-6 lg:px-8">
          {/* Exact AgriVision logo visible on mobile & tablet (desktop uses sidebar) */}
          <div className="flex min-w-0 items-center lg:hidden">
            <img
              src={agriLogo}
              alt="AgriVision"
              className="h-8 w-auto max-w-[144px] object-contain sm:h-10 sm:max-w-[195px]"
            />
          </div>

          <div className="hidden lg:flex lg:items-center lg:gap-2">
            <span className="text-base font-semibold text-[#142B3B]">
              {t.navHome}
            </span>
            {isSample && (
              <span className="rounded-full bg-[#FFF3D1] px-2.5 py-0.5 text-[11px] font-semibold text-[#7A4B11] ring-1 ring-[#E8C87A]">
                {t.sampleBadge} Preview
              </span>
            )}
          </div>

          {/* Right controls: Notifications, Language selector, Profile */}
          <div
            ref={headerControlsRef}
            className="relative flex shrink-0 items-center gap-1.5 sm:gap-2.5"
          >
            {/* Notification Bell */}
            <button
              type="button"
              onClick={() => {
                setNotifOpen((v) => !v);
                setProfileOpen(false);
                setLangOpen(false);
              }}
              className="relative flex h-9 w-9 items-center justify-center rounded-full text-[#172B3A] transition hover:bg-[#F2F7F4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
              aria-label={t.notificationsTitle}
              aria-expanded={notifOpen}
            >
              <Bell className="h-[22px] w-[22px]" strokeWidth={2} />
              {notificationsCount > 0 && (
                <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#E53935] px-1 text-[10px] font-bold leading-none text-white shadow-xs">
                  {notificationsCount}
                </span>
              )}
            </button>

            {/* Unified 13-Language Searchable Floating Selector */}
            <LanguageSelector value={locale} onChange={setLocale} variant="pill" align="right" />

            {/* Profile Avatar Button */}
            <button
              type="button"
              onClick={() => {
                setProfileOpen((v) => !v);
                setNotifOpen(false);
                setLangOpen(false);
              }}
              className="flex items-center gap-0.5 rounded-full p-0.5 transition hover:bg-[#F2F7F4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
              aria-label={t.accountDetails}
              aria-expanded={profileOpen}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={fullName}
                  className="h-9 w-9 rounded-full object-cover ring-2 ring-[#DCE7E0]"
                />
              ) : (
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#2D8A5E] to-[#176B45] text-xs font-bold text-white ring-2 ring-[#D3E7DC]">
                  {getInitials(fullName)}
                </span>
              )}
              <ChevronDown
                className="hidden h-3.5 w-3.5 text-[#5D727D] sm:block"
                aria-hidden="true"
              />
            </button>

            {/* Notifications Popover (Real event-driven Notification Center) */}
            {notifOpen && (
              <div className="animate-modal-in absolute right-0 top-12 z-50 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-[#DCE7E0] bg-white p-3.5 shadow-xl sm:w-96">
                <div className="mb-2 flex items-center justify-between gap-2 border-b border-[#EEF3F0] pb-2">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-sm font-bold text-[#142B3B]">
                      {t.notificationsTitle}
                    </h2>
                    {unreadCount > 0 && !isSample && (
                      <span className="rounded-full bg-[#E53935] px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {unreadCount}
                      </span>
                    )}
                    {isSample && (
                      <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[10px] font-semibold text-[#7A4B11]">
                        {t.sampleBadge}
                      </span>
                    )}
                  </div>
                  {!isSample && unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllRead}
                      className="text-[11px] font-semibold text-[#176B45] hover:underline"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                {isSample ? (
                  activeAlert ? (
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        setAlertModal(activeAlert);
                      }}
                      className="flex w-full items-start gap-2.5 rounded-xl border border-[#F2DCA0] bg-[#FFF8E5] p-3 text-left transition hover:bg-[#FFF2CE]"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D99016]" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#7A4B11]">{activeAlert.title}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-[#5C4621]">{activeAlert.summary}</p>
                      </div>
                    </button>
                  ) : null
                ) : notifications.length > 0 ? (
                  <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-0.5">
                    {notifications.map((n) => {
                      const isUnread = !readIds.has(n.id);
                      const isWarn = n.severity === 'warning';
                      return (
                        <li key={n.id}>
                          <button
                            type="button"
                            onClick={() => {
                              markRead(n.id);
                              setNotifOpen(false);
                              navigate(n.link);
                            }}
                            className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition ${
                              isUnread
                                ? isWarn
                                  ? 'border-[#F2DCA0] bg-[#FFF8E5] hover:bg-[#FFF2CE]'
                                  : 'border-[#CFE5D7] bg-[#F2FBF5] hover:bg-[#E7F6EC]'
                                : 'border-[#EEF3F0] bg-white hover:bg-[#F7FBF8]'
                            }`}
                          >
                            {isWarn ? (
                              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D99016]" />
                            ) : (
                              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#176B45]" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="truncate text-xs font-bold text-[#142B3B]">
                                  {n.title}
                                </p>
                                {isUnread && (
                                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#176B45]" aria-label="Unread" />
                                )}
                              </div>
                              <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[#4E616C]">
                                {n.body}
                              </p>
                              <p className="mt-1 text-[10px] font-medium text-[#738690]">
                                {formatRelativeDate(n.created_at)}
                              </p>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="py-5 text-center text-xs text-[#60747E]">
                    {t.noNotifications}
                  </p>
                )}
              </div>
            )}

            {/* Profile Popover */}
            {profileOpen && (
              <div className="animate-modal-in absolute right-0 top-12 z-50 w-64 rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-xl">
                <div className="flex items-center gap-3 border-b border-[#EBF2EE] pb-3">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={fullName}
                      className="h-10 w-10 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#2D8A5E] to-[#176B45] text-sm font-bold text-white">
                      {getInitials(fullName)}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[#142B3B]">
                      {fullName}
                    </p>
                    <p className="truncate text-[11px] text-[#5D727D]">
                      {isSample
                        ? t.previewAccountLabel
                        : user?.email || user?.phone || t.signedInAs}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-col gap-1.5">
                  {isSample ? (
                    <Link
                      to="/login"
                      onClick={() => setProfileOpen(false)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#176B45] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#125637]"
                    >
                      {t.goToSignIn}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.signOut}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Dashboard Content */}
      <main className="mx-auto max-w-5xl space-y-4 px-3.5 pb-28 pt-3.5 sm:space-y-5 sm:px-6 sm:pt-5 lg:px-8 lg:pb-12">
        {/* Persistent Sample Preview disclosure strip */}
        {isSample && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7D4A3] bg-[#FFF8E6] px-3.5 py-2 text-xs text-[#6E4713]"
            role="status"
          >
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 shrink-0 text-[#B47A1E]" aria-hidden="true" />
              <span>{t.samplePreviewBanner}</span>
            </div>
            <Link
              to="/login"
              className="shrink-0 font-semibold text-[#176B45] underline-offset-2 hover:underline"
            >
              {t.exitPreview}
            </Link>
          </div>
        )}

        {/* Honest connection error banner (never masks API failures as 0) */}
        {!isSample && dashError && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            role="alert"
          >
            <span>{dashError}</span>
            <button
              type="button"
              onClick={() => void loadDashboard(true)}
              className="rounded-lg bg-red-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-red-800"
            >
              Retry
            </button>
          </div>
        )}

        {/* Dynamic Time-of-Day Greeting Banner */}
        <GreetingBanner firstName={firstName} t={t} isSample={isSample} />

        {/* Crop Health Hero Card mirroring reference 2 */}
        <section
          className="relative min-h-[205px] overflow-hidden rounded-[26px] border border-[#D4E4DA] shadow-[0_6px_22px_rgba(20,56,38,0.09)] sm:min-h-[235px] lg:min-h-[260px]"
          aria-label={t.heroTitle}
        >
          <img
            src={cropHeroImg}
            alt="Healthy green crop leaf in sunlit field"
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
          {/* Left-side sky readability scrim for crisp dark typography */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(95deg, rgba(226,240,252,0.92) 0%, rgba(235,245,248,0.74) 38%, rgba(255,255,255,0.08) 68%, rgba(0,0,0,0.04) 100%)',
            }}
          />

          {/* Signature white viewfinder focus brackets over focal leaf on the right */}
          <div
            className="pointer-events-none absolute right-[8%] top-[18%] h-[62%] w-[36%] max-w-[190px] sm:right-[10%]"
            aria-hidden="true"
          >
            <span className="absolute left-0 top-0 h-7 w-7 rounded-tl-xl border-l-[3.5px] border-t-[3.5px] border-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.3)] sm:h-9 sm:w-9" />
            <span className="absolute right-0 top-0 h-7 w-7 rounded-tr-xl border-r-[3.5px] border-t-[3.5px] border-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.3)] sm:h-9 sm:w-9" />
            <span className="absolute bottom-0 left-0 h-7 w-7 rounded-bl-xl border-b-[3.5px] border-l-[3.5px] border-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.3)] sm:h-9 sm:w-9" />
            <span className="absolute bottom-0 right-0 h-7 w-7 rounded-br-xl border-b-[3.5px] border-r-[3.5px] border-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.3)] sm:h-9 sm:w-9" />
          </div>

          <div className="relative z-10 flex h-full min-h-[205px] max-w-[66%] flex-col justify-between p-5 sm:min-h-[235px] sm:max-w-[56%] sm:p-7 lg:min-h-[260px] lg:p-8">
            <div>
              <h2 className="text-[26px] font-extrabold leading-[1.08] tracking-tight text-[#142B3B] sm:text-3xl lg:text-4xl">
                {t.heroTitle}
              </h2>
              <p className="mt-2 max-w-xs text-[13px] font-medium leading-snug text-[#273E4C] sm:text-sm">
                {t.heroSubtitle}
              </p>
            </div>

            <div className="pt-4">
              <button
                type="button"
                onClick={() => navigate(previewMode ? '/scan?preview=1' : '/scan')}
                className="inline-flex items-center gap-2 rounded-full bg-[#125B3A] px-5 py-2.5 text-sm font-bold text-white shadow-[0_6px_16px_rgba(18,91,58,0.32)] transition hover:bg-[#0D4A2E] active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45] focus-visible:ring-offset-2 sm:px-6 sm:py-3"
              >
                <Camera className="h-[18px] w-[18px]" strokeWidth={2.4} aria-hidden="true" />
                <span>{t.scanMyCrop}</span>
                <ChevronRight className="h-4 w-4" strokeWidth={2.8} aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {/* Compact Farm & Field Overview (3 equal cards mirroring reference 2) */}
        <section
          className="grid grid-cols-3 gap-2.5 sm:gap-4"
          aria-label="Farm and field overview"
        >
          <OverviewCard
            icon={<BarnIcon />}
            value={metrics.farmsCount !== null ? String(metrics.farmsCount) : '—'}
            label={t.myFarms}
            isSample={metrics.isSample}
            sampleLabel={t.sampleBadge}
          />
          <OverviewCard
            icon={<FieldRowsIcon />}
            value={metrics.fieldsCount !== null ? String(metrics.fieldsCount) : '—'}
            label={t.totalFields}
            isSample={metrics.isSample}
            sampleLabel={t.sampleBadge}
          />
          <OverviewCard
            icon={<HealthHeartIcon />}
            value={healthCardValue}
            label={t.overallCropHealth}
            hint={healthCardHint}
            isSample={metrics.isSample}
            sampleLabel={t.sampleBadge}
          />
        </section>

        {/* Responsive lower grid: stacked on mobile, side-by-side balanced on lg+ */}
        <div className="grid gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
          {/* Alert Banner */}
          <section
            className="lg:col-span-5"
            aria-label={activeAlert ? t.needsAttention : t.allClearTitle}
          >
            {activeAlert ? (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#F2DCA0] bg-[#FFF5DA] px-3.5 py-3.5 shadow-2xs sm:flex-nowrap sm:gap-4 sm:px-5 sm:py-4">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex shrink-0 items-center">
                    <WarningTriangleIcon />
                  </div>
                  <div className="h-11 w-px shrink-0 bg-[#E6C987]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-[15px] font-bold leading-tight text-[#7A430D]">
                        {activeAlert.title}
                      </h3>
                      {activeAlert.isSample && (
                        <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#7A4B11] ring-1 ring-[#E2C275]">
                          {t.sampleBadge}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-snug text-[#4E3C22]">
                      {activeAlert.summary}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAlertModal(activeAlert)}
                  className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-[#176B45] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#125637] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
                >
                  <span>{t.viewDetails}</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-3.5 rounded-2xl border border-[#CFE5D7] bg-white px-4 py-4 shadow-2xs sm:px-5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E8F6EE] text-[#176B45]">
                  <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-[#142B3B]">
                    {t.allClearTitle}
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#526471]">
                    {t.allClearBody}
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Recent Activity Section */}
          <section
            className="rounded-2xl border border-[#E0EBE4] bg-white p-4 shadow-2xs sm:p-5 lg:col-span-7"
            aria-label={t.recentActivity}
          >
            <div className="flex items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-[#142B3B]" strokeWidth={2.2} aria-hidden="true" />
                <h3 className="text-base font-bold text-[#142B3B]">
                  {t.recentActivity}
                </h3>
                {isSample && (
                  <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[10px] font-semibold text-[#7A4B11]">
                    {t.sampleBadge}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => navigate(previewMode ? '/reports?preview=1' : '/reports')}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#176B45] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
              >
                <span>{t.viewAll}</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {activities.length > 0 ? (
              <ul className="divide-y divide-[#EEF3F0]">
                {activities.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(item.link || (previewMode ? '/reports?preview=1' : '/reports'))
                      }
                      className="flex w-full items-center gap-3 py-2.5 text-left transition hover:bg-[#F7FBF8] sm:gap-3.5 sm:px-1.5 sm:rounded-xl"
                    >
                      {item.thumbnail ? (
                        <img
                          src={item.thumbnail}
                          alt=""
                          className="h-12 w-20 shrink-0 rounded-lg object-cover ring-1 ring-[#DCE7E0] sm:h-14 sm:w-24"
                        />
                      ) : (
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#EDF7F1] text-[#176B45] ring-1 ring-[#DCE7E0] sm:h-14 sm:w-14">
                          <Camera className="h-5 w-5" aria-hidden="true" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[#142B3B]">
                          {item.title}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#5B707A]">
                          {item.subtitle}
                        </p>
                      </div>
                      <span className="shrink-0 text-right text-[11px] font-medium text-[#6C808A]">
                        {item.timestampLabel}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] px-4 py-6 text-center">
                <p className="text-sm font-semibold text-[#172B3A]">
                  {t.noActivityTitle}
                </p>
                <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[#5D727D]">
                  {t.noActivityBody}
                </p>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Alert Details Modal */}
      {alertModal && (
        <Modal
          title={alertModal.title}
          badge={alertModal.isSample ? t.sampleBadge : undefined}
          onClose={() => setAlertModal(null)}
          closeLabel={t.close}
        >
          <p className="text-xs font-semibold text-[#7A4B11]">
            {alertModal.fieldLabel}
          </p>
          <p className="mt-2 text-sm leading-relaxed text-[#384D59]">
            {alertModal.details}
          </p>
          {alertModal.link && (
            <button
              type="button"
              onClick={() => {
                const target = alertModal.link!;
                setAlertModal(null);
                navigate(target);
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#176B45] px-4 py-2 text-xs font-semibold text-white hover:bg-[#125637]"
            >
              <span>{t.viewDetails}</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
        </Modal>
      )}
    </div>
  );
}

function OverviewCard({
  icon,
  value,
  label,
  hint,
  isSample,
  sampleLabel,
}: {
  icon: React.ReactNode;
  value: string;
  label: string;
  hint?: string;
  isSample: boolean;
  sampleLabel: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-[#DFEAE3] bg-white px-2 py-3.5 text-center shadow-[0_3px_12px_rgba(20,56,38,0.04)] sm:px-4 sm:py-5">
      <div className="flex h-10 w-10 items-center justify-center sm:h-12 sm:w-12">
        {icon}
      </div>
      <p className="mt-1.5 text-xl font-extrabold leading-none tracking-tight text-[#142B3B] sm:text-2xl">
        {value}
      </p>
      <p className="mt-1 text-[11px] font-medium leading-tight text-[#455A65] sm:text-xs">
        {label}
      </p>
      {hint && !isSample && (
        <p className="mt-0.5 text-[10px] font-medium leading-tight text-[#60747E]">
          {hint}
        </p>
      )}
      {isSample && (
        <span className="mt-1.5 rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[9px] font-semibold uppercase leading-none tracking-wide text-[#7A4B11] ring-1 ring-[#EAD08B]">
          {sampleLabel}
        </span>
      )}
    </div>
  );
}

/* Crisp custom agricultural overview icons matching reference 2 */
function BarnIcon() {
  return (
    <svg viewBox="0 0 56 48" className="h-10 w-11 sm:h-11 sm:w-12" aria-hidden="true">
      <rect x="40" y="10" width="9" height="32" rx="1.5" fill="#176B45" />
      <path d="M40 12a4.5 4.5 0 0 1 9 0Z" fill="#2D8A5E" />
      <line x1="40" y1="18" x2="49" y2="18" stroke="#FFFFFF" strokeWidth="1.5" />
      <line x1="40" y1="26" x2="49" y2="26" stroke="#FFFFFF" strokeWidth="1.5" />
      <path
        d="M6 23 L13 11 L24 5 L35 11 L42 23 V42 H6 Z"
        fill="#176B45"
      />
      <path
        d="M4 24 L12 10 L24 3.5 L36 10 L44 24"
        fill="none"
        stroke="#0F4D31"
        strokeWidth="2.8"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <rect x="19" y="12" width="10" height="7" rx="1" fill="#FFFFFF" />
      <rect x="13" y="25" width="22" height="17" fill="#FFFFFF" />
      <rect x="15" y="27" width="18" height="13" fill="#2D8A5E" />
      <path
        d="M15 27 L33 40 M33 27 L15 40 M24 27 V40"
        stroke="#FFFFFF"
        strokeWidth="2"
      />
      <line x1="3" y1="42" x2="53" y2="42" stroke="#176B45" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function FieldRowsIcon() {
  return (
    <svg viewBox="0 0 64 44" className="h-10 w-12 sm:h-11 sm:w-14" aria-hidden="true">
      <circle cx="14" cy="14" r="5" fill="#176B45" />
      <rect x="13" y="18" width="2" height="6" fill="#176B45" />
      <circle cx="24" cy="16" r="3.5" fill="#46A15A" />
      <circle cx="50" cy="13" r="5.5" fill="#176B45" />
      <rect x="49" y="18" width="2" height="6" fill="#176B45" />
      <circle cx="40" cy="16" r="3.5" fill="#46A15A" />
      <path d="M2 27 Q16 21 30 22 L12 40 H2 Z" fill="#176B45" />
      <path d="M18 40 L31 22 H33 L26 40 Z" fill="#3FA14B" />
      <path d="M31 40 L33 22 H35 L40 40 Z" fill="#176B45" />
      <path d="M44 40 L35 22 Q49 21 62 27 V40 Z" fill="#3FA14B" />
      <path d="M14 40 L30.5 22" stroke="#FFFFFF" strokeWidth="1.6" />
      <path d="M28 40 L32 22" stroke="#FFFFFF" strokeWidth="1.6" />
      <path d="M42 40 L34 22" stroke="#FFFFFF" strokeWidth="1.6" />
      <path d="M54 40 L36 22" stroke="#FFFFFF" strokeWidth="1.6" />
    </svg>
  );
}

function HealthHeartIcon() {
  return (
    <svg viewBox="0 0 48 44" className="h-10 w-10 sm:h-11 sm:w-11" aria-hidden="true">
      <path
        d="M24 39 C12 31 5 23 5 14.5 C5 8.8 9.6 4.5 15 4.5 C19.1 4.5 22.4 6.8 24 10 C25.6 6.8 28.9 4.5 33 4.5 C38.4 4.5 43 8.8 43 14.5 C43 23 36 31 24 39 Z"
        fill="none"
        stroke="#176B45"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path
        d="M24 30 C18 28 16 21 19 15 C24 15 27 19 25 27"
        fill="#3FA14B"
      />
      <path
        d="M24 30 C29 28 32 22 30 17 C26 17 24 21 24 27"
        fill="#176B45"
      />
      <line x1="24" y1="22" x2="24" y2="33" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function WarningTriangleIcon() {
  return (
    <svg viewBox="0 0 48 44" className="h-10 w-10 sm:h-11 sm:w-11" aria-hidden="true">
      <g stroke="#F0AE23" strokeWidth="2.4" strokeLinecap="round">
        <line x1="24" y1="2" x2="24" y2="5" />
        <line x1="12" y1="6" x2="14" y2="9" />
        <line x1="36" y1="6" x2="34" y2="9" />
      </g>
      <path
        d="M21 11.5 C22.3 9.2 25.7 9.2 27 11.5 L42 37.5 C43.3 39.8 41.6 42.5 39 42.5 H9 C6.4 42.5 4.7 39.8 6 37.5 Z"
        fill="#FFCB2B"
      />
      <rect x="22" y="19" width="4" height="12" rx="2" fill="#FFFFFF" />
      <circle cx="24" cy="35.5" r="2.3" fill="#FFFFFF" />
    </svg>
  );
}
