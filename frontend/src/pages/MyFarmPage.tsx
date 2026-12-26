import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Link2,
  LogOut,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Sprout,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { TRANSLATIONS } from '../lib/i18n';
import { FARM_TEXT, pickLocale, translateCrop, translateGrowthStage } from '../lib/uiText';
import { getInitials, supabase } from '../lib/supabase';
import {
  CROP_TYPES,
  GROWTH_STAGES,
  formatFileSize,
  formatRelativeDate,
  formatShortDate,
  getCachedWorkspaceData,
  getFarmBannerImage,
  getFarmCrops,
  getFarmStatus,
  getTotalFarmArea,
  invalidateWorkspaceCache,
  loadWorkspaceData,
  makeId,
  writeLocalWorkspace,
  type AgriVisionWorkspaceData,
  type FarmRecord,
  type FieldRecord,
  type FieldStatus,
  type ObservationRecord,
  type ScanRecord,
} from '../lib/farmData';
import { AppNavigation, type NavItemId } from '../components/BottomNav';
import { FieldBoundaryMapModal, type GeoJsonPolygon } from '../components/FieldBoundaryMapModal';
import { Modal } from '../components/Modal';
import agriLogo from '../assets/agrivision-logo.png';

type StatusFilter = 'all' | 'healthy' | 'attention' | 'unassessed' | 'empty';
type SortOption = 'updated' | 'name' | 'area';

export function MyFarmPage() {
  const { user, session, loading, locale, displayName, signOut } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const t = TRANSLATIONS[locale];
  const F = pickLocale(FARM_TEXT as any, locale) as NonNullable<typeof FARM_TEXT.en>;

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

  // Search & filters
  const [query, setQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [cropFilter, setCropFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortOption>('updated');

  // Menus & Modals
  const [openMenuFarmId, setOpenMenuFarmId] = useState<string | null>(null);
  const [farmFormModal, setFarmFormModal] = useState<{
    mode: 'add' | 'edit';
    farm?: FarmRecord;
  } | null>(null);
  const [fieldFormModal, setFieldFormModal] = useState<{
    mode: 'add' | 'edit';
    farmId: string;
    field?: FieldRecord;
  } | null>(null);
  const [viewingFarmId, setViewingFarmId] = useState<string | null>(null);
  const [confirmDeleteFarm, setConfirmDeleteFarm] = useState<FarmRecord | null>(null);
  const [profileModal, setProfileModal] = useState(false);
  const [moduleModal, setModuleModal] = useState<string | null>(null);
  const [boundaryModal, setBoundaryModal] = useState<{
    farm: FarmRecord;
    field: FieldRecord;
  } | null>(null);
  const [savingBusy, setSavingBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  useEffect(() => {
    if (!saveToast) return;
    const id = window.setTimeout(() => setSaveToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [saveToast]);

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

  const persistWorkspace = (next: AgriVisionWorkspaceData) => {
    setWorkspace(next);
    if (!previewMode && user && next.source === 'local') {
      writeLocalWorkspace(user.id, next);
    }
  };

  // Summary metrics
  const summary = useMemo(() => {
    const totalFarms = workspace.farms.length;
    const totalFields = workspace.farms.reduce((sum, f) => sum + f.fields.length, 0);
    const totalArea = workspace.farms.reduce(
      (sum, f) => sum + (getTotalFarmArea(f) ?? 0),
      0
    );
    const cropsSet = new Set<string>();
    workspace.farms.forEach((f) => getFarmCrops(f).forEach((c) => cropsSet.add(c)));
    const cropsList = Array.from(cropsSet);
    const attentionCount = workspace.farms.reduce(
      (sum, f) => sum + f.fields.filter((fl) => fl.status === 'attention').length,
      0
    );
    return {
      totalFarms,
      totalFields,
      totalArea: totalArea > 0 ? Number(totalArea.toFixed(1)) : null,
      cropsList,
      attentionCount,
    };
  }, [workspace.farms]);

  // Filtered & sorted farms
  const filteredFarms = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = workspace.farms.filter((farm) => {
      const crops = getFarmCrops(farm);
      const status = getFarmStatus(farm).kind;

      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (cropFilter !== 'all' && !crops.includes(cropFilter)) return false;

      if (!q) return true;
      const inFarm =
        farm.name.toLowerCase().includes(q) ||
        farm.subtitle.toLowerCase().includes(q) ||
        farm.location.toLowerCase().includes(q);
      const inFields = farm.fields.some(
        (fl) =>
          fl.name.toLowerCase().includes(q) ||
          fl.cropType.toLowerCase().includes(q) ||
          fl.variety.toLowerCase().includes(q)
      );
      return inFarm || inFields;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'area') {
        return (getTotalFarmArea(b) ?? 0) - (getTotalFarmArea(a) ?? 0);
      }
      return (
        new Date(b.updatedAt || b.createdAt).getTime() -
        new Date(a.updatedAt || a.createdAt).getTime()
      );
    });
  }, [workspace.farms, query, statusFilter, cropFilter, sortBy]);

  const viewingFarm = viewingFarmId
    ? workspace.farms.find((f) => f.id === viewingFarmId) ?? null
    : null;

  const getLatestFarmActivity = (farmId: string): string | null => {
    const obsDates = workspace.observations
      .filter((o) => o.farmId === farmId)
      .map((o) => ({ label: 'Observation Saved', date: o.createdAt }));
    const scanDates = workspace.scans
      .filter((s) => s.farmId === farmId)
      .map((s) => ({ label: 'Scan Saved', date: s.createdAt }));

    const all = [...obsDates, ...scanDates].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
    if (all.length === 0) return null;
    return `${all[0].label}: ${formatRelativeDate(all[0].date)}`;
  };

  // CRUD handlers
  const handleSaveFarm = async (payload: {
    name: string;
    subtitle: string;
    location: string;
    totalAreaAcres: number | null;
    notes: string;
  }) => {
    if (savingBusy) return;
    setSavingBusy(true);
    setSaveError(null);
    const now = new Date().toISOString();
    try {
      if (farmFormModal?.mode === 'edit' && farmFormModal.farm) {
        const targetId = farmFormModal.farm.id;
        const updatedFarm: FarmRecord = {
          ...farmFormModal.farm,
          ...payload,
          updatedAt: now,
        };
        const next: AgriVisionWorkspaceData = {
          ...workspace,
          farms: workspace.farms.map((f) => (f.id === targetId ? updatedFarm : f)),
        };
        if (!previewMode && user && workspace.source === 'supabase' && supabase) {
          const { error } = await supabase
            .from('farms')
            .update({
              name: payload.name,
              subtitle: payload.subtitle,
              location: payload.location,
              total_area_acres: payload.totalAreaAcres,
              notes: payload.notes,
              updated_at: now,
            })
            .eq('id', targetId)
            .eq('user_id', user.id);
          if (error) {
            setSaveError(`Could not update farm: ${error.message}`);
            return;
          }
          setWorkspace(next);
        } else {
          persistWorkspace(next);
        }
      } else {
        const newFarm: FarmRecord = {
          id: makeId('farm'),
          ...payload,
          fields: [],
          createdAt: now,
          updatedAt: now,
          isSample: previewMode,
        };
        const next: AgriVisionWorkspaceData = {
          ...workspace,
          farms: [newFarm, ...workspace.farms.filter((f) => f.id !== newFarm.id)],
        };
        if (!previewMode && user && workspace.source === 'supabase' && supabase) {
            const { data, error } = await supabase.from('farms').insert({
              id: newFarm.id,
              user_id: user.id,
              name: newFarm.name,
              subtitle: newFarm.subtitle,
              location: newFarm.location,
              total_area_acres: newFarm.totalAreaAcres,
              notes: newFarm.notes,
              created_at: now,
              updated_at: now,
            }).select().single();
            if (error || !data) {
              setSaveError(`Could not save farm to database: ${error?.message || 'No row returned'}`);
              return;
            }
            setWorkspace(next);
            invalidateWorkspaceCache(user?.id);
        } else {
          persistWorkspace(next);
        }
      }
      setFarmFormModal(null);
      setSaveToast(
        farmFormModal?.mode === 'edit' ? 'Farm updated and saved.' : 'Farm created and saved.'
      );
    } finally {
      setSavingBusy(false);
    }
  };

  const handleDeleteFarm = async (farm: FarmRecord) => {
    if (savingBusy) return;
    setSavingBusy(true);
    setSaveError(null);
    try {
      if (!previewMode && user && workspace.source === 'supabase' && supabase) {
        const { error } = await supabase.from('farms').delete().eq('id', farm.id).eq('user_id', user.id);
        if (error) {
          setSaveError(`Could not delete farm: ${error.message}`);
          return;
        }
      }
      const next: AgriVisionWorkspaceData = {
        ...workspace,
        farms: workspace.farms.filter((f) => f.id !== farm.id),
        observations: workspace.observations.filter((o) => o.farmId !== farm.id),
        scans: workspace.scans.map((s) =>
          s.farmId === farm.id ? { ...s, farmId: null, fieldId: null } : s
        ),
      };
      if (viewingFarmId === farm.id) setViewingFarmId(null);
      setConfirmDeleteFarm(null);
      setOpenMenuFarmId(null);
      if (!previewMode && user && workspace.source === 'supabase' && supabase) {
        setWorkspace(next);
        invalidateWorkspaceCache(user?.id);
      } else {
        persistWorkspace(next);
      }
    } finally {
      setSavingBusy(false);
    }
  };

  const handleSaveField = async (
    farmId: string,
    payload: Omit<FieldRecord, 'id' | 'farmId' | 'updatedAt'>,
    existingId?: string
  ) => {
    const now = new Date().toISOString();
    const fieldId = existingId ?? makeId('field');
    const savedField: FieldRecord = {
      id: fieldId,
      farmId,
      ...payload,
      updatedAt: now,
    };

    const next: AgriVisionWorkspaceData = {
      ...workspace,
      farms: workspace.farms.map((farm) => {
        if (farm.id !== farmId) return farm;
        const fields = existingId
          ? farm.fields.map((fl) => (fl.id === existingId ? savedField : fl))
          : [...farm.fields, savedField];
        return { ...farm, fields, updatedAt: now };
      }),
    };

    if (!previewMode && user && workspace.source === 'supabase' && supabase) {
      const dbRow = {
        id: savedField.id,
        user_id: user.id,
        farm_id: farmId,
        name: savedField.name,
        crop_type: savedField.cropType,
        variety: savedField.variety,
        growth_stage: savedField.growthStage,
        planting_date: savedField.plantingDate || null,
        area_acres: savedField.areaAcres,
        status: savedField.status,
        notes: savedField.notes,
        updated_at: now,
      };
      const { data, error } = existingId
        ? await supabase
            .from('fields')
            .update(dbRow)
            .eq('id', existingId)
            .eq('user_id', user.id)
            .select()
            .single()
        : await supabase.from('fields').insert(dbRow).select().single();
      if (error || !data) {
        setSaveError(`Could not save field to database: ${error?.message || 'No row returned'}`);
        return;
      }
      setWorkspace(next);
    } else {
      persistWorkspace(next);
    }

    setFieldFormModal(null);
    setSaveToast(existingId ? 'Field updated and saved.' : 'Field added and saved.');
  };

  const handleSaveBoundary = async (
    farmId: string,
    fieldId: string,
    geojson: GeoJsonPolygon | null,
    areaAcres: number | null
  ) => {
    if (savingBusy) return;
    setSavingBusy(true);
    setSaveError(null);
    const now = new Date().toISOString();
    try {
      const next: AgriVisionWorkspaceData = {
        ...workspace,
        farms: workspace.farms.map((f) =>
          f.id !== farmId
            ? f
            : {
                ...f,
                updatedAt: now,
                fields: f.fields.map((fl) =>
                  fl.id !== fieldId
                    ? fl
                    : {
                        ...fl,
                        boundaryGeoJson: geojson,
                        areaAcres: areaAcres ?? fl.areaAcres,
                        updatedAt: now,
                      }
                ),
              }
        ),
      };
      if (!previewMode && user && workspace.source === 'supabase' && supabase) {
        const { data, error } = await supabase
          .from('fields')
          .update({
            boundary_geojson: geojson,
            ...(areaAcres !== null ? { area_acres: areaAcres } : {}),
            updated_at: now,
          })
          .eq('id', fieldId)
          .eq('user_id', user.id)
          .select()
          .single();
        if (error || !data) {
          setSaveError(`Could not save boundary: ${error?.message || 'No row returned'}`);
          return;
        }
        setWorkspace(next);
      } else {
        persistWorkspace(next);
      }
      setBoundaryModal(null);
      invalidateWorkspaceCache(user?.id);
      setSaveToast(geojson ? 'Field boundary saved.' : 'Field boundary cleared.');
    } finally {
      setSavingBusy(false);
    }
  };

  const handleDeleteField = async (farmId: string, fieldId: string) => {
    const now = new Date().toISOString();
    const next: AgriVisionWorkspaceData = {
      ...workspace,
      farms: workspace.farms.map((f) =>
        f.id === farmId
          ? {
              ...f,
              fields: f.fields.filter((fl) => fl.id !== fieldId),
              updatedAt: now,
            }
          : f
      ),
      scans: workspace.scans.map((s) =>
        s.fieldId === fieldId ? { ...s, fieldId: null } : s
      ),
    };
    if (!previewMode && user && workspace.source === 'supabase' && supabase) {
      await supabase.from('fields').delete().eq('id', fieldId).eq('user_id', user.id);
      setWorkspace(next);
      invalidateWorkspaceCache(user?.id);
    } else {
      persistWorkspace(next);
    }
  };

  const handleAddObservation = async (
    farmId: string,
    fieldId: string | null,
    noteText: string,
    statusTag: FieldStatus
  ) => {
    const trimmed = noteText.trim();
    if (!trimmed) return;
    const obs: ObservationRecord = {
      id: makeId('obs'),
      farmId,
      fieldId,
      note: trimmed,
      statusTag,
      createdAt: new Date().toISOString(),
      isSample: previewMode,
    };
    const next: AgriVisionWorkspaceData = {
      ...workspace,
      observations: [obs, ...workspace.observations],
    };
    if (!previewMode && user && workspace.source === 'supabase' && supabase) {
      const { error } = await supabase.from('observations').insert({
        id: obs.id,
        user_id: user.id,
        farm_id: obs.farmId,
        field_id: obs.fieldId,
        note: obs.note,
        status_tag: obs.statusTag,
        created_at: obs.createdAt,
      });
      if (error) {
        writeLocalWorkspace(user.id, next);
        setWorkspace({ ...next, source: 'local' });
      } else {
        setWorkspace(next);
      }
    } else {
      persistWorkspace(next);
    }
  };

  const handleLinkScanToFarm = async (
    scanId: string,
    farmId: string,
    fieldId: string | null
  ) => {
    const next: AgriVisionWorkspaceData = {
      ...workspace,
      scans: workspace.scans.map((s) =>
        s.id === scanId ? { ...s, farmId, fieldId } : s
      ),
    };
    if (!previewMode && user && workspace.source === 'supabase' && supabase) {
      const { error } = await supabase
        .from('scans')
        .update({ farm_id: farmId, field_id: fieldId })
        .eq('id', scanId)
        .eq('user_id', user.id);
      if (error) {
        writeLocalWorkspace(user.id, next);
        setWorkspace({ ...next, source: 'local' });
      } else {
        setWorkspace(next);
      }
    } else {
      persistWorkspace(next);
    }
  };

  const handleNavSelect = (id: NavItemId) => {
    if (id === 'home') {
      navigate(previewMode ? '/preview' : '/home');
      return;
    }
    if (id === 'scan') {
      navigate(previewMode ? '/scan?preview=1' : '/scan');
      return;
    }
    if (id === 'farm') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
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
    setModuleModal(t.navInsights);
  };

  const handleSignOut = async () => {
    setProfileModal(false);
    await signOut();
    navigate('/login', { replace: true });
  };

  if (!previewMode && (loading || !session)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F2F7F4]">
        <img src={agriLogo} alt="AgriVision" className="h-10 w-auto opacity-90" />
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-[#F2F7F4] lg:pl-64"
      onClick={() => openMenuFarmId && setOpenMenuFarmId(null)}
    >
      <AppNavigation active="farm" onSelect={handleNavSelect} t={t} />

      {/* Header matching My Farm reference */}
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
              onClick={() => {
                if (summary.attentionCount > 0) setStatusFilter('attention');
              }}
              className="relative flex h-9 w-9 items-center justify-center rounded-full text-[#172B3A] transition hover:bg-[#F2F7F4]"
              aria-label="Field alerts"
            >
              <Bell className="h-[22px] w-[22px]" strokeWidth={2} />
              {summary.attentionCount > 0 && (
                <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#E53935] px-1 text-[10px] font-bold text-white">
                  {summary.attentionCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setProfileModal(true)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#2D8A5E] to-[#176B45] text-xs font-bold text-white ring-2 ring-[#D3E7DC]"
              aria-label={t.accountDetails}
            >
              {getInitials(previewMode ? 'Farmer' : displayName)}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-3.5 pb-28 pt-4 sm:space-y-5 sm:px-6 lg:px-8 lg:pb-12">
        {/* Title & Subtitle */}
        <div>
          <h1 className="text-[26px] font-extrabold tracking-tight text-[#142B3B] sm:text-3xl">
            {F.title}
          </h1>
          <p className="mt-0.5 text-sm text-[#4C626D]">
            {F.subtitle}
          </p>
        </div>

        {saveToast && (
          <div className="flex items-center gap-2 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-3.5 py-2.5 text-xs font-semibold text-[#0F766E]" role="status">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{saveToast}</span>
          </div>
        )}

        {saveError && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800" role="alert">
            <span>{saveError}</span>
            <button type="button" onClick={() => setSaveError(null)} className="font-bold underline">{F.dismiss}</button>
          </div>
        )}

        {/* Preview / Local storage disclosure */}
        {previewMode ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7D4A3] bg-[#FFF8E6] px-3.5 py-2 text-xs text-[#6E4713]">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 shrink-0 text-[#B47A1E]" />
              <span>
                {F.samplePreviewNote}
              </span>
            </div>
            <Link to="/login" className="font-semibold text-[#176B45] hover:underline">
              {F.signIn}
            </Link>
          </div>
        ) : workspace.notice ? (
          <div className="flex items-start gap-2 rounded-xl border border-[#DCE7E0] bg-white px-3.5 py-2.5 text-xs text-[#425763]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#176B45]" />
            <span>{workspace.notice}</span>
          </div>
        ) : null}

        {/* Search & Filter Bar mirroring reference */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647882]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={F.searchPlaceholder}
                className="w-full rounded-xl border border-[#D4E2DA] bg-white py-2.5 pl-10 pr-3.5 text-sm text-[#142B3B] placeholder-[#7C8F98] shadow-2xs focus:border-[#176B45] focus:outline-none focus:ring-2 focus:ring-[#176B45]/20"
              />
            </div>
            <button
              type="button"
              onClick={() => setFilterOpen((o) => !o)}
              className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border bg-white shadow-2xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45] ${
                filterOpen || statusFilter !== 'all' || cropFilter !== 'all'
                  ? 'border-[#176B45] text-[#176B45]'
                  : 'border-[#D4E2DA] text-[#384D59] hover:border-[#9FC4AE]'
              }`}
              aria-label="Filter and sort farms"
              aria-expanded={filterOpen}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
          </div>

          {filterOpen && (
            <div className="grid gap-3 rounded-2xl border border-[#DCE7E0] bg-white p-3.5 shadow-2xs sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                  {locale === 'hi' ? 'स्थिति' : locale === 'mr' ? 'स्थिती' : 'Status'}
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                  className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2.5 py-2 text-xs text-[#142B3B]"
                >
                  <option value="all">{locale === 'hi' ? 'सभी स्थितियाँ' : locale === 'mr' ? 'सर्व स्थिती' : 'All Statuses'}</option>
                  <option value="healthy">{locale === 'hi' ? 'स्वस्थ' : locale === 'mr' ? 'निरोगी' : 'Healthy'}</option>
                  <option value="attention">{locale === 'hi' ? 'ध्यान दें' : locale === 'mr' ? 'लक्ष आवश्यक' : 'Needs Attention'}</option>
                  <option value="unassessed">{locale === 'hi' ? 'जांच बाकी' : locale === 'mr' ? 'तपासणी बाकी' : 'Not Assessed'}</option>
                  <option value="empty">{locale === 'hi' ? 'कोई भूखंड नहीं' : locale === 'mr' ? 'प्लॉट नाही' : 'No Fields Yet'}</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                  {locale === 'hi' ? 'फसल' : locale === 'mr' ? 'पीक' : 'Crop'}
                </label>
                <select
                  value={cropFilter}
                  onChange={(e) => setCropFilter(e.target.value)}
                  className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2.5 py-2 text-xs text-[#142B3B]"
                >
                  <option value="all">{locale === 'hi' ? 'सभी फसलें' : locale === 'mr' ? 'सर्व पिके' : 'All Crops'}</option>
                  {summary.cropsList.map((crop) => (
                    <option key={crop} value={crop}>
                      {translateCrop(crop, locale)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#526471]">
                  {locale === 'hi' ? 'क्रमबद्ध करें' : locale === 'mr' ? 'क्रमवारी' : 'Sort By'}
                </label>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="w-full rounded-lg border border-[#D4E2DA] bg-[#FAFCFB] px-2.5 py-2 text-xs text-[#142B3B]"
                >
                  <option value="updated">{locale === 'hi' ? 'हाल ही में अपडेट' : locale === 'mr' ? 'अलीकडे अद्यतनित' : 'Recently Updated'}</option>
                  <option value="name">{locale === 'hi' ? 'नाम (A–Z)' : locale === 'mr' ? 'नाव (A–Z)' : 'Name (A–Z)'}</option>
                  <option value="area">{locale === 'hi' ? 'सबसे बड़ा क्षेत्र' : locale === 'mr' ? 'सर्वात मोठे क्षेत्र' : 'Largest Area'}</option>
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Farm Overview Dashboard Card (mint tint mirroring reference) */}
        <section
          className="rounded-2xl border border-[#CBE4D4] bg-[#E5F4EB] p-4 shadow-2xs sm:p-5"
          aria-label="Farm Overview Dashboard"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#142B3B]">
              {F.overviewTitle}
            </h2>
            {previewMode && (
              <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#7A4B11] ring-1 ring-[#EAD08B]">
                Sample
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
            <OverviewTile value={String(summary.totalFarms)} label={F.totalFarms} />
            <OverviewTile value={String(summary.totalFields)} label={F.totalFields} />
            <OverviewTile
              value={summary.totalArea !== null ? `${summary.totalArea} Ac` : '—'}
              label={F.cultivatedArea}
            />
            <OverviewTile
              value={String(summary.cropsList.length)}
              label={F.activeCrops}
              sublabel={
                summary.cropsList.length > 0
                  ? summary.cropsList.slice(0, 3).join(', ')
                  : undefined
              }
            />
          </div>

          <button
            type="button"
            onClick={() => setFarmFormModal({ mode: 'add' })}
            className="mt-3.5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#176B45] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#125637] active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
          >
            <Plus className="h-4 w-4" strokeWidth={2.6} />
            {F.addNewFarm}
          </button>
        </section>

        {/* Registered Farms List */}
        <section className="space-y-3" aria-label="Registered Farms">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#142B3B]">
              <span>{F.registeredFarms}</span>
              <span className="rounded-full bg-[#DCE7E0] px-2 py-0.5 text-xs font-semibold text-[#172B3A]">
                {filteredFarms.length}
              </span>
            </h2>
          </div>

          {dataLoading ? (
            <div className="rounded-2xl border border-[#DCE7E0] bg-white p-8 text-center text-sm text-[#60747E]">
              Loading farms…
            </div>
          ) : workspace.farms.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#C7DBD0] bg-white px-5 py-10 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#E9F5EE] text-[#176B45]">
                <Sprout className="h-6 w-6" />
              </span>
              <h3 className="mt-3 text-base font-bold text-[#142B3B]">
                No farms added yet
              </h3>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[#5D727D]">
                Add your first farm and fields to track crop types, varieties, growth stages, planting dates, and linked scans.
              </p>
              <button
                type="button"
                onClick={() => setFarmFormModal({ mode: 'add' })}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#176B45] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#125637]"
              >
                <Plus className="h-4 w-4" />
                Add Your First Farm
              </button>
            </div>
          ) : filteredFarms.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE7E0] bg-white px-5 py-8 text-center">
              <p className="text-sm font-semibold text-[#142B3B]">
                No farms match your search or filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setStatusFilter('all');
                  setCropFilter('all');
                }}
                className="mt-2 text-xs font-semibold text-[#176B45] hover:underline"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredFarms.map((farm, idx) => {
                const farmArea = getTotalFarmArea(farm);
                const farmCrops = getFarmCrops(farm);
                const status = getFarmStatus(farm);
                const latestActivity = getLatestFarmActivity(farm.id);

                const summaryParts = [
                  farmArea !== null ? `${farmArea} Acres` : null,
                  `${farm.fields.length} ${farm.fields.length === 1 ? 'Field' : 'Fields'}`,
                  farmCrops.length > 0 ? farmCrops.join(', ') : null,
                ].filter(Boolean);

                return (
                  <article
                    key={farm.id}
                    className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.05)] sm:p-5"
                  >
                    {/* Top split mirroring reference */}
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-bold text-[#142B3B]">
                              {farm.name}
                            </h3>
                            {farm.isSample && (
                              <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[9px] font-semibold uppercase text-[#7A4B11] ring-1 ring-[#EAD08B]">
                                Sample
                              </span>
                            )}
                          </div>
                          {farm.subtitle && (
                            <p className="text-xs text-[#5B707A]">{farm.subtitle}</p>
                          )}
                        </div>

                        {farm.location && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF5F0] px-2.5 py-1 text-xs font-medium text-[#2A4236]">
                            <MapPin className="h-3.5 w-3.5 text-[#176B45]" />
                            {farm.location}
                          </span>
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-[#F4F7F5] px-2.5 py-1 text-xs font-medium text-[#344A55] ring-1 ring-[#E2EAE5]">
                            {summaryParts.join(' • ')}
                          </span>
                          <FarmStatusBadge status={status} />
                        </div>
                      </div>

                      {/* Aesthetic field illustration banner (NOT a satellite photo) */}
                      <div className="h-24 w-full shrink-0 overflow-hidden rounded-xl ring-1 ring-[#DCE7E0] sm:h-24 sm:w-44 md:w-52">
                        <img
                          src={getFarmBannerImage(idx)}
                          alt=""
                          aria-hidden="true"
                          className="h-full w-full object-cover"
                        />
                      </div>
                    </div>

                    {/* Latest activity */}
                    <p className="mt-3 border-t border-[#EFF4F1] pt-2.5 text-xs text-[#4C626D]">
                      <strong className="font-semibold text-[#172B3A]">
                        {locale === 'hi' ? 'नवीनतम गतिविधि: ' : locale === 'mr' ? 'अलीकडील हालचाल: ' : 'Latest Activity: '}
                      </strong>
                      {latestActivity ?? (locale === 'hi' ? 'अभी कोई गतिविधि दर्ज नहीं' : locale === 'mr' ? 'अद्याप कोणतीही नोंद नाही' : 'No activity recorded yet')}
                    </p>

                    {/* Field list rows mirroring reference */}
                    {farm.fields.length > 0 ? (
                      <ul className="mt-2.5 space-y-1.5">
                        {farm.fields.map((field) => (
                          <li
                            key={field.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#253B47] sm:text-[13px]"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="h-2 w-2 shrink-0 rounded-full bg-[#176B45]" />
                              <span className="truncate">
                                <strong className="font-semibold">{field.name}</strong>
                                {field.cropType ? ` (${translateCrop(field.cropType, locale)})` : ''}
                                {field.areaAcres !== null ? ` • ${field.areaAcres} Ac` : ''}
                                {field.growthStage ? ` • ${translateGrowthStage(field.growthStage, locale)}` : ''}
                              </span>
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setBoundaryModal({ farm, field })}
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 transition ${
                                  field.boundaryGeoJson
                                    ? 'bg-[#F0FDFA] text-[#0F766E] ring-[#99F6E4]'
                                    : 'bg-white text-[#425763] ring-[#DCE7E0] hover:border-[#0D9488]'
                                }`}
                              >
                                <MapPin className="h-3 w-3" />
                                {field.boundaryGeoJson
                                  ? locale === 'hi' ? 'सीमा' : locale === 'mr' ? 'सीमा' : 'Boundary'
                                  : locale === 'hi' ? 'मानचित्र' : locale === 'mr' ? 'नकाशा' : 'Map'}
                              </button>
                              <FieldStatusPill status={field.status} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-xs italic text-[#738690]">
                        {locale === 'hi' ? 'इस खेत में अभी कोई भूखंड नहीं जोड़ा गया है।' : locale === 'mr' ? 'या शेतात अद्याप कोणताही प्लॉट जोडलेला नाही.' : 'No fields added to this farm yet.'}
                      </p>
                    )}

                    {/* Action buttons row matching reference */}
                    <div className="relative mt-4 flex flex-wrap items-center gap-2 sm:flex-nowrap">
                      <button
                        type="button"
                        onClick={() => setViewingFarmId(farm.id)}
                        className="inline-flex min-w-[100px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#176B45] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#125637] sm:text-[13px]"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        <span>{F.viewFarm}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setFarmFormModal({ mode: 'edit', farm })}
                        className="inline-flex min-w-[96px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#CADBD1] bg-white px-3 py-2 text-xs font-semibold text-[#172B3A] transition hover:border-[#176B45] hover:text-[#176B45] sm:text-[13px]"
                      >
                        <Pencil className="h-3.5 w-3.5 shrink-0" />
                        <span>{F.editFarm}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setFieldFormModal({ mode: 'add', farmId: farm.id })
                        }
                        className="inline-flex min-w-[96px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#CADBD1] bg-white px-3 py-2 text-xs font-semibold text-[#172B3A] transition hover:border-[#176B45] hover:text-[#176B45] sm:text-[13px]"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span>{F.addField}</span>
                      </button>

                      <div
                        className="relative"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpenMenuFarmId((cur) =>
                              cur === farm.id ? null : farm.id
                            )
                          }
                          className="flex h-[34px] w-[36px] items-center justify-center rounded-xl border border-[#CADBD1] bg-white text-[#425763] hover:border-[#176B45] hover:text-[#176B45]"
                          aria-label="More farm actions"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>

                        {openMenuFarmId === farm.id && (
                          <div className="animate-modal-in absolute bottom-10 right-0 z-20 w-40 rounded-xl border border-[#DCE7E0] bg-white py-1 shadow-xl">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuFarmId(null);
                                navigate(
                                  previewMode ? '/scan?preview=1' : '/scan'
                                );
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-[#172B3A] hover:bg-[#F2F7F4]"
                            >
                              <Camera className="h-3.5 w-3.5 text-[#176B45]" />
                              Scan Crop
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuFarmId(null);
                                setConfirmDeleteFarm(farm);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {F.deleteFarm}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Interactive Field Boundaries & Map Card */}
        <section className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-2xs sm:p-5">
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="flex h-14 w-16 shrink-0 items-center justify-center rounded-xl border border-[#CBE4D4] bg-[#EDF8F1] text-[#176B45]">
                <MapPin className="h-7 w-7" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-[#142B3B] sm:text-base">
                  {F.boundariesTitle}
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[#5D727D]">
                  {(() => {
                    const allFields = workspace.farms.flatMap((farm) => farm.fields);
                    const mappedCount = allFields.filter((fl) => Boolean(fl.boundaryGeoJson)).length;
                    if (allFields.length === 0) {
                      return 'Add a farm and field first to draw and save real GeoJSON polygon boundaries on the interactive map.';
                    }
                    return `${mappedCount} of ${allFields.length} field${allFields.length === 1 ? '' : 's'} mapped with real GeoJSON polygon boundaries.`;
                  })()}
                </p>
              </div>
            </div>

            {(() => {
              const allPairs = workspace.farms.flatMap((farm) =>
                farm.fields.map((field) => ({ farm, field }))
              );
              if (allPairs.length === 0) {
                return (
                  <button
                    type="button"
                    onClick={() => setFarmFormModal({ mode: 'add' })}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#176B45] px-4 py-2 text-xs font-semibold text-white hover:bg-[#125637]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {F.addNewFarm}
                  </button>
                );
              }
              return (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBoundaryModal(allPairs[0])}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#176B45] px-4 py-2 text-xs font-semibold text-white hover:bg-[#125637]"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    Open Boundary Map
                  </button>
                </div>
              );
            })()}
          </div>
          {workspace.farms.some((f) => f.fields.length > 0) && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-[#EFF4F1] pt-3">
              {workspace.farms.flatMap((farm) =>
                farm.fields.map((field) => (
                  <button
                    key={field.id}
                    type="button"
                    onClick={() => setBoundaryModal({ farm, field })}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                      field.boundaryGeoJson
                        ? 'border-[#BCE0C9] bg-[#E8F6EE] text-[#176B45] hover:bg-[#D5ECDE]'
                        : 'border-[#DCE7E0] bg-[#F8FBF9] text-[#2E4350] hover:border-[#176B45] hover:text-[#176B45]'
                    }`}
                  >
                    <MapPin className="h-3 w-3" />
                    <span>{farm.name} — {field.name}</span>
                    {field.boundaryGeoJson ? <span>✓</span> : null}
                  </button>
                ))
              )}
            </div>
          )}
        </section>
      </main>

      {boundaryModal && (
        <FieldBoundaryMapModal
          fieldName={boundaryModal.field.name}
          initialBoundary={boundaryModal.field.boundaryGeoJson ?? null}
          initialCenter={(() => {
            const loc = boundaryModal.farm.location.trim();
            const m = loc.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
            if (m) return [Number(m[1]), Number(m[2])] as [number, number];
            return null;
          })()}
          onCancel={() => setBoundaryModal(null)}
          onSave={(geo, area) =>
            handleSaveBoundary(boundaryModal.farm.id, boundaryModal.field.id, geo, area)
          }
          saving={savingBusy}
        />
      )}

      {/* Add / Edit Farm Modal */}
      {farmFormModal && (
        <FarmFormModal
          mode={farmFormModal.mode}
          initialFarm={farmFormModal.farm}
          onCancel={() => setFarmFormModal(null)}
          onSave={handleSaveFarm}
        />
      )}

      {/* Add / Edit Field Modal */}
      {fieldFormModal && (
        <FieldFormModal
          mode={fieldFormModal.mode}
          initialField={fieldFormModal.field}
          onCancel={() => setFieldFormModal(null)}
          onSave={(payload) =>
            handleSaveField(
              fieldFormModal.farmId,
              payload,
              fieldFormModal.field?.id
            )
          }
        />
      )}

      {/* View Farm Details Modal (Fields, Observations, Linked Scans) */}
      {viewingFarm && (
        <FarmDetailModal
          farm={viewingFarm}
          observations={workspace.observations.filter(
            (o) => o.farmId === viewingFarm.id
          )}
          linkedScans={workspace.scans.filter(
            (s) =>
              s.farmId === viewingFarm.id ||
              (workspace.scanFarmLinks ?? []).some(
                (lnk) => lnk.scanId === s.id && lnk.farmId === viewingFarm.id
              )
          )}
          unlinkedScans={workspace.scans.filter(
            (s) =>
              !s.farmId &&
              !(workspace.scanFarmLinks ?? []).some((lnk) => lnk.scanId === s.id)
          )}
          onClose={() => setViewingFarmId(null)}
          onAddField={() =>
            setFieldFormModal({ mode: 'add', farmId: viewingFarm.id })
          }
          onEditField={(field) =>
            setFieldFormModal({
              mode: 'edit',
              farmId: viewingFarm.id,
              field,
            })
          }
          onDeleteField={(fieldId) => handleDeleteField(viewingFarm.id, fieldId)}
          onAddObservation={(fieldId, note, statusTag) =>
            handleAddObservation(viewingFarm.id, fieldId, note, statusTag)
          }
          onLinkScan={(scanId, fieldId) =>
            handleLinkScanToFarm(scanId, viewingFarm.id, fieldId)
          }
          onGoToScan={() => navigate(previewMode ? '/scan?preview=1' : '/scan')}
        />
      )}

      {/* Delete Farm Confirmation Modal */}
      {confirmDeleteFarm && (
        <Modal
          title={locale === 'hi' ? 'खेत हटाएँ?' : locale === 'mr' ? 'शेत हटवायचे का?' : 'Delete Farm?'}
          onClose={() => setConfirmDeleteFarm(null)}
          hideFooterButton
        >
          <p className="text-sm leading-relaxed text-[#425763]">
            {locale === 'hi' ? (
              <>क्या आप वाकई <strong className="text-[#142B3B]">{confirmDeleteFarm.name}</strong> और इसके {confirmDeleteFarm.fields.length} भूखंड हटाना चाहते हैं? जुड़े हुए स्कैन स्कैन इतिहास में सुरक्षित रहेंगे।</>
            ) : locale === 'mr' ? (
              <>तुम्हाला खरोखर <strong className="text-[#142B3B]">{confirmDeleteFarm.name}</strong> आणि त्याचे {confirmDeleteFarm.fields.length} प्लॉट हटवायचे आहेत का? जोडलेले स्कॅन इतिहासात सुरक्षित राहतील.</>
            ) : (
              <>Are you sure you want to delete{' '}
              <strong className="text-[#142B3B]">{confirmDeleteFarm.name}</strong> and its{' '}
              {confirmDeleteFarm.fields.length} field(s)? Any linked scans will remain unlinked in Scan history.</>
            )}
          </p>
          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmDeleteFarm(null)}
              className="flex-1 rounded-xl border border-[#DCE7E0] px-4 py-2.5 text-sm font-semibold text-[#172B3A] hover:bg-[#F2F7F4]"
            >
              {locale === 'hi' ? 'रद्द करें' : locale === 'mr' ? 'रद्द करा' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => handleDeleteFarm(confirmDeleteFarm)}
              className="flex-1 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700"
            >
              {locale === 'hi' ? 'हटाएँ' : locale === 'mr' ? 'हटवा' : 'Delete'}
            </button>
          </div>
        </Modal>
      )}

      {/* Profile Modal */}
      {profileModal && (
        <Modal
          title={t.accountDetails}
          onClose={() => setProfileModal(false)}
          hideFooterButton
        >
          <p className="text-sm font-bold text-[#142B3B]">
            {previewMode ? 'Farmer (Preview)' : displayName}
          </p>
          <p className="mt-0.5 text-xs text-[#5D727D]">
            {previewMode
              ? t.previewAccountLabel
              : user?.email || user?.phone || t.signedInAs}
          </p>
          <div className="mt-4 flex flex-col gap-2">
            {previewMode ? (
              <Link
                to="/login"
                className="rounded-xl bg-[#176B45] px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-[#125637]"
              >
                {t.goToSignIn}
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100"
              >
                <LogOut className="h-4 w-4" />
                {t.signOut}
              </button>
            )}
            <button
              type="button"
              onClick={() => setProfileModal(false)}
              className="rounded-xl border border-[#DCE7E0] px-4 py-2 text-sm font-semibold text-[#172B3A] hover:bg-[#F2F7F4]"
            >
              {t.close}
            </button>
          </div>
        </Modal>
      )}

      {/* Unbuilt Module Notice */}
      {moduleModal && (
        <Modal
          title={moduleModal}
          onClose={() => setModuleModal(null)}
          closeLabel={t.close}
        >
          <p className="text-sm leading-relaxed text-[#425763]">
            This feature is available from the main navigation menu.
          </p>
        </Modal>
      )}
    </div>
  );
}

function OverviewTile({
  value,
  label,
  sublabel,
}: {
  value: string;
  label: string;
  sublabel?: string;
}) {
  return (
    <div className="rounded-xl border border-[#D4E8DC] bg-[#F1FAF4] px-3 py-2.5 sm:px-3.5 sm:py-3">
      <p className="text-xl font-extrabold leading-tight tracking-tight text-[#142B3B] sm:text-2xl">
        {value}
      </p>
      <p className="mt-0.5 text-xs font-medium text-[#344C40]">{label}</p>
      {sublabel && (
        <p className="mt-0.5 truncate text-[10px] text-[#557061]">{sublabel}</p>
      )}
    </div>
  );
}

function FarmStatusBadge({
  status,
}: {
  status: { kind: 'empty' | 'healthy' | 'attention' | 'unassessed'; attentionCount: number };
}) {
  if (status.kind === 'attention') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF2CC] px-2.5 py-1 text-[11px] font-semibold text-[#7A4B11] ring-1 ring-[#F0D589]">
        <AlertTriangle className="h-3.5 w-3.5 text-[#D99016]" />
        Needs Attention ({status.attentionCount}{' '}
        {status.attentionCount === 1 ? 'Field' : 'Fields'})
      </span>
    );
  }
  if (status.kind === 'healthy') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#E3F5E9] px-2.5 py-1 text-[11px] font-semibold text-[#176B45] ring-1 ring-[#BFE3CC]">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Healthy (All Fields)
      </span>
    );
  }
  if (status.kind === 'empty') {
    return (
      <span className="rounded-full bg-[#F1F5F3] px-2.5 py-1 text-[11px] font-semibold text-[#5C707A]">
        No fields yet
      </span>
    );
  }
  return (
    <span className="rounded-full bg-[#EEF3F8] px-2.5 py-1 text-[11px] font-semibold text-[#3C5873]">
      Not Assessed
    </span>
  );
}

function FieldStatusPill({ status }: { status: FieldStatus }) {
  const { locale } = useAuth();
  if (status === 'attention') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FFF2CC] px-2 py-0.5 text-[11px] font-semibold text-[#7A4B11]">
        <AlertTriangle className="h-3 w-3 text-[#D99016]" />
        {locale === 'hi' ? 'ध्यान दें' : locale === 'mr' ? 'लक्ष आवश्यक' : 'Needs Attention'}
      </span>
    );
  }
  if (status === 'healthy') {
    return (
      <span className="inline-flex shrink-0 items-center rounded-full bg-[#E3F5E9] px-2.5 py-0.5 text-[11px] font-semibold text-[#176B45]">
        {locale === 'hi' ? 'स्वस्थ' : locale === 'mr' ? 'निरोगी' : 'Healthy'}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-[#EEF3F8] px-2.5 py-0.5 text-[11px] font-semibold text-[#425B73]">
      {locale === 'hi' ? 'जांच बाकी' : locale === 'mr' ? 'तपासणी बाकी' : 'Not Assessed'}
    </span>
  );
}

function FarmFormModal({
  mode,
  initialFarm,
  onCancel,
  onSave,
}: {
  mode: 'add' | 'edit';
  initialFarm?: FarmRecord;
  onCancel: () => void;
  onSave: (payload: {
    name: string;
    subtitle: string;
    location: string;
    totalAreaAcres: number | null;
    notes: string;
  }) => void;
}) {
  const { locale } = useAuth();
  const [name, setName] = useState(initialFarm?.name ?? '');
  const [subtitle, setSubtitle] = useState(initialFarm?.subtitle ?? '');
  const [location, setLocation] = useState(initialFarm?.location ?? '');
  const [area, setArea] = useState(
    initialFarm?.totalAreaAcres !== null && initialFarm?.totalAreaAcres !== undefined
      ? String(initialFarm.totalAreaAcres)
      : ''
  );
  const [notes, setNotes] = useState(initialFarm?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setError('GPS location is not supported by this browser.');
      return;
    }
    setGpsBusy(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(5);
        const lon = pos.coords.longitude.toFixed(5);
        setLocation(`${lat}, ${lon}`);
        setGpsBusy(false);
      },
      (err) => {
        setError(`Could not get GPS location (${err.message}). You can enter a city or skip it.`);
        setGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Please enter a farm name.');
      return;
    }
    let parsedArea: number | null = null;
    if (area.trim()) {
      const n = Number(area);
      if (!Number.isFinite(n) || n <= 0) {
        setError('Total area must be a positive number.');
        return;
      }
      parsedArea = Number(n.toFixed(2));
    }
    onSave({
      name: name.trim(),
      subtitle: subtitle.trim(),
      location: location.trim(),
      totalAreaAcres: parsedArea,
      notes: notes.trim(),
    });
  };

  return (
    <Modal
      title={
        mode === 'add'
          ? locale === 'hi' ? 'नया खेत जोड़ें' : locale === 'mr' ? 'नवीन शेत जोडा' : 'Add New Farm'
          : locale === 'hi' ? 'खेत संपादित करें' : locale === 'mr' ? 'शेत संपादित करा' : 'Edit Farm'
      }
      onClose={onCancel}
      maxWidthClass="max-w-md"
      hideFooterButton
    >
      <form onSubmit={submit} className="space-y-3">
        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        )}
        <FormField label={locale === 'hi' ? 'खेत का नाम *' : locale === 'mr' ? 'शेताचे नाव *' : 'Farm Name *'}>
          <input
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            placeholder={locale === 'hi' ? 'जैसे: उत्तरी खेत' : locale === 'mr' ? 'उदा. उत्तरेकडील शेत' : 'e.g., North Plot Farm'}
            className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
          />
        </FormField>
        <FormField label={locale === 'hi' ? 'विवरण (वैकल्पिक)' : locale === 'mr' ? 'वर्णन (ऐच्छिक)' : 'Subtitle / Description (Optional)'}>
          <input
            type="text"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder={locale === 'hi' ? 'संक्षिप्त टिप्पणी' : locale === 'mr' ? 'लहान नोंद' : 'Optional short note'}
            className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
          />
        </FormField>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label={locale === 'hi' ? 'स्थान / GPS (वैकल्पिक)' : locale === 'mr' ? 'ठिकाण / GPS (ऐच्छिक)' : 'Location / GPS (Optional)'}>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={locale === 'hi' ? 'गाँव / जिला' : locale === 'mr' ? 'गाव / जिल्हा' : 'City / District or lat, lon'}
                className="min-w-0 flex-1 rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={handleUseGps}
                disabled={gpsBusy}
                className="shrink-0 rounded-xl border border-[#CBE4D4] bg-[#EDF8F1] px-2.5 py-2 text-[11px] font-semibold text-[#176B45] hover:bg-[#DCF2E5] disabled:opacity-60"
                title="Use device GPS coordinates"
              >
                {gpsBusy ? '…' : 'GPS'}
              </button>
            </div>
          </FormField>
          <FormField label={locale === 'hi' ? 'कुल क्षेत्र एकड़ में (वैकल्पिक)' : locale === 'mr' ? 'एकूण क्षेत्र एकरात (ऐच्छिक)' : 'Total Area in Acres (Optional)'}>
            <input
              type="number"
              step="0.1"
              min="0"
              value={area}
              onChange={(e) => {
                setArea(e.target.value);
                setError(null);
              }}
              placeholder={locale === 'hi' ? 'जैसे: 10.5' : locale === 'mr' ? 'उदा. 10.5' : 'e.g., 10.5'}
              className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
            />
          </FormField>
        </div>
        <FormField label={locale === 'hi' ? 'टिप्पणी (वैकल्पिक)' : locale === 'mr' ? 'नोंदी (ऐच्छिक)' : 'Notes (Optional)'}>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={locale === 'hi' ? 'मिट्टी या सिंचाई जानकारी' : locale === 'mr' ? 'माती किंवा सिंचन माहिती' : 'Soil notes, irrigation info, etc.'}
            className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
          />
        </FormField>

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-xl border border-[#DCE7E0] px-4 py-2.5 text-sm font-semibold text-[#172B3A] hover:bg-[#F2F7F4]"
          >
            {locale === 'hi' ? 'रद्द करें' : locale === 'mr' ? 'रद्द करा' : 'Cancel'}
          </button>
          <button
            type="submit"
            className="flex-1 rounded-xl bg-[#176B45] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#125637]"
          >
            {mode === 'add'
              ? locale === 'hi' ? 'खेत सहेजें' : locale === 'mr' ? 'शेत जतन करा' : 'Save Farm'
              : locale === 'hi' ? 'बदलाव सहेजें' : locale === 'mr' ? 'बदल जतन करा' : 'Save Changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FieldFormModal({
  mode,
  initialField,
  onCancel,
  onSave,
}: {
  mode: 'add' | 'edit';
  initialField?: FieldRecord;
  onCancel: () => void;
  onSave: (payload: Omit<FieldRecord, 'id' | 'farmId' | 'updatedAt'>) => void;
}) {
  const [name, setName] = useState(initialField?.name ?? '');
  const [cropType, setCropType] = useState(initialField?.cropType ?? '');
  const [variety, setVariety] = useState(initialField?.variety ?? '');
  const [growthStage, setGrowthStage] = useState(initialField?.growthStage ?? '');
  const [plantingDate, setPlantingDate] = useState(initialField?.plantingDate ?? '');
  const [area, setArea] = useState(
    initialField?.areaAcres !== null && initialField?.areaAcres !== undefined
      ? String(initialField.areaAcres)
      : ''
  );
  const [status, setStatus] = useState<FieldStatus>(
    initialField?.status ?? 'unassessed'
  );
  const [notes, setNotes] = useState(initialField?.notes ?? '');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 1) {
      setError('Please enter a field name.');
      return;
    }
    let parsedArea: number | null = null;
    if (area.trim()) {
      const n = Number(area);
      if (!Number.isFinite(n) || n <= 0) {
        setError('Field area must be a positive number.');
        return;
      }
      parsedArea = Number(n.toFixed(2));
    }
    onSave({
      name: name.trim(),
      cropType,
      variety: variety.trim(),
      growthStage,
      plantingDate,
      areaAcres: parsedArea,
      status,
      notes: notes.trim(),
    });
  };

  return (
    <Modal
      title={mode === 'add' ? 'Add Field' : 'Edit Field'}
      onClose={onCancel}
      maxWidthClass="max-w-md"
      hideFooterButton
    >
      <form onSubmit={submit} className="space-y-3">
        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        )}
        <FormField label="Field Name *">
          <input
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            placeholder="e.g., Field A"
            className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
          />
        </FormField>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Crop Type">
            <select
              value={cropType}
              onChange={(e) => setCropType(e.target.value)}
              className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
            >
              <option value="">Select crop</option>
              {CROP_TYPES.map((crop) => (
                <option key={crop} value={crop}>
                  {crop}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Variety (Optional)">
            <input
              type="text"
              value={variety}
              onChange={(e) => setVariety(e.target.value)}
              placeholder="Seed variety"
              className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Growth Stage">
            <select
              value={growthStage}
              onChange={(e) => setGrowthStage(e.target.value)}
              className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
            >
              <option value="">Select stage</option>
              {GROWTH_STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  {stage}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Planting Date">
            <input
              type="date"
              value={plantingDate}
              onChange={(e) => setPlantingDate(e.target.value)}
              className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Area in Acres (Optional)">
            <input
              type="number"
              step="0.1"
              min="0"
              value={area}
              onChange={(e) => {
                setArea(e.target.value);
                setError(null);
              }}
              placeholder="e.g., 4.5"
              className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
            />
          </FormField>
          <FormField label="Recorded Status">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as FieldStatus)}
              className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
            >
              <option value="unassessed">Not Assessed</option>
              <option value="healthy">Healthy (Farmer Note)</option>
              <option value="attention">Needs Attention</option>
            </select>
          </FormField>
        </div>

        <FormField label="Field Notes (Optional)">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes for this field"
            className="w-full rounded-xl border border-[#CDDCD3] bg-[#FAFCFB] px-3 py-2 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
          />
        </FormField>

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-xl border border-[#DCE7E0] px-4 py-2.5 text-sm font-semibold text-[#172B3A] hover:bg-[#F2F7F4]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex-1 rounded-xl bg-[#176B45] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#125637]"
          >
            {mode === 'add' ? 'Add Field' : 'Save Changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FarmDetailModal({
  farm,
  observations,
  linkedScans,
  unlinkedScans,
  onClose,
  onAddField,
  onEditField,
  onDeleteField,
  onAddObservation,
  onLinkScan,
  onGoToScan,
}: {
  farm: FarmRecord;
  observations: ObservationRecord[];
  linkedScans: ScanRecord[];
  unlinkedScans: ScanRecord[];
  onClose: () => void;
  onAddField: () => void;
  onEditField: (field: FieldRecord) => void;
  onDeleteField: (fieldId: string) => void;
  onAddObservation: (fieldId: string | null, note: string, status: FieldStatus) => void;
  onLinkScan: (scanId: string, fieldId: string | null) => void;
  onGoToScan: () => void;
}) {
  const [tab, setTab] = useState<'fields' | 'observations' | 'scans'>('fields');
  const [obsNote, setObsNote] = useState('');
  const [obsFieldId, setObsFieldId] = useState('');
  const [obsStatus, setObsStatus] = useState<FieldStatus>('unassessed');
  const [linkScanId, setLinkScanId] = useState('');
  const [linkFieldId, setLinkFieldId] = useState('');

  const handleObsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!obsNote.trim()) return;
    onAddObservation(obsFieldId || null, obsNote, obsStatus);
    setObsNote('');
  };

  return (
    <Modal
      title={farm.name}
      badge={farm.isSample ? 'Sample' : undefined}
      onClose={onClose}
      maxWidthClass="max-w-xl"
      hideFooterButton
    >
      <div className="space-y-4">
        {farm.location && (
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#425763]">
            <MapPin className="h-3.5 w-3.5 text-[#176B45]" />
            {farm.location}
          </p>
        )}
        {farm.notes && <p className="text-xs text-[#5B707A]">{farm.notes}</p>}

        {/* Tabs */}
        <div className="flex gap-1.5 rounded-xl bg-[#EEF5F0] p-1">
          {[
            { id: 'fields', label: `Fields (${farm.fields.length})` },
            { id: 'observations', label: `History (${observations.length})` },
            { id: 'scans', label: `Scans (${linkedScans.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setTab(item.id as 'fields' | 'observations' | 'scans')
              }
              className={`flex-1 rounded-lg px-2 py-2 text-xs font-semibold transition ${
                tab === item.id
                  ? 'bg-white text-[#176B45] shadow-2xs'
                  : 'text-[#4C626D] hover:text-[#142B3B]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Fields tab */}
        {tab === 'fields' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[#526471]">
                Individual field details
              </p>
              <button
                type="button"
                onClick={onAddField}
                className="inline-flex items-center gap-1 rounded-full bg-[#176B45] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#125637]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Field
              </button>
            </div>

            {farm.fields.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] p-5 text-center text-xs text-[#5D727D]">
                No fields added yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {farm.fields.map((field) => (
                  <div
                    key={field.id}
                    className="rounded-xl border border-[#DCE7E0] bg-[#FAFCFB] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#142B3B]">
                          {field.name}
                        </p>
                        <p className="text-xs text-[#4C626D]">
                          {[
                            field.cropType || 'Crop unspecified',
                            field.variety ? `Variety: ${field.variety}` : null,
                            field.growthStage || null,
                            field.areaAcres !== null ? `${field.areaAcres} Ac` : null,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </p>
                        {field.plantingDate && (
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#5D727D]">
                            <Calendar className="h-3 w-3 text-[#176B45]" />
                            Planted: {formatShortDate(field.plantingDate)}
                          </p>
                        )}
                        {field.notes && (
                          <p className="mt-1 text-xs text-[#5B707A]">{field.notes}</p>
                        )}
                      </div>
                      <FieldStatusPill status={field.status} />
                    </div>
                    <div className="mt-2.5 flex items-center gap-2 border-t border-[#E6EFEA] pt-2">
                      <button
                        type="button"
                        onClick={() => onEditField(field)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#176B45] hover:underline"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteField(field.id)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline"
                      >
                        <Trash2 className="h-3 w-3" />
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Observations tab */}
        {tab === 'observations' && (
          <div className="space-y-3">
            <form
              onSubmit={handleObsSubmit}
              className="space-y-2.5 rounded-xl border border-[#DCE7E0] bg-[#F7FBF8] p-3"
            >
              <p className="text-xs font-bold text-[#142B3B]">
                Add Farm / Field Observation
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  value={obsFieldId}
                  onChange={(e) => setObsFieldId(e.target.value)}
                  className="rounded-lg border border-[#D4E2DA] bg-white px-2.5 py-2 text-xs text-[#142B3B]"
                >
                  <option value="">Whole Farm</option>
                  {farm.fields.map((fl) => (
                    <option key={fl.id} value={fl.id}>
                      {fl.name}
                    </option>
                  ))}
                </select>
                <select
                  value={obsStatus}
                  onChange={(e) => setObsStatus(e.target.value as FieldStatus)}
                  className="rounded-lg border border-[#D4E2DA] bg-white px-2.5 py-2 text-xs text-[#142B3B]"
                >
                  <option value="unassessed">General Note</option>
                  <option value="healthy">Healthy</option>
                  <option value="attention">Needs Attention</option>
                </select>
              </div>
              <textarea
                rows={2}
                value={obsNote}
                onChange={(e) => setObsNote(e.target.value)}
                placeholder="Write a field observation…"
                className="w-full rounded-lg border border-[#D4E2DA] bg-white px-3 py-2 text-xs text-[#142B3B] focus:border-[#176B45] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!obsNote.trim()}
                className="rounded-lg bg-[#176B45] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#125637] disabled:opacity-50"
              >
                Save Observation
              </button>
            </form>

            {observations.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#5D727D]">
                No observations recorded for this farm yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {observations.map((obs) => {
                  const fieldName = obs.fieldId
                    ? farm.fields.find((fl) => fl.id === obs.fieldId)?.name
                    : null;
                  return (
                    <li
                      key={obs.id}
                      className="rounded-xl border border-[#DCE7E0] bg-white p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 font-semibold text-[#142B3B]">
                          <Clock className="h-3.5 w-3.5 text-[#176B45]" />
                          {fieldName ?? 'Whole Farm'}
                        </span>
                        <FieldStatusPill status={obs.statusTag} />
                      </div>
                      <p className="mt-1.5 text-[#384D59]">{obs.note}</p>
                      <p className="mt-1 text-[10px] text-[#738690]">
                        {formatRelativeDate(obs.createdAt)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* Linked Scans & Reports tab */}
        {tab === 'scans' && (
          <div className="space-y-3">
            {unlinkedScans.length > 0 && (
              <div className="space-y-2 rounded-xl border border-[#DCE7E0] bg-[#F7FBF8] p-3">
                <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#142B3B]">
                  <Link2 className="h-3.5 w-3.5 text-[#176B45]" />
                  Link Existing Unassigned Scan
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <select
                    value={linkScanId}
                    onChange={(e) => setLinkScanId(e.target.value)}
                    className="rounded-lg border border-[#D4E2DA] bg-white px-2.5 py-2 text-xs text-[#142B3B]"
                  >
                    <option value="">Choose a scan</option>
                    {unlinkedScans.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fileNames[0] || s.method} ({formatShortDate(s.createdAt)})
                      </option>
                    ))}
                  </select>
                  <select
                    value={linkFieldId}
                    onChange={(e) => setLinkFieldId(e.target.value)}
                    className="rounded-lg border border-[#D4E2DA] bg-white px-2.5 py-2 text-xs text-[#142B3B]"
                  >
                    <option value="">Whole Farm</option>
                    {farm.fields.map((fl) => (
                      <option key={fl.id} value={fl.id}>
                        {fl.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={!linkScanId}
                  onClick={() => {
                    if (!linkScanId) return;
                    onLinkScan(linkScanId, linkFieldId || null);
                    setLinkScanId('');
                  }}
                  className="rounded-lg bg-[#176B45] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#125637] disabled:opacity-50"
                >
                  Link Scan
                </button>
              </div>
            )}

            {linkedScans.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] p-5 text-center">
                <p className="text-xs text-[#5D727D]">
                  No scans linked to this farm yet.
                </p>
                <button
                  type="button"
                  onClick={onGoToScan}
                  className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#176B45] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#125637]"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Scan My Crop
                </button>
              </div>
            ) : (
              <ul className="space-y-2">
                {linkedScans.map((scan) => {
                  const fieldName = scan.fieldId
                    ? farm.fields.find((fl) => fl.id === scan.fieldId)?.name
                    : null;
                  return (
                    <li
                      key={scan.id}
                      className="flex items-center gap-3 rounded-xl border border-[#DCE7E0] bg-white p-2.5 text-xs"
                    >
                      {scan.previewDataUrl ? (
                        <img
                          src={scan.previewDataUrl}
                          alt=""
                          className="h-11 w-14 shrink-0 rounded-lg object-cover ring-1 ring-[#DCE7E0]"
                        />
                      ) : (
                        <span className="flex h-11 w-14 shrink-0 items-center justify-center rounded-lg bg-[#EDF6F0] text-[#176B45]">
                          <Camera className="h-4 w-4" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-[#142B3B]">
                          {scan.fileNames[0] || scan.method}
                        </p>
                        <p className="text-[11px] text-[#5B707A]">
                          {fieldName ?? 'Whole Farm'} • {formatFileSize(scan.totalSizeBytes)}
                        </p>
                        <p className="text-[10px] text-[#738690]">
                          {formatRelativeDate(scan.createdAt)} •{' '}
                          {scan.status === 'sample_preview'
                            ? 'Sample'
                            : 'Pending AI Setup'}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <p className="rounded-xl bg-[#F4F7F5] px-3 py-2 text-[11px] text-[#5D727D]">
              PDF reports will appear here once the reporting backend is enabled.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-xl border border-[#DCE7E0] px-4 py-2 text-sm font-semibold text-[#172B3A] hover:bg-[#F2F7F4]"
        >
          Close
        </button>
      </div>
    </Modal>
  );
}

function FormField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-[#2E4350]">
        {label}
      </span>
      {children}
    </label>
  );
}
