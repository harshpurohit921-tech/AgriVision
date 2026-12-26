import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Cloud,
  GitCompare,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  Satellite,
} from 'lucide-react';
import { API_BASE_URL, getAccessToken } from '../lib/api';
import type { FarmRecord, FieldRecord } from '../lib/farmData';
import type { Locale } from '../lib/i18n';
import { getInsightsAllText } from '../lib/uiText';

interface SceneSummary {
  id: string;
  datetime: string;
  cloud_cover: number;
  platform: string;
  has_ndvi_bands: boolean;
}

interface SatelliteNDVIResult {
  available: boolean;
  reason?: string;
  message?: string;
  source?: string;
  resolution?: string;
  geometry_source?: 'field_boundary_geojson' | 'farm_gps_point';
  scene_id?: string;
  acquired_at?: string;
  cloud_cover?: number;
  platform?: string;
  bands_used?: { red: string; nir: string };
  mean_ndvi?: number;
  min_ndvi?: number;
  max_ndvi?: number;
  std_ndvi?: number;
  valid_pixel_count?: number;
  health_label?: string;
  distribution?: {
    bare_or_water_pct: number;
    sparse_pct: number;
    moderate_pct: number;
    healthy_pct: number;
  };
  ndvi_overlay_png?: string;
  true_color_png?: string | null;
  bounds?: [[number, number], [number, number]];
  farm_name?: string | null;
  field_name?: string | null;
  scenes: SceneSummary[];
  legend: Array<{ label: string; range: string; color: string }>;
}

interface Props {
  farms: FarmRecord[];
  selectedFarmId: string;
  previewMode: boolean;
  locale: Locale;
  fieldStats: { healthy: number; attention: number; unassessed: number };
}

function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function SatelliteNDVIPanel({
  farms,
  selectedFarmId,
  previewMode,
  locale,
  fieldStats,
}: Props) {
  const [selectedFieldId, setSelectedFieldId] = useState<string>('');
  const [selectedSceneId, setSelectedSceneId] = useState<string>('');
  const [compareSceneId, setCompareSceneId] = useState<string>('');
  const [compareOpen, setCompareOpen] = useState(false);

  const [data, setData] = useState<SatelliteNDVIResult | null>(null);
  const [compareData, setCompareData] = useState<SatelliteNDVIResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [compareLoading, setCompareLoading] = useState(false);
  const [viewMode, setViewMode] = useState<'ndvi' | 'rgb' | 'both'>('both');

  const tr = useMemo(() => {
    if (locale === 'hi') {
      return {
        title: 'फसल स्वास्थ्य और सैटेलाइट जानकारी',
        liveBadge: 'Sentinel-2 लाइव',
        previewBadge: 'नमूना पूर्वावलोकन',
        pendingBadge: 'सैटेलाइट',
        refresh: 'ताज़ा करें',
        fieldLabel: 'भूखंड चुनें',
        allFarmOption: 'खेत स्थान (GPS / पहला भूखंड)',
        sceneLabel: 'इमेजरी तिथि',
        compareBtn: 'तुलना करें',
        hideCompare: 'तुलना बंद करें',
        compareDateLabel: 'पुरानी तिथि से तुलना',
        sourceLabel: 'स्रोत',
        dateLabel: 'तिथि',
        cloudLabel: 'बादल',
        resLabel: 'रेज़ोल्यूशन',
        bandsLabel: 'बैंड',
        pixelsLabel: 'पिक्सेल',
        meanNdvi: 'औसत NDVI',
        rangeNdvi: 'रेंज (न्यून–अधिक)',
        boundaryTag: 'वास्तविक GeoJSON सीमा',
        gpsTag: 'खेत GPS बिंदु (~400 मी. क्षेत्र)',
        healthy: 'स्वस्थ',
        attention: 'ध्यान चाहिए',
        unassessed: 'अमूल्यांकित',
        loadingMsg: 'Sentinel-2 L2A उपग्रह चित्र और Red/NIR बैंड लोड हो रहे हैं…',
        noFarmsMsg: 'वास्तविक Sentinel-2 NDVI देखने के लिए पहले "मेरा खेत" में एक खेत और GPS स्थान या सीमा जोड़ें।',
        previewTitle: 'सैटेलाइट NDVI पूर्वावलोकन',
        previewBody: 'पूर्वावलोकन मोड में नकली उपग्रह चित्र या काल्पनिक NDVI मान नहीं दिखाए जाते।',
        rgbView: 'सैटेलाइट RGB',
        ndviView: 'NDVI ओवरले',
        bothView: 'दोनों',
        legendTitle: 'वनस्पति स्वास्थ्य संकेत',
      };
    }
    if (locale === 'mr') {
      return {
        title: 'पीक आरोग्य आणि उपग्रह माहिती',
        liveBadge: 'Sentinel-2 लाइव्ह',
        previewBadge: 'नमुना पूर्वावलोकन',
        pendingBadge: 'उपग्रह',
        refresh: 'ताजे करा',
        fieldLabel: 'प्लॉट निवडा',
        allFarmOption: 'शेत स्थान (GPS / पहिला प्लॉट)',
        sceneLabel: 'प्रतिमा तारीख',
        compareBtn: 'तुलना करा',
        hideCompare: 'तुलना बंद करा',
        compareDateLabel: 'मागील तारखेशी तुलना',
        sourceLabel: 'स्रोत',
        dateLabel: 'तारीख',
        cloudLabel: 'ढग',
        resLabel: 'रिझोल्यूशन',
        bandsLabel: 'बँड्स',
        pixelsLabel: 'पिक्सेल',
        meanNdvi: 'सरासरी NDVI',
        rangeNdvi: 'मर्यादा (किमान–कमाल)',
        boundaryTag: 'खरी GeoJSON सीमा',
        gpsTag: 'शेत GPS बिंदू (~400 मी. क्षेत्र)',
        healthy: 'निरोगी',
        attention: 'लक्ष द्या',
        unassessed: 'तपासलेले नाही',
        loadingMsg: 'Sentinel-2 L2A उपग्रह प्रतिमा आणि Red/NIR बँड्स लोड होत आहेत…',
        noFarmsMsg: 'खरे Sentinel-2 NDVI पाहण्यासाठी आधी "माझे शेत" मध्ये शेत आणि GPS किंवा सीमा जोडा.',
        previewTitle: 'उपग्रह NDVI पूर्वावलोकन',
        previewBody: 'पूर्वावलोकन मोडमध्ये बनावट उपग्रह प्रतिमा किंवा काल्पनिक NDVI मूल्ये दाखवली जात नाहीत.',
        rgbView: 'उपग्रह RGB',
        ndviView: 'NDVI ओव्हरले',
        bothView: 'दोन्ही',
        legendTitle: 'वनस्पती आरोग्य निर्देशक',
      };
    }
    return {
      title: getInsightsAllText(locale).cropSatTitle,
      liveBadge: 'Sentinel-2 Live',
      previewBadge: 'Sample Preview',
      pendingBadge: 'Satellite',
      refresh: 'Refresh',
      fieldLabel: 'Field',
      allFarmOption: 'Farm default (boundary / GPS)',
      sceneLabel: 'Imagery Date',
      compareBtn: 'Compare Dates',
      hideCompare: 'Hide Comparison',
      compareDateLabel: 'Compare with',
      sourceLabel: 'Source',
      dateLabel: 'Acquired',
      cloudLabel: 'Cloud Cover',
      resLabel: 'Resolution',
      bandsLabel: 'Bands',
      pixelsLabel: 'Valid Pixels',
      meanNdvi: 'Mean NDVI',
      rangeNdvi: 'Range (Min–Max)',
      boundaryTag: 'Exact GeoJSON Boundary',
      gpsTag: 'Farm GPS Area (~400 m window)',
      healthy: 'Healthy',
      attention: 'Attention',
      unassessed: 'Unassessed',
      loadingMsg: 'Fetching real Sentinel-2 L2A Red (B04) & NIR (B08) satellite bands…',
      noFarmsMsg: 'Add a farm with GPS coordinates or draw a field boundary in My Farm to load live Sentinel-2 NDVI imagery.',
      previewTitle: 'Satellite NDVI Preview',
      previewBody: 'Live satellite imagery and NDVI values are intentionally not fabricated in preview mode. Sign in and select a saved farm/field boundary.',
      rgbView: 'True Color RGB',
      ndviView: 'NDVI Overlay',
      bothView: 'Side by Side',
      legendTitle: 'Vegetation Health Legend',
    };
  }, [locale]);

  const scopedFarms = useMemo(
    () => (selectedFarmId === 'all' ? farms : farms.filter((f) => f.id === selectedFarmId)),
    [farms, selectedFarmId]
  );

  const availableFields = useMemo(() => {
    const list: Array<{ farm: FarmRecord; field: FieldRecord }> = [];
    for (const farm of scopedFarms) {
      for (const field of farm.fields) {
        list.push({ farm, field });
      }
    }
    return list;
  }, [scopedFarms]);

  // Reset field selection when farm filter changes
  useEffect(() => {
    if (selectedFieldId && !availableFields.some((x) => x.field.id === selectedFieldId)) {
      setSelectedFieldId('');
    }
    setSelectedSceneId('');
    setCompareSceneId('');
    setCompareData(null);
    setCompareOpen(false);
  }, [selectedFarmId, availableFields.length]);

  const fetchSatellite = useCallback(
    async (opts?: { sceneId?: string; isCompare?: boolean }) => {
      if (previewMode) return;
      const targetFarmId =
        selectedFarmId !== 'all' ? selectedFarmId : scopedFarms[0]?.id ?? '';
      if (!targetFarmId && !selectedFieldId) {
        setData(null);
        return;
      }
      const token = await getAccessToken();
      if (!token) return;

      if (opts?.isCompare) setCompareLoading(true);
      else setLoading(true);

      try {
        const params = new URLSearchParams();
        if (selectedFieldId) params.set('field_id', selectedFieldId);
        else if (targetFarmId) params.set('farm_id', targetFarmId);
        if (opts?.sceneId) params.set('scene_id', opts.sceneId);

        const res = await fetch(`${API_BASE_URL}/api/v1/intelligence/satellite?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json();
        const payload = json?.data as SatelliteNDVIResult | undefined;
        if (!res.ok || !payload) {
          const errObj: SatelliteNDVIResult = {
            available: false,
            reason: 'api_error',
            message: json?.detail || json?.message || 'Satellite API request failed.',
            scenes: [],
            legend: [],
          };
          if (opts?.isCompare) setCompareData(errObj);
          else setData(errObj);
          return;
        }
        if (opts?.isCompare) setCompareData(payload);
        else setData(payload);
      } catch (err) {
        const errObj: SatelliteNDVIResult = {
          available: false,
          reason: 'network_error',
          message: `Could not connect to backend satellite endpoint: ${String(err)}`,
          scenes: [],
          legend: [],
        };
        if (opts?.isCompare) setCompareData(errObj);
        else setData(errObj);
      } finally {
        if (opts?.isCompare) setCompareLoading(false);
        else setLoading(false);
      }
    },
    [previewMode, selectedFarmId, selectedFieldId, scopedFarms]
  );

  useEffect(() => {
    if (!previewMode && scopedFarms.length > 0) {
      void fetchSatellite({ sceneId: selectedSceneId || undefined });
    }
  }, [previewMode, selectedFarmId, selectedFieldId, selectedSceneId, scopedFarms.length]);

  useEffect(() => {
    if (compareOpen && compareSceneId) {
      void fetchSatellite({ sceneId: compareSceneId, isCompare: true });
    }
  }, [compareOpen, compareSceneId]);

  return (
    <section
      className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.05)] sm:p-5"
      aria-label="Crop Health Intelligence"
    >
      {/* Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold text-[#142B3B]">{tr.title}</h2>
          {previewMode ? (
            <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#7A4B11] ring-1 ring-[#EAD08B]">
              {tr.previewBadge}
            </span>
          ) : data?.available ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F6EE] px-2 py-0.5 text-[10px] font-semibold text-[#176B45] ring-1 ring-[#BCE0C9]">
              <Satellite className="h-3 w-3" />
              {tr.liveBadge}
            </span>
          ) : (
            <span className="rounded-full bg-[#EEF3F8] px-2 py-0.5 text-[10px] font-semibold text-[#3C5873]">
              {tr.pendingBadge}
            </span>
          )}
        </div>

        {!previewMode && scopedFarms.length > 0 && (
          <button
            type="button"
            onClick={() => void fetchSatellite({ sceneId: selectedSceneId || undefined })}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-full border border-[#D4E2DA] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#176B45] hover:bg-[#F2F8F4] disabled:opacity-60"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            {tr.refresh}
          </button>
        )}
      </div>

      {/* Field & Historical Scene Controls */}
      {!previewMode && scopedFarms.length > 0 && (
        <div className="mb-3 flex flex-wrap items-end gap-2.5">
          {availableFields.length > 0 && (
            <div className="min-w-[180px] flex-1">
              <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[#5B707A]">
                {tr.fieldLabel}
              </label>
              <select
                value={selectedFieldId}
                onChange={(e) => {
                  setSelectedFieldId(e.target.value);
                  setSelectedSceneId('');
                }}
                className="w-full rounded-lg border border-[#D4E2DA] bg-[#F8FBF9] px-2.5 py-1.5 text-xs font-medium text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
              >
                <option value="">{tr.allFarmOption}</option>
                {availableFields.map(({ farm, field }) => (
                  <option key={field.id} value={field.id}>
                    {farm.name} — {field.name} {field.boundaryGeoJson ? '⬡' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {data?.scenes && data.scenes.length > 1 && (
            <div className="min-w-[175px]">
              <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[#5B707A]">
                {tr.sceneLabel}
              </label>
              <select
                value={selectedSceneId || data.scene_id || ''}
                onChange={(e) => setSelectedSceneId(e.target.value)}
                className="w-full rounded-lg border border-[#D4E2DA] bg-[#F8FBF9] px-2.5 py-1.5 text-xs font-medium text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none"
              >
                {data.scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {fmtDate(s.datetime)} • {s.cloud_cover}% cloud
                  </option>
                ))}
              </select>
            </div>
          )}

          {data?.scenes && data.scenes.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const next = !compareOpen;
                setCompareOpen(next);
                if (next && !compareSceneId) {
                  const other = data.scenes.find((s) => s.id !== (selectedSceneId || data.scene_id));
                  if (other) setCompareSceneId(other.id);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                compareOpen
                  ? 'border-[#176B45] bg-[#E8F6EE] text-[#176B45]'
                  : 'border-[#D4E2DA] bg-white text-[#2E4350] hover:bg-[#F4F8F6]'
              }`}
            >
              <GitCompare className="h-3.5 w-3.5" />
              {compareOpen ? tr.hideCompare : tr.compareBtn}
            </button>
          )}
        </div>
      )}

      {/* Preview Mode */}
      {previewMode ? (
        <div className="rounded-xl border border-dashed border-[#C7DBD0] bg-gradient-to-br from-[#F4FAF6] via-[#F7FBF8] to-[#ECF6EF] p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-[#176B45] shadow-2xs ring-1 ring-[#DCE7E0]">
                <Satellite className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-bold text-[#142B3B]">{tr.previewTitle}</p>
                <p className="mt-0.5 max-w-lg text-xs leading-relaxed text-[#526471]">
                  {tr.previewBody}
                </p>
              </div>
            </div>
            <FieldPills fieldStats={fieldStats} tr={tr} />
          </div>
        </div>
      ) : scopedFarms.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#C7DBD0] bg-[#F7FBF8] p-4 text-xs leading-relaxed text-[#526471]">
          {tr.noFarmsMsg}
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center gap-2.5 rounded-xl border border-[#DCE7E0] bg-[#F7FBF8] px-4 py-10 text-xs font-medium text-[#3B5563]">
          <Loader2 className="h-4 w-4 animate-spin text-[#176B45]" />
          <span>{tr.loadingMsg}</span>
        </div>
      ) : data?.available ? (
        <div className="space-y-3.5">
          {/* Metrics + View toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#DCE7E0] bg-[#F6FBF8] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#5B707A]">
                  {tr.meanNdvi}
                </p>
                <p className="text-lg font-extrabold leading-tight text-[#142B3B]">
                  {data.mean_ndvi?.toFixed(3)}{' '}
                  <span className="text-xs font-semibold text-[#176B45]">
                    • {data.health_label}
                  </span>
                </p>
              </div>
              <div className="border-l border-[#D8E5DD] pl-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#5B707A]">
                  {tr.rangeNdvi}
                </p>
                <p className="text-xs font-bold text-[#2E4350]">
                  {data.min_ndvi?.toFixed(2)} – {data.max_ndvi?.toFixed(2)}
                </p>
              </div>
              <div className="hidden border-l border-[#D8E5DD] pl-3 sm:block">
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#176B45] ring-1 ring-[#CDE6D6]">
                  <MapPin className="h-3 w-3" />
                  {data.geometry_source === 'field_boundary_geojson' ? tr.boundaryTag : tr.gpsTag}
                </span>
              </div>
            </div>

            <div className="inline-flex rounded-lg border border-[#D4E2DA] bg-white p-0.5 text-[11px] font-semibold">
              {(['both', 'ndvi', 'rgb'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setViewMode(m)}
                  className={`rounded-md px-2 py-1 transition ${
                    viewMode === m ? 'bg-[#176B45] text-white' : 'text-[#425763] hover:bg-[#F2F7F4]'
                  }`}
                >
                  {m === 'both' ? tr.bothView : m === 'ndvi' ? tr.ndviView : tr.rgbView}
                </button>
              ))}
            </div>
          </div>

          {/* Real Satellite Raster Images */}
          <div className={`grid gap-3 ${viewMode === 'both' && data.true_color_png ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
            {(viewMode === 'both' || viewMode === 'rgb') && data.true_color_png && (
              <figure className="overflow-hidden rounded-xl border border-[#DCE7E0] bg-[#0F1F18]">
                <img
                  src={data.true_color_png}
                  alt="Sentinel-2 True Color RGB satellite imagery"
                  className="aspect-square max-h-72 w-full object-contain"
                  style={{ imageRendering: 'pixelated' }}
                />
                <figcaption className="flex items-center justify-between bg-white px-3 py-1.5 text-[11px] font-medium text-[#3B5563]">
                  <span className="inline-flex items-center gap-1">
                    <Layers className="h-3 w-3 text-[#176B45]" /> {tr.rgbView}
                  </span>
                  <span>{fmtDate(data.acquired_at)}</span>
                </figcaption>
              </figure>
            )}

            {(viewMode === 'both' || viewMode === 'ndvi') && data.ndvi_overlay_png && (
              <figure className="overflow-hidden rounded-xl border border-[#DCE7E0] bg-[#14231C]">
                <img
                  src={data.ndvi_overlay_png}
                  alt="Sentinel-2 calculated NDVI vegetation overlay"
                  className="aspect-square max-h-72 w-full object-contain"
                  style={{ imageRendering: 'pixelated' }}
                />
                <figcaption className="flex items-center justify-between bg-white px-3 py-1.5 text-[11px] font-medium text-[#3B5563]">
                  <span className="inline-flex items-center gap-1">
                    <Satellite className="h-3 w-3 text-[#176B45]" /> {tr.ndviView} (B08−B04)/(B08+B04)
                  </span>
                  <span>{data.mean_ndvi?.toFixed(3)}</span>
                </figcaption>
              </figure>
            )}
          </div>

          {/* Historical Date Comparison */}
          {compareOpen && (
            <div className="rounded-xl border border-[#CFE0D5] bg-[#F4F9F6] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#142B3B]">
                  <GitCompare className="h-3.5 w-3.5 text-[#176B45]" />
                  {tr.compareDateLabel}
                </span>
                <select
                  value={compareSceneId}
                  onChange={(e) => setCompareSceneId(e.target.value)}
                  className="rounded-lg border border-[#D4E2DA] bg-white px-2 py-1 text-xs font-medium text-[#142B3B]"
                >
                  {data.scenes
                    .filter((s) => s.id !== (selectedSceneId || data.scene_id))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {fmtDate(s.datetime)} • {s.cloud_cover}% cloud
                      </option>
                    ))}
                </select>
              </div>
              {compareLoading ? (
                <div className="flex items-center gap-2 py-4 text-xs text-[#425763]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#176B45]" />
                  <span>{tr.loadingMsg}</span>
                </div>
              ) : compareData?.available ? (
                <div className="grid items-center gap-3 sm:grid-cols-2">
                  <div className="flex items-center gap-3 rounded-lg bg-white p-2 ring-1 ring-[#DCE7E0]">
                    {compareData.ndvi_overlay_png && (
                      <img
                        src={compareData.ndvi_overlay_png}
                        alt="Comparison Sentinel-2 NDVI"
                        className="h-20 w-20 rounded object-contain bg-[#14231C]"
                        style={{ imageRendering: 'pixelated' }}
                      />
                    )}
                    <div className="text-xs">
                      <p className="font-bold text-[#142B3B]">{fmtDate(compareData.acquired_at)}</p>
                      <p className="text-[#176B45] font-semibold">
                        NDVI: {compareData.mean_ndvi?.toFixed(3)} ({compareData.health_label})
                      </p>
                      <p className="text-[11px] text-[#60747E]">
                        {tr.cloudLabel}: {compareData.cloud_cover}%
                      </p>
                    </div>
                  </div>
                  <div className="text-xs text-[#2E4350]">
                    <p className="font-semibold">
                      Δ NDVI:{' '}
                      <span
                        className={
                          (data.mean_ndvi ?? 0) - (compareData.mean_ndvi ?? 0) >= 0
                            ? 'text-[#15803D]'
                            : 'text-[#B45309]'
                        }
                      >
                        {((data.mean_ndvi ?? 0) - (compareData.mean_ndvi ?? 0) >= 0 ? '+' : '')}
                        {((data.mean_ndvi ?? 0) - (compareData.mean_ndvi ?? 0)).toFixed(3)}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#526471]">
                      {fmtDate(compareData.acquired_at)} → {fmtDate(data.acquired_at)}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#7A4B11]">{compareData?.message}</p>
              )}
            </div>
          )}

          {/* Vegetation Health Distribution Bar */}
          {data.distribution && (
            <div className="space-y-1.5">
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#EDF2EF]">
                <div style={{ width: `${data.distribution.bare_or_water_pct}%`, backgroundColor: '#8B5A2B' }} />
                <div style={{ width: `${data.distribution.sparse_pct}%`, backgroundColor: '#EAB308' }} />
                <div style={{ width: `${data.distribution.moderate_pct}%`, backgroundColor: '#84CC16' }} />
                <div style={{ width: `${data.distribution.healthy_pct}%`, backgroundColor: '#15803D' }} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#425763]">
                {data.legend.map((stop, i) => {
                  const pcts = [
                    data.distribution!.bare_or_water_pct,
                    data.distribution!.sparse_pct,
                    data.distribution!.moderate_pct,
                    data.distribution!.healthy_pct,
                  ];
                  return (
                    <span key={stop.label} className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: stop.color }} />
                      <span>
                        {stop.label} ({stop.range}): <strong>{pcts[i]}%</strong>
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Verified Metadata Footer */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#EFF4F1] pt-2.5 text-[11px] text-[#5B707A]">
            <span className="inline-flex items-center gap-1">
              <Satellite className="h-3 w-3" /> {tr.sourceLabel}: <strong>{data.source}</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3 w-3" /> {tr.dateLabel}: <strong>{fmtDate(data.acquired_at)}</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Cloud className="h-3 w-3" /> {tr.cloudLabel}: <strong>{data.cloud_cover}%</strong>
            </span>
            <span>
              {tr.resLabel}: <strong>{data.resolution}</strong>
            </span>
            <span>
              {tr.bandsLabel}: <strong>B04 / B08</strong>
            </span>
            <span>
              {tr.pixelsLabel}: <strong>{data.valid_pixel_count?.toLocaleString()}</strong>
            </span>
            <span className="font-mono text-[10px] text-[#7A8E98]">{data.scene_id}</span>
          </div>
        </div>
      ) : (
        /* Honest Unavailable / Cloud Cover / Missing Boundary State */
        <div className="rounded-xl border border-dashed border-[#D8C7A1] bg-[#FFFBF2] p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#B47A1E] shadow-2xs ring-1 ring-[#EAD8AF]">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-bold text-[#142B3B]">
                  {data?.reason === 'no_location'
                    ? 'Location or Field Boundary Required'
                    : data?.reason === 'no_clear_imagery'
                    ? 'No Clear Satellite Imagery Available'
                    : 'Satellite Imagery Unavailable'}
                </p>
                <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-[#5E4A22]">
                  {data?.message || 'Unable to fetch Sentinel-2 NDVI data for the selected farm or field.'}
                </p>
              </div>
            </div>
            <FieldPills fieldStats={fieldStats} tr={tr} />
          </div>
        </div>
      )}
    </section>
  );
}

function FieldPills({
  fieldStats,
  tr,
}: {
  fieldStats: { healthy: number; attention: number; unassessed: number };
  tr: { healthy: string; attention: string; unassessed: string };
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#176B45] ring-1 ring-[#CDE6D6]">
        {fieldStats.healthy} {tr.healthy}
      </span>
      <span className="rounded-full bg-[#FFF5DA] px-3 py-1 text-xs font-semibold text-[#7A4B11] ring-1 ring-[#F0D589]">
        {fieldStats.attention} {tr.attention}
      </span>
      <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#526471] ring-1 ring-[#DCE7E0]">
        {fieldStats.unassessed} {tr.unassessed}
      </span>
    </div>
  );
}
