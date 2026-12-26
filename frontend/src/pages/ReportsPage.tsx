import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Camera,
  ChevronRight,
  FileText,
  Info,
  Search,
  SlidersHorizontal,
  Trash2,
  Video,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { TRANSLATIONS } from '../lib/i18n';
import { REPORTS_PAGE_TEXT, pickLocale } from '../lib/uiText';
import { API_BASE_URL, getAccessToken } from '../lib/api';
import {
  formatRelativeDate,
  getCachedWorkspaceData,
  getScanFarmAssociations,
  invalidateWorkspaceCache,
  loadWorkspaceData,
  type AgriVisionWorkspaceData,
  type ScanMethod,
  type ScanRecord,
} from '../lib/farmData';
import { AppNavigation, type NavItemId } from '../components/BottomNav';
import { Modal } from '../components/Modal';
import agriLogo from '../assets/agrivision-logo.png';

type SortOption = 'newest' | 'oldest' | 'crop';
type StatusFilter = 'all' | 'pending_backend' | 'sample_preview';

const METHOD_LABELS: Record<ScanMethod, string> = {
  single: 'Single Image',
  multiple: 'Multiple Images',
  live: 'Live Scan',
  video: 'Video Analysis',
};

export function ReportsPage() {
  const { user, session, loading, locale } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const t = TRANSLATIONS[locale];
  const RP = pickLocale(REPORTS_PAGE_TEXT as any, locale) as NonNullable<typeof REPORTS_PAGE_TEXT.en>;

  const previewMode = searchParams.get('preview') === '1';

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

  const [query, setQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [farmFilter, setFarmFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState<'all' | ScanMethod>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [deleteTarget, setDeleteTarget] = useState<ScanRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(id);
  }, [toast]);

  const handleDeleteReport = async () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    if (previewMode) {
      setWorkspace((prev) => ({
        ...prev,
        scans: prev.scans.filter((s) => s.id !== targetId),
      }));
      setDeleteTarget(null);
      setToast('Report removed from preview.');
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      setToast('Please sign in again to delete this report.');
      setDeleteTarget(null);
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/scans/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setToast(`Could not delete report (HTTP ${res.status}).`);
        return;
      }
      setWorkspace((prev) => ({
        ...prev,
        scans: prev.scans.filter((s) => s.id !== targetId),
        reports: prev.reports?.filter((r) => r.scanId !== targetId),
      }));
      setSelectedIds((prev) => {
        if (!prev.has(targetId)) return prev;
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
      invalidateWorkspaceCache(user?.id);
      setDeleteTarget(null);
      setToast('Report deleted.');
    } catch {
      setToast('Unable to delete report. Please try again.');
    } finally {
      setDeleting(false);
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

  const getFarmFieldLabel = (scan: ScanRecord) => {
    const labels = getScanFarmAssociations(scan, workspace);
    if (labels.length === 0) return RP.unlinked;
    return labels.join(', ');
  };

  const summary = useMemo(() => {
    const total = workspace.scans.length;
    const pending = workspace.scans.filter((s) => s.status === 'pending_backend').length;
    const sample = workspace.scans.filter((s) => s.status === 'sample_preview').length;
    const linked = workspace.scans.filter(
      (s) => getScanFarmAssociations(s, workspace).length > 0
    ).length;
    return { total, pending, sample, linked };
  }, [workspace]);

  const filteredReports = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = workspace.scans.filter((scan) => {
      if (farmFilter !== 'all' && scan.farmId !== farmFilter) return false;
      if (methodFilter !== 'all' && scan.method !== methodFilter) return false;
      if (statusFilter !== 'all' && scan.status !== statusFilter) return false;

      const scanTime = new Date(scan.createdAt).getTime();
      if (dateFrom && scanTime < new Date(dateFrom).getTime()) return false;
      if (dateTo && scanTime > new Date(`${dateTo}T23:59:59`).getTime()) return false;

      if (!q) return true;
      const farmLabel = getFarmFieldLabel(scan).toLowerCase();
      return (
        scan.id.toLowerCase().includes(q) ||
        scan.cropType.toLowerCase().includes(q) ||
        scan.growthStage.toLowerCase().includes(q) ||
        scan.note.toLowerCase().includes(q) ||
        farmLabel.includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') {
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      if (sortBy === 'crop') {
        return (a.cropType || 'zzz').localeCompare(b.cropType || 'zzz');
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [
    workspace.scans,
    workspace.farms,
    query,
    farmFilter,
    methodFilter,
    statusFilter,
    dateFrom,
    dateTo,
    sortBy,
  ]);

  const handleNavSelect = (id: NavItemId) => {
    if (id === 'home') navigate(previewMode ? '/preview' : '/home');
    else if (id === 'scan') navigate(previewMode ? '/scan?preview=1' : '/scan');
    else if (id === 'farm') navigate(previewMode ? '/my-farm?preview=1' : '/my-farm');
    else if (id === 'insights') navigate(previewMode ? '/insights?preview=1' : '/insights');
    else if (id === 'profile') navigate(previewMode ? '/profile?preview=1' : '/profile');
  };

  if (!previewMode && (loading || !session)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F2F7F4]">
        <img src={agriLogo} alt="AgriVision" className="h-10 w-auto opacity-90" />
    </div>
    );
  }

  const visibleIds = useMemo(() => filteredReports.map((s) => s.id), [filteredReports]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const selectedVisibleIds = useMemo(
    () => visibleIds.filter((id) => selectedIds.has(id)),
    [visibleIds, selectedIds]
  );

  // Prune selections whenever search/filter hides previously selected items
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const visibleSet = new Set(visibleIds);
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (visibleSet.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [visibleIds]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleIds));
    }
  };

  const handleBulkDelete = async () => {
    const ids = [...selectedVisibleIds];
    if (ids.length === 0) return;

    if (previewMode) {
      const idSet = new Set(ids);
      setWorkspace((prev) => ({
        ...prev,
        scans: prev.scans.filter((s) => !idSet.has(s.id)),
      }));
      setSelectedIds(new Set());
      setBulkDeleteOpen(false);
      setToast(`${ids.length} report(s) removed from preview.`);
      return;
    }

    const token = await getAccessToken();
    if (!token) {
      setToast('Please sign in again to delete reports.');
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
        setSelectedIds((prev) => {
          const next = new Set(prev);
          deleted.forEach((id) => next.delete(id));
          return next;
        });
        invalidateWorkspaceCache(user?.id);
      }

      setBulkDeleteOpen(false);
      if (failedCount > 0) {
        setToast(`Deleted ${deleted.length} report(s); ${failedCount} failed.`);
      } else {
        setToast(`Deleted ${deleted.length} ${deleted.length === 1 ? 'report' : 'reports'}.`);
      }
    } finally {
      setBulkDeleting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F7F4] lg:pl-64">
      <AppNavigation active="insights" onSelect={handleNavSelect} t={t} />

      <header className="sticky top-0 z-30 border-b border-[#E6EFEA] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-3.5 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigate(previewMode ? '/insights?preview=1' : '/insights')}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#DCE7E0] bg-white text-[#172B3A] shadow-2xs transition hover:bg-[#F2F7F4]"
            aria-label="Back to Insights"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2.4} />
          </button>

          <div className="flex min-w-0 items-center gap-2">
            <img
              src={agriLogo}
              alt="AgriVision"
              className="h-7 w-auto max-w-[120px] object-contain lg:hidden"
            />
            <span className="truncate text-sm font-bold text-[#142B3B] sm:text-base">
              Reports
            </span>
            {previewMode && (
              <span className="hidden rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#7A4B11] ring-1 ring-[#EAD08B] sm:inline-flex">
                Sample Preview
              </span>
            )}
    </div>

          <button
            type="button"
            onClick={() => setFiltersOpen((o) => !o)}
            className={`flex h-9 w-9 items-center justify-center rounded-full border bg-white shadow-2xs transition ${
              filtersOpen
                ? 'border-[#176B45] text-[#176B45]'
                : 'border-[#DCE7E0] text-[#172B3A] hover:bg-[#F2F7F4]'
            }`}
            aria-label="Toggle filters"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
    </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-3.5 pb-28 pt-4 sm:space-y-5 sm:px-6 lg:px-8 lg:pb-12">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-[#142B3B] sm:text-3xl">
            Crop Health Reports
          </h1>
          <p className="mt-0.5 text-xs text-[#4C626D] sm:text-sm">
            Review saved scan records, assessments, and report history.
          </p>
    </div>

        {previewMode ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7D4A3] bg-[#FFF8E6] px-3.5 py-2 text-xs text-[#6E4713]">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 shrink-0 text-[#B47A1E]" />
              <span>
                Showing clearly labelled sample report entries for preview only.
              </span>
    </div>
            <Link to="/login" className="font-semibold text-[#176B45] hover:underline">
              Sign In
            </Link>
    </div>
        ) : null}

        {/* Overview Summary */}
        <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
          <StatTile value={String(summary.total)} label={RP.totalReports} />
          <StatTile value={String(summary.linked)} label={RP.linkedToFarms} />
          <StatTile value={String(summary.pending)} label={RP.savedReports} />
          <StatTile value={String(summary.sample)} label={RP.previewSamples} />
        </section>

        {/* Search & Filters */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647882]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={RP.searchPlaceholder}
                className="w-full rounded-xl border border-[#D4E2DA] bg-white py-2.5 pl-10 pr-3.5 text-sm text-[#142B3B] placeholder-[#7C8F98] shadow-2xs focus:border-[#176B45] focus:outline-none focus:ring-2 focus:ring-[#176B45]/20"
              />
    </div>
            <button
              type="button"
              onClick={() => setFiltersOpen((o) => !o)}
              className="inline-flex h-[42px] shrink-0 items-center gap-1.5 rounded-xl border border-[#D4E2DA] bg-white px-3 text-xs font-semibold text-[#172B3A] shadow-2xs hover:border-[#176B45]"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">Filters</span>
            </button>
    </div>

          {filtersOpen && (
            <div className="grid gap-3 rounded-2xl border border-[#DCE7E0] bg-white p-3.5 shadow-2xs sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                  Farm
                </label>
                <select
                  value={farmFilter}
                  onChange={(e) => setFarmFilter(e.target.value)}
                  className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2 py-2 text-xs"
                >
                  <option value="all">All Farms</option>
                  {workspace.farms.map((farm) => (
                    <option key={farm.id} value={farm.id}>
                      {farm.name}
                    </option>
                  ))}
                </select>
    </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                  Method
                </label>
                <select
                  value={methodFilter}
                  onChange={(e) => setMethodFilter(e.target.value as 'all' | ScanMethod)}
                  className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2 py-2 text-xs"
                >
                  <option value="all">All Methods</option>
                  <option value="single">Single Image</option>
                  <option value="multiple">Multiple Images</option>
                  <option value="live">Live Scan</option>
                  <option value="video">Video Analysis</option>
                </select>
    </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                  Status
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                  className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2 py-2 text-xs"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending_backend">Saved Reports</option>
                  <option value="sample_preview">Sample Preview</option>
                </select>
    </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                  From Date
                </label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2 py-1.5 text-xs"
                />
    </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                  To Date
                </label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2 py-1.5 text-xs"
                />
    </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                  Sort By
                </label>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2 py-2 text-xs"
                >
                  <option value="newest">Newest First</option>
                  <option value="oldest">Oldest First</option>
                  <option value="crop">Crop (A–Z)</option>
                </select>
    </div>
    </div>
          )}
    </div>

        {/* Reports List */}
        {dataLoading ? (
          <div className="rounded-2xl border border-[#DCE7E0] bg-white p-8 text-center text-sm text-[#60747E]">
            Loading reports…
    </div>
        ) : workspace.scans.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#C7DBD0] bg-white px-5 py-12 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#EDF6F0] text-[#176B45]">
              <FileText className="h-6 w-6" />
            </span>
            <h2 className="mt-3 text-base font-bold text-[#142B3B]">
              No Reports Yet
            </h2>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[#5D727D]">
              Submit a crop scan from Scan Your Crop to create your first linked report record.
            </p>
            <button
              type="button"
              onClick={() => navigate(previewMode ? '/scan?preview=1' : '/scan')}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#176B45] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#125637]"
            >
              <Camera className="h-4 w-4" />
              Go to Scan Your Crop
            </button>
    </div>
        ) : filteredReports.length === 0 ? (
          <div className="rounded-2xl border border-[#DCE7E0] bg-white px-5 py-8 text-center">
            <p className="text-sm font-semibold text-[#142B3B]">
              No reports match your search or filters.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setFarmFilter('all');
                setMethodFilter('all');
                setStatusFilter('all');
                setDateFrom('');
                setDateTo('');
              }}
              className="mt-2 text-xs font-semibold text-[#176B45] hover:underline"
            >
              Clear filters
            </button>
    </div>
        ) : (
          <div className="space-y-3">
            {/* Bulk Selection Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DCE7E0] bg-white px-4 py-2.5 shadow-[0_2px_10px_rgba(20,56,38,0.03)]">
              <div className="flex items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#142B3B]">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="h-4 w-4 rounded border-[#B7CCC0] accent-[#176B45]"
                    aria-label="Select all visible reports"
                  />
                  <span>Select All ({filteredReports.length})</span>
                </label>
                {selectedVisibleIds.length > 0 && (
                  <span className="rounded-full bg-[#E6F4EC] px-2.5 py-0.5 text-[11px] font-semibold text-[#176B45]">
                    {selectedVisibleIds.length} selected
                  </span>
                )}
              </div>

              {selectedVisibleIds.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="rounded-lg border border-[#D4E2DA] bg-white px-3 py-1.5 text-xs font-semibold text-[#384D59] transition hover:bg-[#F2F7F4]"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkDeleteOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Delete Selected ({selectedVisibleIds.length})
                  </button>
                </div>
              )}
            </div>

            {filteredReports.map((scan) => (
              <article
                key={scan.id}
                className={`flex flex-col gap-3 rounded-2xl border bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.04)] transition sm:flex-row sm:items-center ${
                  selectedIds.has(scan.id)
                    ? 'border-[#176B45] ring-1 ring-[#176B45]/25'
                    : 'border-[#DCE7E0]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={selectedIds.has(scan.id)}
                  onChange={() => toggleSelect(scan.id)}
                  className="h-4 w-4 shrink-0 cursor-pointer self-start rounded border-[#B7CCC0] accent-[#176B45] sm:self-center"
                  aria-label={`Select report ${scan.id}`}
                />
                {scan.previewDataUrl ? (
                  <img
                    src={scan.previewDataUrl}
                    alt=""
                    className="h-24 w-full shrink-0 rounded-xl object-cover ring-1 ring-[#DCE7E0] sm:h-20 sm:w-28"
                  />
                ) : (
                  <div className="flex h-20 w-full shrink-0 items-center justify-center rounded-xl bg-[#EDF6F0] text-[#176B45] ring-1 ring-[#DCE7E0] sm:w-28">
                    {scan.method === 'video' ? (
                      <Video className="h-6 w-6" />
                    ) : (
                      <FileText className="h-6 w-6" />
                    )}
    </div>
                )}

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="truncate text-sm font-bold text-[#142B3B] sm:text-base">
                      {scan.cropType || 'Crop unspecified'}
                      {scan.growthStage ? ` • ${scan.growthStage}` : ''}
                    </h2>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        scan.status === 'sample_preview'
                          ? 'bg-[#FFF3D1] text-[#7A4B11]'
                          : scan.status === 'completed'
                          ? 'bg-[#CCFBF1] text-[#0F766E]'
                          : 'bg-[#E9F1FA] text-[#28517A]'
                      }`}
                    >
                      {scan.status === 'sample_preview'
                        ? RP.sampleBadge
                        : scan.status === 'completed'
                        ? 'Completed'
                        : RP.savedBadge}
                    </span>
    </div>

                  <p className="truncate text-xs font-medium text-[#425763]">
                    {getFarmFieldLabel(scan)} • {METHOD_LABELS[scan.method]}
                  </p>
                  <p className="text-[11px] text-[#6C808A]">
                    {formatRelativeDate(scan.createdAt)} • ID: {scan.id}
                  </p>
    </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        previewMode
                          ? `/reports/${encodeURIComponent(scan.id)}?preview=1`
                          : `/reports/${encodeURIComponent(scan.id)}`
                      )
                    }
                    className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl bg-[#176B45] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#125637]"
                  >
                    View Report
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(scan)}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600 transition hover:bg-red-100 hover:text-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                    aria-label="Delete report"
                    title="Delete report"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
    </div>
              </article>
            ))}
    </div>
        )}
      </main>

      {toast && (
        <div
          className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#142B3B] px-4 py-2 text-xs font-semibold text-white shadow-lg lg:bottom-6"
          role="status"
        >
          {toast}
    </div>
      )}

      {deleteTarget && (
        <Modal
          title="Delete Report"
          onClose={() => {
            if (!deleting) setDeleteTarget(null);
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
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
              className="rounded-lg border border-[#D4E2DA] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#384D59] transition hover:bg-[#F2F7F4] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDeleteReport()}
              className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </button>

    </div>
        </Modal>
      )}

      {bulkDeleteOpen && (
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
              {selectedVisibleIds.length}{' '}
              {selectedVisibleIds.length === 1 ? 'selected report' : 'selected reports'}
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
              onClick={() => void handleBulkDelete()}
              className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
            >
              {bulkDeleting ? 'Deleting…' : `Delete (${selectedVisibleIds.length})`}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function StatTile({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-2xl border border-[#DCE7E0] bg-white px-3 py-3 text-center shadow-2xs">
      <p className="text-xl font-extrabold leading-none text-[#142B3B] sm:text-2xl">
        {value}
      </p>
      <p className="mt-1 text-[11px] font-medium text-[#526471]">{label}</p>
    </div>
  );
}
