import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Camera,
  CheckCircle2,
  CloudRain,
  Droplets,
  Eye,
  FileDown,
  FileText,
  HelpCircle,
  Info,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { TRANSLATIONS } from '../lib/i18n';
import { getInsightsAllText } from '../lib/uiText';
import {
  formatRelativeDate,
  formatShortDate,
  getCachedWorkspaceData,
  getTotalFarmArea,
  invalidateWorkspaceCache,
  loadWorkspaceData,
  type AgriVisionWorkspaceData,
  type ScanMethod,
  type ScanRecord,
} from '../lib/farmData';
import { formatArea, loadUserPreferences } from '../lib/preferences';
import { API_BASE_URL, getAccessToken } from '../lib/api';
import { getCached, isCacheFresh, setCached } from '../lib/cache';
import { AppNavigation, type NavItemId } from '../components/BottomNav';
import { Modal } from '../components/Modal';
import { SatelliteNDVIPanel } from '../components/SatelliteNDVIPanel';
import agriLogo from '../assets/agrivision-logo.png';
import activityLeafImg from '../assets/activity-leaf.jpg';

type DateRangeKey = '7d' | '30d' | '90d' | 'custom';

const RANGE_LABELS: Record<DateRangeKey, string> = {
  '7d': '7D',
  '30d': '30D',
  '90d': '90D',
  custom: 'Custom',
};

const METHOD_LABELS: Record<ScanMethod, string> = {
  single: 'Single Image',
  multiple: 'Multiple Images',
  live: 'Live Scan',
  video: 'Video Analysis',
};

export function InsightsPage() {
  const { user, session, loading, locale } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const t = TRANSLATIONS[locale];
  const I = getInsightsAllText(locale);

  const previewMode = searchParams.get('preview') === '1';
  const prefs = loadUserPreferences(user?.id ?? null, previewMode);

  const [workspace, setWorkspace] = useState<AgriVisionWorkspaceData>(
    () =>
      getCachedWorkspaceData(user?.id ?? null, previewMode) ?? {
        farms: [],
        observations: [],
        scans: [],
        source: previewMode ? 'sample' : 'local',
      }
  );
  const [dataLoading, setDataLoading] = useState(
    () => !getCachedWorkspaceData(user?.id ?? null, previewMode)
  );

  const [selectedFarmId, setSelectedFarmId] = useState('all');
  const [range, setRange] = useState<DateRangeKey>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [reportMethodFilter, setReportMethodFilter] = useState<'all' | ScanMethod>('all');

  const [reportPreview, setReportPreview] = useState<ScanRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScanRecord | null>(null);
  const [deletingReport, setDeletingReport] = useState(false);
  const [selectedReportIds, setSelectedReportIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [infoModal, setInfoModal] = useState<{ title: string; body: string } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [liveReports, setLiveReports] = useState<Array<{
    id: string;
    scan_id: string;
    farm_id?: string | null;
    field_id?: string | null;
    status: string;
    summary?: string | null;
    assessment?: Record<string, any> | null;
    confidence?: number | null;
    recommendations?: string[];
    created_at: string;
  }>>([]);

  // Fetch real saved AI reports scoped by selectedFarmId with SWR cache + stale-response guard
  useEffect(() => {
    if (previewMode || !user?.id) return;
    const cacheKey = `rep:${user.id}:${selectedFarmId}`;
    const cached = getCached<typeof liveReports>(cacheKey);
    if (cached) {
      setLiveReports(cached);
      if (isCacheFresh(cacheKey, 60_000)) return;
    }
    const seq = ++repReqSeq.current;
    let active = true;
    getAccessToken().then((token) => {
      if (!token || !active || seq !== repReqSeq.current) return;
      const farmQs =
        selectedFarmId !== 'all' ? `&farm_id=${encodeURIComponent(selectedFarmId)}` : '';
      fetch(`${API_BASE_URL}/api/v1/reports?limit=50${farmQs}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (active && seq === repReqSeq.current && Array.isArray(json?.data?.items)) {
            setLiveReports(json.data.items);
            setCached(cacheKey, json.data.items, 300_000);
          }
        })
        .catch(() => {});
    });
    return () => {
      active = false;
    };
  }, [previewMode, user?.id, selectedFarmId]);

  // Live Weather, Soil & Multimodal Context state
  const [liveEnv, setLiveEnv] = useState<{
    weather: {
      available: boolean;
      source?: string;
      location?: string | null;
      last_updated?: string | null;
      error?: string | null;
      current?: {
        temperature_c: number | null;
        humidity_percent: number | null;
        rainfall_mm: number | null;
        wind_speed_kmh: number | null;
        condition: string;
      } | null;
      forecast?: Array<{
        date: string;
        condition: string;
        temp_max_c: number | null;
        temp_min_c: number | null;
        rainfall_mm: number | null;
      }>;
    } | null;
    soil: {
      id: string;
      source_type: string;
      soil_type?: string | null;
      moisture_percent?: number | null;
      ph?: number | null;
      nitrogen_kg_ha?: number | null;
      phosphorus_kg_ha?: number | null;
      potassium_kg_ha?: number | null;
      organic_matter_percent?: number | null;
    } | null;
    multimodal: {
      contextual_insights: string[];
      missing_sources: string[];
      risk_indicators: Record<string, { level: string; basis: string }>;
      disclaimer: string;
    } | null;
  } | null>(null);
  const [soilModalOpen, setSoilModalOpen] = useState(false);
  const [soilForm, setSoilForm] = useState({
    source_type: 'farmer_entered',
    soil_type: '',
    moisture_percent: '',
    ph: '',
    nitrogen_kg_ha: '',
    phosphorus_kg_ha: '',
    potassium_kg_ha: '',
    organic_matter_percent: '',
    notes: '',
  });
  const [savingSoil, setSavingSoil] = useState(false);

  const [selectedExplainScanId, setSelectedExplainScanId] = useState<string>('');
  const envReqSeq = useState(() => ({ current: 0 }))[0];
  const repReqSeq = useState(() => ({ current: 0 }))[0];

  const loadLiveContext = async (farmId: string, force = false) => {
    if (previewMode || !user?.id) return;
    const cacheKey = `env:${user.id}:${farmId}`;
    if (!force) {
      const cached = getCached<typeof liveEnv>(cacheKey);
      if (cached) {
        setLiveEnv(cached);
        if (isCacheFresh(cacheKey, 60_000)) return;
      } else {
        // Clear stale previous-farm environmental data immediately only when uncached
        setLiveEnv(null);
      }
    } else {
      setLiveEnv(null);
    }
    const seq = ++envReqSeq.current;
    const token = await getAccessToken();
    if (!token || seq !== envReqSeq.current) return;
    try {
      const qs = farmId !== 'all' ? `?farm_id=${encodeURIComponent(farmId)}` : '';
      const res = await fetch(`${API_BASE_URL}/api/v1/intelligence/context${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (seq !== envReqSeq.current) return;
      if (res.ok) {
        const json = await res.json();
        if (json?.data && seq === envReqSeq.current) {
          setLiveEnv(json.data);
          setCached(cacheKey, json.data, 300_000);
        }
      }
    } catch {
      // Leave liveEnv honestly null/unavailable
    }
  };

  useEffect(() => {
    if (!previewMode && user && workspace.farms.length > 0) {
      void loadLiveContext(selectedFarmId);
    }
  }, [previewMode, user?.id, selectedFarmId, workspace.farms.length]);

  const handleSaveSoil = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetFarmId = selectedFarmId !== 'all' ? selectedFarmId : workspace.farms[0]?.id;
    if (!targetFarmId) {
      setToastMessage('Add a farm in My Farm before saving soil records.');
      return;
    }
    const token = await getAccessToken();
    if (!token) return;
    setSavingSoil(true);
    try {
      const toNum = (s: string) => (s.trim() === '' ? null : Number(s));
      const res = await fetch(`${API_BASE_URL}/api/v1/intelligence/soil`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          farm_id: targetFarmId,
          source_type: soilForm.source_type,
          soil_type: soilForm.soil_type || null,
          moisture_percent: toNum(soilForm.moisture_percent),
          ph: toNum(soilForm.ph),
          nitrogen_kg_ha: toNum(soilForm.nitrogen_kg_ha),
          phosphorus_kg_ha: toNum(soilForm.phosphorus_kg_ha),
          potassium_kg_ha: toNum(soilForm.potassium_kg_ha),
          organic_matter_percent: toNum(soilForm.organic_matter_percent),
          notes: soilForm.notes,
        }),
      });
      if (res.ok) {
        setToastMessage('Soil record saved.');
        setSoilModalOpen(false);
        setSoilForm({
          source_type: 'farmer_entered',
          soil_type: '',
          moisture_percent: '',
          ph: '',
          nitrogen_kg_ha: '',
          phosphorus_kg_ha: '',
          potassium_kg_ha: '',
          organic_matter_percent: '',
          notes: '',
        });
        void loadLiveContext(selectedFarmId);
      } else {
        setToastMessage('Could not save soil record. Check entered values.');
      }
    } finally {
      setSavingSoil(false);
    }
  };

  const handleDeleteReport = async () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    if (previewMode) {
      setWorkspace((prev) => ({
        ...prev,
        scans: prev.scans.filter((s) => s.id !== targetId),
      }));
      setDeleteTarget(null);
      setToastMessage('Report removed from preview.');
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      setInfoModal({
        title: 'Sign In Required',
        body: 'Please sign in again to delete this report.',
      });
      setDeleteTarget(null);
      return;
    }
    setDeletingReport(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/scans/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setToastMessage(`Could not delete report (HTTP ${res.status}).`);
        return;
      }
      setWorkspace((prev) => ({
        ...prev,
        scans: prev.scans.filter((s) => s.id !== targetId),
        reports: prev.reports?.filter((r) => r.scanId !== targetId),
      }));
      setLiveReports((prev) => prev.filter((r) => r.scan_id !== targetId));
      setSelectedReportIds((prev) => {
        if (!prev.has(targetId)) return prev;
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
      invalidateWorkspaceCache(user?.id);
      setDeleteTarget(null);
      setToastMessage('Report deleted.');
    } catch {
      setToastMessage('Unable to delete report. Please try again.');
    } finally {
      setDeletingReport(false);
    }
  };

  const toggleReportSelect = (id: string) => {
    setSelectedReportIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkDeleteReports = async () => {
    const visibleSet = new Set(filteredReports.map((s) => s.id));
    const ids = Array.from(selectedReportIds).filter((id) => visibleSet.has(id));
    if (ids.length === 0) return;

    if (previewMode) {
      const delSet = new Set(ids);
      setWorkspace((prev) => ({
        ...prev,
        scans: prev.scans.filter((s) => !delSet.has(s.id)),
      }));
      setSelectedReportIds(new Set());
      setBulkDeleteOpen(false);
      setToastMessage(`${ids.length} report(s) removed from preview.`);
      return;
    }

    const token = await getAccessToken();
    if (!token) {
      setInfoModal({
        title: 'Sign In Required',
        body: 'Please sign in again to delete reports.',
      });
      setBulkDeleteOpen(false);
      return;
    }

    setBulkDeleting(true);
    const deleted: string[] = [];
    let failedCount = 0;
    try {
      const batchSize = 4;
      for (let i = 0; i < ids.length; i += batchSize) {
        const chunk = ids.slice(i, i + batchSize);
        const results = await Promise.all(
          chunk.map(async (id) => {
            try {
              const res = await fetch(`${API_BASE_URL}/api/v1/scans/${encodeURIComponent(id)}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${token}` },
              });
              return res.ok ? id : null;
            } catch {
              return null;
            }
          })
        );
        results.forEach((r) => {
          if (r) deleted.push(r);
          else failedCount += 1;
        });
      }

      if (deleted.length > 0) {
        const delSet = new Set(deleted);
        setWorkspace((prev) => ({
          ...prev,
          scans: prev.scans.filter((s) => !delSet.has(s.id)),
          reports: prev.reports?.filter((r) => !delSet.has(r.scanId)),
        }));
        setLiveReports((prev) => prev.filter((r) => !delSet.has(r.scan_id)));
        setSelectedReportIds((prev) => {
          const next = new Set(prev);
          deleted.forEach((id) => next.delete(id));
          return next;
        });
        invalidateWorkspaceCache(user?.id);
      }

      setBulkDeleteOpen(false);
      if (failedCount > 0) {
        setToastMessage(`Deleted ${deleted.length} report(s); ${failedCount} failed.`);
      } else {
        setToastMessage(`Deleted ${deleted.length} ${deleted.length === 1 ? 'report' : 'reports'}.`);
      }
    } finally {
      setBulkDeleting(false);
    }
  };

  useEffect(() => {
    if (!previewMode && !loading && !session) {
      navigate('/login', { replace: true });
    }
  }, [previewMode, loading, session, navigate]);

  useEffect(() => {
    if (!previewMode && !user) return;
    let active = true;
    const cached = getCachedWorkspaceData(user?.id ?? null, previewMode);
    if (cached) {
      setWorkspace(cached);
      setDataLoading(false);
    } else {
      setDataLoading(true);
    }
    loadWorkspaceData(user?.id ?? null, previewMode)
      .then((loaded) => {
        if (active) {
          setWorkspace(loaded);
          setDataLoading(false);
        }
      })
      .catch(() => {
        if (active) setDataLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id, previewMode]);

  useEffect(() => {
    if (!toastMessage) return;
    const id = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(id);
  }, [toastMessage]);

  const scopedFarms = useMemo(() => {
    if (selectedFarmId === 'all') return workspace.farms;
    return workspace.farms.filter((f) => f.id === selectedFarmId);
  }, [workspace.farms, selectedFarmId]);

  const fieldStats = useMemo(() => {
    const allFields = scopedFarms.flatMap((f) => f.fields);
    const totalFields = allFields.length;
    const healthy = allFields.filter((fl) => fl.status === 'healthy').length;
    const attention = allFields.filter((fl) => fl.status === 'attention').length;
    const unassessed = allFields.filter((fl) => fl.status === 'unassessed').length;
    const totalAcres = scopedFarms.reduce(
      (sum, f) => sum + (getTotalFarmArea(f) ?? 0),
      0
    );

    const cropMap = new Map<string, { fields: number; acres: number }>();
    allFields.forEach((fl) => {
      if (!fl.cropType) return;
      const cur = cropMap.get(fl.cropType) ?? { fields: 0, acres: 0 };
      cropMap.set(fl.cropType, {
        fields: cur.fields + 1,
        acres: cur.acres + (fl.areaAcres ?? 0),
      });
    });

    const attentionField = allFields.find((fl) => fl.status === 'attention') ?? null;

    return {
      totalFields,
      healthy,
      attention,
      unassessed,
      totalAcres: totalAcres > 0 ? totalAcres : null,
      crops: Array.from(cropMap.entries()),
      attentionField,
    };
  }, [scopedFarms]);

  const filteredReports = useMemo(() => {
    const now = Date.now();
    const maxAgeDays = range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : null;

    return workspace.scans.filter((scan) => {
      if (selectedFarmId !== 'all' && scan.farmId !== selectedFarmId) return false;
      if (reportMethodFilter !== 'all' && scan.method !== reportMethodFilter) return false;

      const scanTime = new Date(scan.createdAt).getTime();
      if (maxAgeDays !== null && !Number.isNaN(scanTime)) {
        if (now - scanTime > maxAgeDays * 86_400_000) return false;
      }
      if (range === 'custom') {
        if (customFrom && scanTime < new Date(customFrom).getTime()) return false;
        if (customTo && scanTime > new Date(`${customTo}T23:59:59`).getTime()) return false;
      }
      return true;
    });
  }, [workspace.scans, selectedFarmId, reportMethodFilter, range, customFrom, customTo]);

  const getFarmFieldText = (scan: ScanRecord): string => {
    const farm = workspace.farms.find((f) => f.id === scan.farmId);
    const field = farm?.fields.find((fl) => fl.id === scan.fieldId);
    if (field && farm) return `${field.name} (${farm.name})`;
    if (farm) return farm.name;
    return I.unlinkedScan;
  };

  const handleShareReport = async (scan: ScanRecord) => {
    const summary = `AgriVision Scan Record (${scan.id}) — ${getFarmFieldText(scan)} • ${scan.cropType || 'Crop unspecified'} • Status: ${
      scan.status === 'sample_preview' ? 'Sample Preview (not a live AI result)' : 'Pending AI Setup'
    }`;

    if (navigator.share) {
      try {
        await navigator.share({ title: 'AgriVision Report', text: summary });
        return;
      } catch {
        // User cancelled or share unsupported — fall through cleanly
      }
    }

    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(summary);
        setToastMessage('Report summary copied to clipboard.');
        return;
      } catch {
        // Fallback info modal below
      }
    }

    setInfoModal({
      title: 'Share Report',
      body: summary,
    });
  };

  const handleNavSelect = (id: NavItemId) => {
    if (id === 'home') navigate(previewMode ? '/preview' : '/home');
    else if (id === 'scan') navigate(previewMode ? '/scan?preview=1' : '/scan');
    else if (id === 'farm') navigate(previewMode ? '/my-farm?preview=1' : '/my-farm');
    else if (id === 'insights') window.scrollTo({ top: 0, behavior: 'smooth' });
    else if (id === 'profile') navigate(previewMode ? '/profile?preview=1' : '/profile');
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
      <AppNavigation active="insights" onSelect={handleNavSelect} t={t} />

      {/* Header mirroring reference */}
      <header className="sticky top-0 z-30 border-b border-[#E6EFEA] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-3.5 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center lg:hidden">
            <img
              src={agriLogo}
              alt="AgriVision"
              className="h-8 w-auto max-w-[155px] object-contain sm:h-9"
            />
          </div>

          <div className="hidden lg:flex lg:items-center lg:gap-2">
            {previewMode && (
              <span className="rounded-full bg-[#FFF3D1] px-2.5 py-0.5 text-[11px] font-semibold text-[#7A4B11] ring-1 ring-[#EAD08B]">
                Sample Preview
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setInfoModal({
                  title: I.alertsTitle,
                  body: fieldStats.attentionField
                    ? `${fieldStats.attentionField.name} — ${t.needsAttention}`
                    : I.noAlerts,
                })
              }
              className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE7E0] bg-white text-[#172B3A] shadow-2xs transition hover:bg-[#F2F7F4]"
              aria-label="Alerts"
            >
              <Bell className="h-[18px] w-[18px]" strokeWidth={2.2} />
              {fieldStats.attention > 0 && (
                <span className="absolute -right-1 -top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#E53935] px-1 text-[10px] font-bold text-white">
                  {fieldStats.attention}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setFiltersOpen((o) => !o)}
              className={`flex h-9 w-9 items-center justify-center rounded-lg border bg-white shadow-2xs transition ${
                filtersOpen
                  ? 'border-[#176B45] text-[#176B45]'
                  : 'border-[#DCE7E0] text-[#172B3A] hover:bg-[#F2F7F4]'
              }`}
              aria-label="Toggle report filters"
              aria-expanded={filtersOpen}
            >
              <SlidersHorizontal className="h-[18px] w-[18px]" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-3.5 pb-28 pt-4 sm:space-y-5 sm:px-6 lg:px-8 lg:pb-12">
        {/* Heading matching reference */}
        <div>
          <h1 className="text-[25px] font-extrabold leading-tight tracking-tight text-[#142B3B] sm:text-3xl">
            Agricultural Intelligence
          </h1>
          <p className="mt-1 text-xs font-medium text-[#4C626D] sm:text-sm">
            Understand your crops • Discover meaningful patterns
          </p>
        </div>

        {/* Toast */}
        {toastMessage && (
          <div
            className="rounded-xl border border-[#BFE3CC] bg-[#E8F6EE] px-4 py-2.5 text-xs font-semibold text-[#145537]"
            role="status"
          >
            {toastMessage}
          </div>
        )}

        {/* Preview / Live honest notice */}
        {previewMode ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7D4A3] bg-[#FFF8E6] px-3.5 py-2 text-xs text-[#6E4713]">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 shrink-0 text-[#B47A1E]" />
              <span>
                {locale === 'hi'
                  ? 'UI पूर्वावलोकन के लिए नमूना डेटा दिखाया जा रहा है।'
                  : locale === 'mr'
                  ? 'UI पूर्वावलोकनासाठी नमुना डेटा दाखवत आहोत.'
                  : 'Visual preview using clearly labelled sample data.'}
              </span>
            </div>
            <Link to="/login" className="font-semibold text-[#176B45] hover:underline">
              {locale === 'hi' ? 'साइन इन करें' : locale === 'mr' ? 'साइन इन करा' : 'Sign In'}
            </Link>
          </div>
        ) : null}

        {/* Farm Selector & Date Range Segmented Pill mirroring reference */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <select
            value={selectedFarmId}
            onChange={(e) => setSelectedFarmId(e.target.value)}
            aria-label="Filter by farm"
            className="rounded-full border border-[#D4E2DA] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#142B3B] shadow-2xs focus:border-[#176B45] focus:outline-none focus:ring-2 focus:ring-[#176B45]/20 sm:text-sm"
          >
            <option value="all">
              {locale === 'hi' ? `सभी खेत (${workspace.farms.length})` : locale === 'mr' ? `सर्व शेते (${workspace.farms.length})` : `All Farms (${workspace.farms.length})`}
            </option>
            {workspace.farms.map((farm) => (
              <option key={farm.id} value={farm.id}>
                {farm.name}
              </option>
            ))}
          </select>

          <div
            className="inline-flex items-center rounded-full border border-[#D4E2DA] bg-white p-0.5 shadow-2xs"
            role="group"
            aria-label="Date range"
          >
            {(['7d', '30d', '90d', 'custom'] as DateRangeKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setRange(key)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  range === key
                    ? 'bg-[#2D8A5E] text-white shadow-xs'
                    : 'text-[#425763] hover:text-[#176B45]'
                }`}
              >
                {key === '7d'
                  ? locale === 'hi' ? '7 दिन' : locale === 'mr' ? '7 दिवस' : '7D'
                  : key === '30d'
                  ? locale === 'hi' ? '30 दिन' : locale === 'mr' ? '30 दिवस' : '30D'
                  : key === '90d'
                  ? locale === 'hi' ? '90 दिन' : locale === 'mr' ? '90 दिवस' : '90D'
                  : locale === 'hi' ? 'कस्टम' : locale === 'mr' ? 'कस्टम' : 'Custom'}
              </button>
            ))}
          </div>
        </div>

        {/* Custom Date Range / Extra Filter Strip */}
        {(range === 'custom' || filtersOpen) && (
          <div className="grid gap-3 rounded-2xl border border-[#DCE7E0] bg-white p-3.5 shadow-2xs sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                {locale === 'hi' ? 'प्रारंभ तिथि' : locale === 'mr' ? 'सुरुवात तारीख' : 'From Date'}
              </label>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => {
                  setRange('custom');
                  setCustomFrom(e.target.value);
                }}
                className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2.5 py-1.5 text-xs text-[#142B3B]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                {locale === 'hi' ? 'अंतिम तिथि' : locale === 'mr' ? 'शेवटची तारीख' : 'To Date'}
              </label>
              <input
                type="date"
                value={customTo}
                onChange={(e) => {
                  setRange('custom');
                  setCustomTo(e.target.value);
                }}
                className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2.5 py-1.5 text-xs text-[#142B3B]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                Scan / Report Method
              </label>
              <select
                value={reportMethodFilter}
                onChange={(e) =>
                  setReportMethodFilter(e.target.value as 'all' | ScanMethod)
                }
                className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2.5 py-1.5 text-xs text-[#142B3B]"
              >
                <option value="all">All Methods</option>
                <option value="single">Single Image</option>
                <option value="multiple">Multiple Images</option>
                <option value="live">Live Scan</option>
                <option value="video">Video Analysis</option>
              </select>
            </div>
          </div>
        )}

        {/* MODULE 1A: Live Sentinel-2 Satellite & NDVI Intelligence */}
        <SatelliteNDVIPanel
          farms={workspace.farms}
          selectedFarmId={selectedFarmId}
          previewMode={previewMode}
          locale={locale}
          fieldStats={fieldStats}
        />

        {/* MODULE 2: Environmental Intelligence — 4 Semi-Circle Gauges mirroring reference */}
        <section
          className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.05)] sm:p-5"
          aria-label="Environmental Intelligence"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#142B3B]">
              {I.envTitle}
            </h2>
            <div className="flex items-center gap-2">
              {previewMode ? (
                <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#7A4B11] ring-1 ring-[#EAD08B]">
                  {I.samplePreview}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setSoilModalOpen(true)}
                  className="rounded-full bg-[#E8F6EE] px-3 py-1 text-[11px] font-semibold text-[#176B45] hover:bg-[#D4EEDF]"
                >
                  {I.addSoilData}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            <GaugeCard
              label={I.soilMoisture}
              value={
                previewMode
                  ? '34%'
                  : liveEnv?.soil?.moisture_percent != null
                  ? `${liveEnv.soil.moisture_percent}%`
                  : '—'
              }
              status={
                previewMode
                  ? 'Sample'
                  : liveEnv?.soil?.moisture_percent != null
                  ? liveEnv.soil.source_type.replace('_', ' ')
                  : 'Not recorded'
              }
              percent={
                previewMode
                  ? 68
                  : liveEnv?.soil?.moisture_percent != null
                  ? Number(liveEnv.soil.moisture_percent)
                  : 0
              }
              color="#0D9488"
              icon={<Droplets className="h-4 w-4 text-[#0D9488]" />}
            />
            <GaugeCard
              label={I.temperature}
              value={
                previewMode
                  ? '28°C'
                  : liveEnv?.weather?.current?.temperature_c != null
                  ? `${liveEnv.weather.current.temperature_c}°C`
                  : '—'
              }
              status={
                previewMode
                  ? 'Sample'
                  : liveEnv?.weather?.available
                  ? liveEnv.weather.current?.condition || 'Live'
                  : 'No location'
              }
              percent={
                previewMode
                  ? 62
                  : liveEnv?.weather?.current?.temperature_c != null
                  ? Math.min(100, Math.max(0, (liveEnv.weather.current.temperature_c / 45) * 100))
                  : 0
              }
              color="#D97706"
              icon={<Sun className="h-4 w-4 text-[#D97706]" />}
            />
            <GaugeCard
              label={I.humidity}
              value={
                previewMode
                  ? '64%'
                  : liveEnv?.weather?.current?.humidity_percent != null
                  ? `${liveEnv.weather.current.humidity_percent}%`
                  : '—'
              }
              status={
                previewMode
                  ? 'Sample'
                  : liveEnv?.weather?.available
                  ? `Wind ${liveEnv.weather.current?.wind_speed_kmh ?? '—'} km/h`
                  : 'No location'
              }
              percent={
                previewMode
                  ? 64
                  : liveEnv?.weather?.current?.humidity_percent != null
                  ? Number(liveEnv.weather.current.humidity_percent)
                  : 0
              }
              color="#0D9488"
              icon={<CloudRain className="h-4 w-4 text-[#0D9488]" />}
            />
            <GaugeCard
              label={I.rainfall}
              value={
                previewMode
                  ? '12mm'
                  : liveEnv?.weather?.current?.rainfall_mm != null
                  ? `${liveEnv.weather.current.rainfall_mm}mm`
                  : '—'
              }
              status={
                previewMode
                  ? 'Sample'
                  : liveEnv?.weather?.available
                  ? 'Open-Meteo'
                  : 'No location'
              }
              percent={
                previewMode
                  ? 35
                  : liveEnv?.weather?.current?.rainfall_mm != null
                  ? Math.min(100, liveEnv.weather.current.rainfall_mm * 5)
                  : 0
              }
              color="#0D9488"
              icon={<CloudRain className="h-4 w-4 text-[#0D9488]" />}
            />
          </div>

          {!previewMode && liveEnv?.soil && (
            <p className="mt-2.5 text-xs text-[#2E4350]">
              <strong>Latest Soil ({liveEnv.soil.source_type.replace('_', ' ')}):</strong>{' '}
              {[
                liveEnv.soil.soil_type,
                liveEnv.soil.ph != null ? `pH ${liveEnv.soil.ph}` : null,
                liveEnv.soil.nitrogen_kg_ha != null ? `N ${liveEnv.soil.nitrogen_kg_ha}` : null,
                liveEnv.soil.phosphorus_kg_ha != null ? `P ${liveEnv.soil.phosphorus_kg_ha}` : null,
                liveEnv.soil.potassium_kg_ha != null ? `K ${liveEnv.soil.potassium_kg_ha}` : null,
              ]
                .filter(Boolean)
                .join(' • ') || 'Partial values recorded'}
            </p>
          )}

          {!previewMode && liveEnv?.multimodal?.contextual_insights && (
            <ul className="mt-2.5 space-y-1 rounded-xl bg-[#F4F8F6] p-3 text-xs text-[#2E4350]">
              {liveEnv.multimodal.contextual_insights.map((ins, i) => (
                <li key={i}>• {ins}</li>
              ))}
            </ul>
          )}

          <p className="mt-3 border-t border-[#EFF4F1] pt-2.5 text-[11px] text-[#60747E]">
            {previewMode
              ? 'Sample placeholder values shown strictly for layout preview — not live sensor or weather station readings.'
              : liveEnv?.weather?.available
              ? `Source: ${liveEnv.weather.source} • Location: ${liveEnv.weather.location} • Updated: ${formatRelativeDate(liveEnv.weather.last_updated || '')}`
              : liveEnv?.weather?.error || 'Add a farm location in My Farm to load live Open-Meteo weather data.'}
          </p>
        </section>

        {/* MODULE 1B: Crop Health History Trend Chart (Real analyzed scans + Sample preview) */}
        <section
          className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.05)] sm:p-5"
          aria-label="Crop Health Trends"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#142B3B]">
              {`${I.healthHistory} — ${RANGE_LABELS[range]}`}
            </h2>
            {previewMode ? (
              <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#7A4B11] ring-1 ring-[#EAD08B]">
                Sample Trend
              </span>
            ) : null}
          </div>

          {previewMode ? (
            <SampleHealthChart />
          ) : (() => {
            const pts = liveReports
              .filter((r) => selectedFarmId === 'all' || r.farm_id === selectedFarmId)
              .map((r) => ({
                id: r.id,
                date: formatShortDate(r.created_at),
                score: r.assessment?.health_score,
                ts: new Date(r.created_at).getTime() || 0,
              }))
              .filter((p) => typeof p.score === 'number' && Number.isFinite(p.score))
              .sort((a, b) => a.ts - b.ts);

            if (pts.length === 0) {
              return (
                <div className="rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] px-4 py-8 text-center">
                  <p className="text-sm font-semibold text-[#172B3A]">
                    No health trend data recorded yet
                  </p>
                  <p className="mx-auto mt-1 max-w-md text-xs text-[#5D727D]">
                    Historical crop health curves populate automatically from your saved AI scan assessments.
                  </p>
                </div>
              );
            }

            const w = 640;
            const h = 150;
            const padX = 28;
            const padY = 20;
            const usableW = w - padX * 2;
            const usableH = h - padY * 2;
            const coords = pts.map((p, idx) => ({
              ...p,
              x: pts.length === 1 ? w / 2 : padX + (idx / (pts.length - 1)) * usableW,
              y: padY + (1 - Math.max(0, Math.min(100, Number(p.score))) / 100) * usableH,
            }));
            const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
            const areaPath =
              coords.length > 1
                ? `${linePath} L ${coords[coords.length - 1].x} ${h - padY} L ${coords[0].x} ${h - padY} Z`
                : '';

            return (
              <div className="rounded-xl border border-[#E4EEE8] bg-[#F8FCF9] p-3">
                <svg viewBox={`0 0 ${w} ${h}`} className="h-40 w-full" role="img" aria-label="Real crop health history chart">
                  {[0, 50, 100].map((tick) => {
                    const y = padY + (1 - tick / 100) * usableH;
                    return (
                      <g key={tick}>
                        <line x1={padX} y1={y} x2={w - padX} y2={y} stroke="#DCE7E0" strokeDasharray="4 4" />
                        <text x={padX - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#647882">
                          {tick}%
                        </text>
                      </g>
                    );
                  })}
                  {areaPath && <path d={areaPath} fill="#176B45" fillOpacity="0.12" />}
                  {coords.length > 1 && <path d={linePath} fill="none" stroke="#176B45" strokeWidth="2.5" />}
                  {coords.map((c) => (
                    <g key={c.id}>
                      <circle cx={c.x} cy={c.y} r="4.5" fill="#176B45" stroke="#ffffff" strokeWidth="2" />
                      <text x={c.x} y={Math.max(12, c.y - 9)} textAnchor="middle" fontSize="10" fontWeight="700" fill="#142B3B">
                        {Math.round(Number(c.score))}%
                      </text>
                      <text x={c.x} y={h - 4} textAnchor="middle" fontSize="9.5" fill="#5B707A">
                        {c.date}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
            );
          })()}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFF4F1] pt-2.5 text-xs text-[#526471]">
            <span>
              {fieldStats.crops.length > 0
                ? fieldStats.crops
                    .map(
                      ([crop, info]) =>
                        `${crop}: ${info.fields} ${info.fields === 1 ? 'Field' : 'Fields'}${
                          info.acres > 0 ? ` (${formatArea(info.acres, prefs.areaUnit)})` : ''
                        }`
                    )
                    .join(' • ')
                : `Total Area: ${formatArea(fieldStats.totalAcres, prefs.areaUnit)}`}
            </span>
            <span className="font-semibold text-[#172B3A]">
              {fieldStats.totalFields === 0
                ? 'No fields added'
                : `${fieldStats.healthy} Healthy • ${fieldStats.attention} Needs Attention`}
            </span>
          </div>
        </section>

        {/* MODULE 3: Risk Intelligence — 10-Segment Meters mirroring reference */}
        <section
          className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.05)] sm:p-5"
          aria-label="Risk Intelligence"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#142B3B]">
              <ShieldAlert className="h-5 w-5 text-[#176B45]" />
              {`${I.riskTitle} • ${RANGE_LABELS[range]}`}
            </h2>
            {previewMode && (
              <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#7A4B11] ring-1 ring-[#EAD08B]">
                Sample
              </span>
            )}
          </div>

          {(() => {
            const ri = liveEnv?.multimodal?.risk_indicators ?? {};
            const riskMeta = (key: string, sampleFilled: number) => {
              if (previewMode) return { filled: sampleFilled, tone: (sampleFilled >= 5 ? 'amber' : 'green') as 'green' | 'amber' | 'neutral', pill: I.samplePreview };
              const entry = ri[key];
              if (!entry?.level) return { filled: 0, tone: 'neutral' as const, pill: I.notAssessed };
              const lv = entry.level.toLowerCase();
              if (lv.includes('high') || lv.includes('elevated')) return { filled: 7, tone: 'amber' as const, pill: entry.level };
              if (lv.includes('mod')) return { filled: 4, tone: 'amber' as const, pill: entry.level };
              if (lv.includes('low') || lv.includes('min')) return { filled: 2, tone: 'green' as const, pill: entry.level };
              return { filled: 0, tone: 'neutral' as const, pill: entry.level };
            };
            const mDisease = riskMeta('disease_risk', 2);
            const mPest = riskMeta('pest_risk', 1);
            const mWater = riskMeta('moisture_stress', 2);
            const mAnom = riskMeta('field_anomalies', 6);
            return (
              <div className="grid gap-3.5 sm:grid-cols-2 sm:gap-5">
                <RiskMeter label={I.diseaseRisk} filled={mDisease.filled} tone={mDisease.tone} pill={mDisease.pill} />
                <RiskMeter label={I.pestRisk} filled={mPest.filled} tone={mPest.tone} pill={mPest.pill} />
                <RiskMeter label={I.waterStress} filled={mWater.filled} tone={mWater.tone} pill={mWater.pill} />
                <RiskMeter label={I.anomalies} filled={mAnom.filled} tone={mAnom.tone} pill={mAnom.pill} />
              </div>
            );
          })()}

          {!previewMode && (
            <p className="mt-3 border-t border-[#EFF4F1] pt-2.5 text-[11px] text-[#60747E]">
              {liveEnv?.multimodal?.disclaimer || 'Risk indicators update automatically from your saved crop scans, weather, and soil records.'}
            </p>
          )}
        </section>

        {/* MODULE 4: Explainable AI */}
        <section
          className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.05)] sm:p-5"
          aria-label="Explainable AI"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#142B3B]">
              <Sparkles className="h-5 w-5 text-[#176B45]" />
              {I.explainableAi}
            </h2>
            {previewMode && (
              <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#7A4B11] ring-1 ring-[#EAD08B]">
                Sample Layout
              </span>
            )}
          </div>

          {previewMode ? (
            <div className="grid gap-4 sm:grid-cols-12 sm:items-center">
              <div className="relative overflow-hidden rounded-xl ring-1 ring-[#DCE7E0] sm:col-span-5">
                <img
                  src={activityLeafImg}
                  alt="Sample preview leaf visual"
                  className="h-36 w-full object-cover"
                />
                <span
                  className="pointer-events-none absolute left-[28%] top-[22%] h-[46%] w-[44%] rounded-lg border-2 border-[#6ED65B] bg-[#6ED65B]/15 shadow-sm"
                  aria-hidden="true"
                />
                <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                  Sample visual region
                </span>
              </div>

              <div className="space-y-3 sm:col-span-7">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-[#DCE7E0] bg-[#F7FBF8] p-2.5">
                    <p className="text-[11px] font-medium text-[#5B707A]">Confidence Score</p>
                    <p className="mt-0.5 text-sm font-bold text-[#142B3B]">Sample</p>
                  </div>
                  <div className="rounded-xl border border-[#DCE7E0] bg-[#F7FBF8] p-2.5">
                    <p className="text-[11px] font-medium text-[#5B707A]">Uncertainty Range</p>
                    <p className="mt-0.5 text-sm font-bold text-[#142B3B]">Sample</p>
                  </div>
                </div>
                <p className="rounded-xl border border-[#E7D4A3] bg-[#FFF8E6] p-3 text-xs leading-relaxed text-[#6E4713]">
                  <strong>Explanation Preview:</strong> Sign in and analyze a real crop scan to see visual evidence regions, confidence, uncertainty, and evidence-based reasoning here.
                </p>
              </div>
            </div>
          ) : (() => {
            const scopedReports = liveReports.filter(
              (r) => selectedFarmId === 'all' || r.farm_id === selectedFarmId
            );
            // Strictly exclude unconfirmed / heuristic-only screenings from verified Explainable AI
            const verifiedReports = scopedReports.filter((r) => {
              const a = r.assessment;
              if (!a || r.status !== 'completed') return false;
              const isHeuristic = a.detection_source === 'heuristic_visual_screening';
              return a.crop_confirmed === true && !isHeuristic;
            });
            const unverifiedCount = scopedReports.length - verifiedReports.length;
            const latestRep =
              verifiedReports.find((r) => r.scan_id === selectedExplainScanId) ?? verifiedReports[0];
            const assess = latestRep?.assessment;
            if (!latestRep) {
              return (
                <div className="flex flex-col items-center rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] px-4 py-7 text-center">
                  <Eye className="h-7 w-7 text-[#5B856E]" />
                  <p className="mt-2 text-sm font-semibold text-[#172B3A]">
                    No verified AI assessment available yet.
                  </p>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#5D727D]">
                    {unverifiedCount > 0
                      ? `${unverifiedCount} unconfirmed/heuristic screening record${unverifiedCount === 1 ? '' : 's'} exist in your history, but they were not confirmed as a verified crop/disease diagnosis and are excluded from Explainable AI findings and treatment recommendations.`
                      : 'Upload a clear crop photo and complete a verified AI scan to view actual visual evidence, model findings, confidence, limitations, and reasoning here.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('/scan')}
                    className="mt-3.5 inline-flex items-center gap-1.5 rounded-full bg-[#176B45] px-4 py-2 text-xs font-semibold text-white hover:bg-[#125637]"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    Go to Scan Your Crop
                  </button>
                </div>
              );
            }
            const linkedScan = workspace.scans.find((s) => s.id === latestRep.scan_id);
            const realEvidenceUrl =
              assess?.visual_evidence?.detection_overlay_uri ||
              assess?.visual_evidence?.original_oriented_uri ||
              linkedScan?.previewDataUrl ||
              null;
            const confVal =
              typeof latestRep.confidence === 'number'
                ? latestRep.confidence
                : typeof assess?.confidence === 'number'
                ? assess.confidence
                : null;
            const conf = confVal !== null ? `${Math.round(confVal <= 1 ? confVal * 100 : confVal)}%` : 'Unconfirmed';
            const stress =
              typeof assess?.stress_assessment?.affected_percentage === 'number'
                ? `${assess.stress_assessment.affected_percentage.toFixed(1)}%`
                : typeof assess?.stress_percentage === 'number'
                ? `${assess.stress_percentage.toFixed(1)}%`
                : '—';
            const geminiSummary = assess?.gemini_explanation?.summary;
            const explanationText =
              geminiSummary ||
              assess?.explanation ||
              latestRep.summary ||
              'Open the full report to inspect visual findings and evidence.';
            const recs: string[] = Array.isArray(latestRep.recommendations)
              ? latestRep.recommendations.slice(0, 2)
              : [];
            const limitations: string[] = Array.isArray(assess?.limitations)
              ? assess.limitations.slice(0, 2)
              : [];

            return (
              <div className="space-y-3">
                {/* Verified report selector + explicit source attribution */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {verifiedReports.length > 1 ? (
                    <select
                      value={latestRep.scan_id}
                      onChange={(e) => setSelectedExplainScanId(e.target.value)}
                      aria-label="Select verified assessment to explain"
                      className="max-w-xs rounded-lg border border-[#D4E2DA] bg-[#F8FBF9] px-2.5 py-1.5 text-xs font-medium text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
                    >
                      {verifiedReports.map((r) => (
                        <option key={r.id} value={r.scan_id}>
                          {formatShortDate(r.created_at)} • {r.assessment?.condition || r.assessment?.health_status || r.status}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-[11px] font-medium text-[#5B707A]">
                      {formatShortDate(latestRep.created_at)} • Scan {latestRep.scan_id.slice(0, 12)}
                    </span>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-[#E8F6EE] px-2 py-0.5 text-[10px] font-semibold text-[#176B45]">
                      CV: {assess?.detection_source || 'verified'}
                    </span>
                    {geminiSummary && (
                      <span className="rounded-full bg-[#EEF3F8] px-2 py-0.5 text-[10px] font-semibold text-[#3C5873]">
                        AI Reasoning
                      </span>
                    )}
                    {liveEnv?.weather?.available && (
                      <span className="rounded-full bg-[#FFF5DA] px-2 py-0.5 text-[10px] font-semibold text-[#7A4B11]">
                        Weather Context
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-12 sm:items-start">
                  <div className="overflow-hidden rounded-xl border border-[#DCE7E0] bg-[#14231C] sm:col-span-5">
                    {realEvidenceUrl ? (
                      <img
                        src={realEvidenceUrl}
                        alt="Uploaded crop visual evidence"
                        className="h-44 w-full object-contain"
                      />
                    ) : (
                      <div className="flex h-44 flex-col items-center justify-center px-3 text-center text-xs text-[#DCE7E0]">
                        <Camera className="mb-1.5 h-6 w-6 opacity-70" />
                        <span>No uploaded image evidence attached to this report.</span>
                      </div>
                    )}
                  </div>
                  <div className="space-y-2.5 sm:col-span-7">
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-xl border border-[#DCE7E0] bg-[#F7FBF8] p-2.5">
                        <p className="text-[10px] font-medium text-[#5B707A]">Condition</p>
                        <p className="mt-0.5 truncate text-xs font-bold text-[#142B3B]">
                          {assess?.condition || assess?.health_status || latestRep.status}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#DCE7E0] bg-[#F7FBF8] p-2.5">
                        <p className="text-[10px] font-medium text-[#5B707A]">Confidence</p>
                        <p className="mt-0.5 text-xs font-bold text-[#142B3B]">{conf}</p>
                      </div>
                      <div className="rounded-xl border border-[#DCE7E0] bg-[#F7FBF8] p-2.5">
                        <p className="text-[10px] font-medium text-[#5B707A]">Visible Stress</p>
                        <p className="mt-0.5 text-xs font-bold text-[#142B3B]">{stress}</p>
                      </div>
                    </div>
                    <p className="rounded-xl border border-[#DCE7E0] bg-[#F8FCF9] p-3 text-xs leading-relaxed text-[#2C424E]">
                      {explanationText}
                    </p>
                    {recs.length > 0 && (
                      <ul className="space-y-1 text-xs text-[#2C424E]">
                        {recs.map((r, i) => (
                          <li key={i}>• {r}</li>
                        ))}
                      </ul>
                    )}
                    {limitations.length > 0 && (
                      <p className="rounded-lg bg-[#FFF8E6] px-2.5 py-1.5 text-[11px] text-[#6E4713]">
                        <strong>Uncertainty / Limitations:</strong> {limitations.join(' ')}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate(`/reports/${encodeURIComponent(latestRep.scan_id)}`)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#176B45] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#125637]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Open Full Crop Health Report
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </section>

        {/* REPORTS SECTION mirroring reference */}
        <section
          className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.05)] sm:p-5"
          aria-label="Recent Reports"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-[#176B45]" />
              <h2 className="text-base font-bold text-[#142B3B]">
                {I.recentReports}
              </h2>
              {previewMode && (
                <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#7A4B11] ring-1 ring-[#EAD08B]">
                  Sample
                </span>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-medium text-[#60747E]">
                {filteredReports.length} record{filteredReports.length === 1 ? '' : 's'}
              </span>
              <Link
                to={previewMode ? '/reports?preview=1' : '/reports'}
                className="inline-flex items-center gap-1 rounded-full bg-[#E8F6EE] px-3 py-1 text-xs font-semibold text-[#176B45] transition hover:bg-[#D4EEDF]"
              >
                Reports
              </Link>
            </div>
          </div>

          {dataLoading ? (
            <p className="py-5 text-center text-xs text-[#60747E]">Loading reports…</p>
          ) : filteredReports.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] px-4 py-6 text-center">
              <p className="text-sm font-semibold text-[#172B3A]">
                No reports match the current filters
              </p>
              <p className="mx-auto mt-1 max-w-sm text-xs text-[#5D727D]">
                Saved crop scans appear here as report entries. Full PDF reports will be generated once the backend reporting service is enabled.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Bulk Selection Toolbar */}
              {(() => {
                const visibleIds = filteredReports.map((s) => s.id);
                const visibleSet = new Set(visibleIds);
                const selCount = Array.from(selectedReportIds).filter((id) => visibleSet.has(id)).length;
                const allSel = visibleIds.length > 0 && selCount === visibleIds.length;
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-[#F7FBF8] px-3.5 py-2">
                    <div className="flex items-center gap-2.5">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#142B3B]">
                        <input
                          type="checkbox"
                          checked={allSel}
                          onChange={() =>
                            setSelectedReportIds(allSel ? new Set() : new Set(visibleIds))
                          }
                          className="h-4 w-4 rounded border-[#B7CCC0] accent-[#176B45]"
                          aria-label="Select all visible reports"
                        />
                        <span>Select All ({visibleIds.length})</span>
                      </label>
                      {selCount > 0 && (
                        <span className="rounded-full bg-[#E6F4EC] px-2.5 py-0.5 text-[11px] font-semibold text-[#176B45]">
                          {selCount} selected
                        </span>
                      )}
                    </div>
                    {selCount > 0 && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedReportIds(new Set())}
                          className="rounded-lg border border-[#D4E2DA] bg-white px-2.5 py-1 text-xs font-semibold text-[#384D59] transition hover:bg-[#F2F7F4]"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          onClick={() => setBulkDeleteOpen(true)}
                          className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white transition hover:bg-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Delete Selected ({selCount})
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {filteredReports.map((scan) => (
                <article
                  key={scan.id}
                  className={`flex flex-col gap-3 rounded-xl border bg-[#FAFCFB] p-3 transition sm:flex-row sm:items-center ${
                    selectedReportIds.has(scan.id)
                      ? 'border-[#176B45] ring-1 ring-[#176B45]/25'
                      : 'border-[#DCE7E0]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedReportIds.has(scan.id)}
                    onChange={() => toggleReportSelect(scan.id)}
                    className="h-4 w-4 shrink-0 cursor-pointer self-start rounded border-[#B7CCC0] accent-[#176B45] sm:self-center"
                    aria-label={`Select report ${scan.id}`}
                  />
                  {scan.previewDataUrl ? (
                    <img
                      src={scan.previewDataUrl}
                      alt=""
                      className="h-24 w-full shrink-0 rounded-lg object-cover ring-1 ring-[#DCE7E0] sm:h-20 sm:w-28"
                    />
                  ) : (
                    <div className="flex h-20 w-full shrink-0 items-center justify-center rounded-lg bg-[#EDF6F0] text-[#176B45] sm:w-28">
                      <FileText className="h-6 w-6" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-[#142B3B]">
                          {getFarmFieldText(scan)}
                          {scan.cropType ? ` • ${scan.cropType}` : ''}
                          {scan.growthStage ? ` • ${scan.growthStage}` : ''}
                        </h3>
                        <p className="text-[11px] text-[#5B707A]">
                          ID: {scan.id.slice(0, 14)} • {formatRelativeDate(scan.createdAt)} •{' '}
                          {METHOD_LABELS[scan.method]}
                        </p>
                      </div>
                      {scan.status === 'sample_preview' ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FFF3D1] px-2.5 py-0.5 text-[11px] font-semibold text-[#7A4B11]">
                          Sample Preview
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(scan)}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600 transition hover:bg-red-100 hover:text-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                          aria-label="Delete report"
                          title="Delete report"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            previewMode
                              ? `/reports/${encodeURIComponent(scan.id)}?preview=1`
                              : `/reports/${encodeURIComponent(scan.id)}`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#176B45] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#125637]"
                      >
                        View Report
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (previewMode) {
                            setInfoModal({
                              title: 'Preview Mode',
                              body: 'Sign in and analyze a real crop scan to download generated PDF reports.',
                            });
                            return;
                          }
                          const token = await getAccessToken();
                          if (!token) {
                            setToastMessage('Please sign in to download PDF reports.');
                            return;
                          }
                          setToastMessage('Generating PDF report…');
                          try {
                            const langParam = locale === 'hi' || locale === 'mr' ? locale : 'en';
                            const res = await fetch(
                              `${API_BASE_URL}/api/v1/reports/${encodeURIComponent(scan.id)}/download?lang=${langParam}`,
                              { headers: { Authorization: `Bearer ${token}` } }
                            );
                            if (!res.ok) {
                              const errTxt = await res.text().catch(() => '');
                              setToastMessage(`PDF failed (${res.status}): ${errTxt.slice(0, 120)}`);
                              return;
                            }
                            const blob = await res.blob();
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `AgriVision_Report_${scan.id.slice(0, 10)}.pdf`;
                            document.body.appendChild(a);
                            a.click();
                            a.remove();
                            URL.revokeObjectURL(url);
                            setToastMessage('PDF report downloaded.');
                          } catch (err) {
                            setToastMessage(`PDF download error: ${String(err)}`);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#CADBD1] bg-white px-3 py-1.5 text-xs font-semibold text-[#172B3A] hover:border-[#176B45] hover:text-[#176B45]"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        Download PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => handleShareReport(scan)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#CADBD1] bg-white px-3 py-1.5 text-xs font-semibold text-[#172B3A] hover:border-[#176B45] hover:text-[#176B45]"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        Share
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Bottom Attention Strip mirroring reference */}
        {fieldStats.attentionField && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#F0D589] bg-[#FFF5DA] px-4 py-3 text-xs text-[#6E4713]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D99016]" />
            <span>
              <strong>Attention{previewMode ? ' (Sample)' : ''}:</strong>{' '}
              {fieldStats.attentionField.name} is marked as needing attention. Routine field observation is recommended.
            </span>
          </div>
        )}
      </main>

      {/* Report Detail Modal */}
      {reportPreview && (
        <Modal
          title="Scan Report Details"
          badge={reportPreview.isSample ? 'Sample' : undefined}
          onClose={() => setReportPreview(null)}
          closeLabel={t.close}
          maxWidthClass="max-w-md"
        >
          <div className="space-y-2.5 text-xs text-[#384D59]">
            <p>
              <strong className="text-[#142B3B]">Record ID:</strong> {reportPreview.id}
            </p>
            <p>
              <strong className="text-[#142B3B]">Farm / Field:</strong>{' '}
              {getFarmFieldText(reportPreview)}
            </p>
            <p>
              <strong className="text-[#142B3B]">Date:</strong>{' '}
              {formatShortDate(reportPreview.createdAt)}
            </p>
            <p>
              <strong className="text-[#142B3B]">Method:</strong>{' '}
              {METHOD_LABELS[reportPreview.method]} ({reportPreview.mediaCount} file
              {reportPreview.mediaCount === 1 ? '' : 's'})
            </p>
            <p>
              <strong className="text-[#142B3B]">Crop / Stage:</strong>{' '}
              {reportPreview.cropType || 'Unspecified'} /{' '}
              {reportPreview.growthStage || 'Unspecified'}
            </p>
            {reportPreview.note && (
              <p>
                <strong className="text-[#142B3B]">Observation Note:</strong>{' '}
                {reportPreview.note}
              </p>
            )}
            <div className="mt-2 rounded-xl border border-[#E7D4A3] bg-[#FFF8E6] p-3 text-[#6E4713]">
              <p className="inline-flex items-center gap-1.5 font-semibold">
                <HelpCircle className="h-3.5 w-3.5" />
                Assessment Status
              </p>
              <p className="mt-1 leading-relaxed">
                AI assessment and downloadable PDF generation are not configured yet. No disease or health score has been fabricated.
              </p>
            </div>
          </div>
        </Modal>
      )}

      {/* Soil Data Entry Modal */}
      {soilModalOpen && (
        <Modal
          title="Add Soil Record"
          onClose={() => setSoilModalOpen(false)}
          maxWidthClass="max-w-md"
          hideFooterButton
        >
          <form onSubmit={handleSaveSoil} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="mb-1 block font-semibold text-[#2E4350]">Data Source</span>
                <select
                  value={soilForm.source_type}
                  onChange={(e) => setSoilForm((p) => ({ ...p, source_type: e.target.value }))}
                  className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2.5 py-2"
                >
                  <option value="farmer_entered">Farmer Entered</option>
                  <option value="lab_report">Lab Report</option>
                  <option value="measured">Sensor Measured</option>
                  <option value="estimated">Estimated</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-[#2E4350]">Soil Type</span>
                <input
                  type="text"
                  value={soilForm.soil_type}
                  onChange={(e) => setSoilForm((p) => ({ ...p, soil_type: e.target.value }))}
                  placeholder="Loamy, Clay, etc."
                  className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2.5 py-2"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="mb-1 block font-semibold text-[#2E4350]">Moisture (%)</span>
                <input type="number" step="0.1" min="0" max="100" value={soilForm.moisture_percent} onChange={(e) => setSoilForm((p) => ({ ...p, moisture_percent: e.target.value }))} className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2.5 py-2" />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-[#2E4350]">Soil pH</span>
                <input type="number" step="0.1" min="0" max="14" value={soilForm.ph} onChange={(e) => setSoilForm((p) => ({ ...p, ph: e.target.value }))} className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2.5 py-2" />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="mb-1 block font-semibold text-[#2E4350]">N (kg/ha)</span>
                <input type="number" step="0.1" min="0" value={soilForm.nitrogen_kg_ha} onChange={(e) => setSoilForm((p) => ({ ...p, nitrogen_kg_ha: e.target.value }))} className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2 py-2" />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-[#2E4350]">P (kg/ha)</span>
                <input type="number" step="0.1" min="0" value={soilForm.phosphorus_kg_ha} onChange={(e) => setSoilForm((p) => ({ ...p, phosphorus_kg_ha: e.target.value }))} className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2 py-2" />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-[#2E4350]">K (kg/ha)</span>
                <input type="number" step="0.1" min="0" value={soilForm.potassium_kg_ha} onChange={(e) => setSoilForm((p) => ({ ...p, potassium_kg_ha: e.target.value }))} className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2 py-2" />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block font-semibold text-[#2E4350]">Notes (Optional)</span>
              <textarea rows={2} value={soilForm.notes} onChange={(e) => setSoilForm((p) => ({ ...p, notes: e.target.value }))} className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2.5 py-2" />
            </label>
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setSoilModalOpen(false)} className="flex-1 rounded-xl border border-[#DCE7E0] py-2 font-semibold text-[#172B3A]">Cancel</button>
              <button type="submit" disabled={savingSoil} className="flex-1 rounded-xl bg-[#176B45] py-2 font-semibold text-white hover:bg-[#125637] disabled:opacity-60">{savingSoil ? 'Saving…' : 'Save Soil Record'}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Generic Info Modal */}
      {infoModal && (
        <Modal
          title={infoModal.title}
          onClose={() => setInfoModal(null)}
          closeLabel={t.close}
        >
          <p className="text-sm leading-relaxed text-[#425763]">{infoModal.body}</p>
        </Modal>
      )}
      {deleteTarget && (
        <Modal
          title="Delete Report"
          onClose={() => {
            if (!deletingReport) setDeleteTarget(null);
          }}
          maxWidthClass="max-w-sm"
          hideFooterButton
        >
          <p className="text-sm leading-relaxed text-[#425763]">
            Are you sure you want to permanently delete this report (ID: {deleteTarget.id.slice(0, 14)})? This action cannot be undone.
          </p>
          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={deletingReport}
              onClick={() => setDeleteTarget(null)}
              className="rounded-lg border border-[#D4E2DA] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#384D59] transition hover:bg-[#F2F7F4] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deletingReport}
              onClick={() => void handleDeleteReport()}
              className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
            >
              {deletingReport ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </Modal>
      )}
      {bulkDeleteOpen && (() => {
        const visibleSet = new Set(filteredReports.map((s) => s.id));
        const selCount = Array.from(selectedReportIds).filter((id) => visibleSet.has(id)).length;
        return (
          <Modal
            title="Delete Selected Reports"
            onClose={() => {
              if (!bulkDeleting) setBulkDeleteOpen(false);
            }}
            maxWidthClass="max-w-sm"
            hideFooterButton
          >
            <p className="text-sm leading-relaxed text-[#425763]">
              Are you sure you want to permanently delete{' '}
              <strong className="text-[#142B3B]">
                {selCount} {selCount === 1 ? 'selected report' : 'selected reports'}
              </strong>
              ? This action cannot be undone.
            </p>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setBulkDeleteOpen(false)}
                className="rounded-lg border border-[#D4E2DA] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#384D59] transition hover:bg-[#F2F7F4] disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => void handleBulkDeleteReports()}
                className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
              >
                {bulkDeleting ? 'Deleting…' : `Delete (${selCount})`}
              </button>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}

function GaugeCard({
  label,
  value,
  status,
  percent,
  color,
  icon,
}: {
  label: string;
  value: string;
  status: string;
  percent: number;
  color: string;
  icon: React.ReactNode;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const arcLength = 125.66; // half circle radius 40
  const dashOffset = arcLength * (1 - clamped / 100);

  return (
    <div className="flex flex-col items-center rounded-xl border border-[#EBF2EE] bg-[#FAFCFB] px-2 py-3 text-center">
      <div className="relative h-[68px] w-[112px]">
        <svg viewBox="0 0 100 58" className="h-full w-full" aria-hidden="true">
          <path
            d="M 10 50 A 40 40 0 0 1 90 50"
            fill="none"
            stroke="#DCE7E0"
            strokeWidth="8"
            strokeLinecap="round"
          />
          {clamped > 0 && (
            <path
              d="M 10 50 A 40 40 0 0 1 90 50"
              fill="none"
              stroke={color}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={arcLength}
              strokeDashoffset={dashOffset}
            />
          )}
        </svg>
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center">
          <span className="mb-0.5">{icon}</span>
          <span className="text-lg font-extrabold leading-none text-[#142B3B]">
            {value}
          </span>
        </div>
      </div>
      <p className="mt-1.5 text-xs font-semibold text-[#2E4350]">{label}</p>
      <p
        className="text-[10px] font-semibold"
        style={{ color: clamped > 0 ? color : '#738690' }}
      >
        {status}
      </p>
    </div>
  );
}

function RiskMeter({
  label,
  filled,
  tone,
  pill,
}: {
  label: string;
  filled: number;
  tone: 'green' | 'amber' | 'neutral';
  pill: string;
}) {
  const activeColor =
    tone === 'green'
      ? 'bg-[#2D8A5E]'
      : tone === 'amber'
      ? 'bg-[#F0A526]'
      : 'bg-[#C4D1C9]';

  const pillClass =
    tone === 'green'
      ? 'bg-[#E3F5E9] text-[#176B45]'
      : tone === 'amber'
      ? 'bg-[#FFF2CC] text-[#7A4B11]'
      : 'bg-[#EEF3F1] text-[#5D727D]';

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-bold text-[#142B3B]">{label}</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1" aria-hidden="true">
          {Array.from({ length: 10 }).map((_, idx) => (
            <span
              key={idx}
              className={`h-2.5 w-2.5 rounded-[2px] ${
                idx < filled ? activeColor : 'bg-[#EDF2EF] ring-1 ring-[#D4E2DA]'
              }`}
            />
          ))}
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${pillClass}`}>
          {pill}
        </span>
      </div>
    </div>
  );
}

/**
 * Sample SVG dual-series health chart rendered ONLY in Preview Mode.
 */
function SampleHealthChart() {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-end gap-4 text-[11px] font-medium text-[#4C626D]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#46B357]" />
          Sample Series A
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#2C957B]" />
          Sample Series B
        </span>
      </div>
      <div className="relative overflow-hidden rounded-xl bg-[#FAFCFB] p-2 ring-1 ring-[#EBF2EE]">
        <svg viewBox="0 0 640 165" className="h-40 w-full sm:h-48" aria-hidden="true">
          <defs>
            <linearGradient id="areaA" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#46B357" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#46B357" stopOpacity="0.02" />
            </linearGradient>
            <linearGradient id="areaB" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2C957B" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#2C957B" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {[22, 55, 88, 121, 148].map((y) => (
            <line key={y} x1="28" y1={y} x2="628" y2={y} stroke="#E5EEE9" strokeWidth="1" />
          ))}
          <path
            d="M28 74 C120 46 210 38 290 68 C370 98 440 42 528 38 C572 36 604 40 628 42 L628 148 L28 148 Z"
            fill="url(#areaA)"
          />
          <path
            d="M28 118 C120 100 210 88 290 108 C370 124 440 64 528 56 C572 52 604 54 628 56 L628 148 L28 148 Z"
            fill="url(#areaB)"
          />
          <path
            d="M28 74 C120 46 210 38 290 68 C370 98 440 42 528 38 C572 36 604 40 628 42"
            fill="none"
            stroke="#46B357"
            strokeWidth="2.8"
          />
          <path
            d="M28 118 C120 100 210 88 290 108 C370 124 440 64 528 56 C572 52 604 54 628 56"
            fill="none"
            stroke="#2C957B"
            strokeWidth="2.6"
          />
          <line x1="528" y1="22" x2="528" y2="148" stroke="#9AC9AE" strokeDasharray="4 4" />
          <circle cx="528" cy="38" r="5.5" fill="#2D8A5E" stroke="#FFFFFF" strokeWidth="2.5" />
          <g fill="#647882" fontSize="11">
            <text x="28" y="162">Start</text>
            <text x="510" y="162">Sample</text>
            <text x="598" y="162">End</text>
          </g>
        </svg>
        <div className="pointer-events-none absolute right-2 top-2 rounded-xl border border-[#CBE4D4] bg-white/95 px-2.5 py-1 text-center shadow-sm sm:right-10 sm:top-10 sm:px-3 sm:py-1.5">
          <p className="inline-flex items-center gap-1 text-xs font-bold text-[#142B3B]">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#2D8A5E]" />
            Sample Layout
          </p>
          <p className="text-[10px] text-[#5B707A]">Not live AI data</p>
        </div>
      </div>
    </div>
  );
}
