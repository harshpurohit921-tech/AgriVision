import { supabase } from './supabase';
import { getCached, invalidateCache, isCacheFresh, setCached } from './cache';
import activityLeafImg from '../assets/activity-leaf.jpg';
import activityFieldImg from '../assets/activity-field.jpg';
import authWheatImg from '../assets/auth-wheat-field.jpg';

export type ScanMethod = 'single' | 'multiple' | 'live' | 'video';
export type FieldStatus = 'unassessed' | 'healthy' | 'attention';
export type StorageSource = 'supabase' | 'local' | 'sample';

export const CROP_TYPES = [
  'Wheat',
  'Rice',
  'Maize',
  'Cotton',
  'Soybean',
  'Mustard',
  'Sugarcane',
  'Tomato',
  'Potato',
  'Onion',
  'Other',
] as const;

export const GROWTH_STAGES = [
  'Seedling',
  'Vegetative',
  'Tillering',
  'Flowering',
  'Fruiting / Grain Filling',
  'Maturity',
  'Harvest',
] as const;

export const MAX_IMAGE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_VIDEO_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_MULTI_IMAGES = 10;

export interface GeoJsonBoundary {
  type: 'Polygon';
  coordinates: number[][][];
}

export interface ScanFarmLink {
  id: string;
  scanId: string;
  farmId: string;
  fieldId: string | null;
}

export interface FieldRecord {
  id: string;
  farmId: string;
  name: string;
  cropType: string;
  variety: string;
  growthStage: string;
  plantingDate: string; // YYYY-MM-DD or ''
  areaAcres: number | null;
  status: FieldStatus;
  notes: string;
  boundaryGeoJson?: GeoJsonBoundary | null;
  updatedAt: string;
}

export interface FarmRecord {
  id: string;
  name: string;
  subtitle: string;
  location: string;
  totalAreaAcres: number | null;
  notes: string;
  fields: FieldRecord[];
  createdAt: string;
  updatedAt: string;
  isSample?: boolean;
}

export interface ObservationRecord {
  id: string;
  farmId: string;
  fieldId: string | null;
  note: string;
  statusTag: FieldStatus;
  createdAt: string;
  isSample?: boolean;
}

export interface ScanRecord {
  id: string;
  method: ScanMethod;
  fileNames: string[];
  storagePaths?: string[];
  totalSizeBytes: number;
  mediaCount: number;
  cropType: string;
  growthStage: string;
  farmId: string | null;
  fieldId: string | null;
  note: string;
  status: 'pending_backend' | 'completed' | 'failed' | 'sample_preview';
  previewDataUrl?: string | null;
  createdAt: string;
  isSample?: boolean;
}

export interface ReportRecord {
  id: string;
  scanId: string;
  farmId: string | null;
  fieldId: string | null;
  status: 'pending_backend' | 'completed' | 'failed';
  summary: string | null;
  confidence: number | null;
  recommendations: string[];
  pdfStoragePath: string | null;
  createdAt: string;
}

export interface AgriVisionWorkspaceData {
  farms: FarmRecord[];
  observations: ObservationRecord[];
  scans: ScanRecord[];
  reports?: ReportRecord[];
  scanFarmLinks?: ScanFarmLink[];
  source: StorageSource;
  notice?: string;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const time = date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

  if (isToday) return `Today, ${time}`;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear();

  if (isYesterday) return `Yesterday, ${time}`;
  return `${formatShortDate(iso)}, ${time}`;
}

export function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function getFarmBannerImage(index: number): string {
  return index % 2 === 0 ? authWheatImg : activityFieldImg;
}

export function getTotalFarmArea(farm: FarmRecord): number | null {
  const fieldSum = farm.fields.reduce(
    (sum, f) => sum + (f.areaAcres ?? 0),
    0
  );
  if (fieldSum > 0) return Number(fieldSum.toFixed(1));
  if (farm.totalAreaAcres !== null && farm.totalAreaAcres > 0) {
    return Number(farm.totalAreaAcres.toFixed(1));
  }
  return null;
}

export function getFarmCrops(farm: FarmRecord): string[] {
  const set = new Set<string>();
  farm.fields.forEach((f) => {
    if (f.cropType.trim()) set.add(f.cropType.trim());
  });
  return Array.from(set);
}

export function getFarmStatus(farm: FarmRecord): {
  kind: 'empty' | 'healthy' | 'attention' | 'unassessed';
  attentionCount: number;
} {
  if (farm.fields.length === 0) return { kind: 'empty', attentionCount: 0 };
  const attentionCount = farm.fields.filter((f) => f.status === 'attention').length;
  if (attentionCount > 0) return { kind: 'attention', attentionCount };
  const hasHealthy = farm.fields.some((f) => f.status === 'healthy');
  if (hasHealthy) return { kind: 'healthy', attentionCount: 0 };
  return { kind: 'unassessed', attentionCount: 0 };
}

/**
 * Clearly labelled SAMPLE data used strictly when viewing preview mode
 * (`?preview=1` or `/preview`). Never contains fabricated farmer names,
 * live sensor readings, satellite boundaries, or AI diagnoses.
 */
export function getSampleWorkspaceData(): AgriVisionWorkspaceData {
  const now = Date.now();
  const hourAgo = new Date(now - 60 * 60 * 1000).toISOString();
  const dayAgo = new Date(now - 26 * 60 * 60 * 1000).toISOString();

  return {
    source: 'sample',
    farms: [
      {
        id: 'sample-farm-1',
        name: 'Sample Farm 1',
        subtitle: 'Preview placeholder farm record',
        location: 'Sample Region (Placeholder)',
        totalAreaAcres: 26.5,
        notes: 'Clearly labelled sample entry for UI layout preview only.',
        createdAt: dayAgo,
        updatedAt: hourAgo,
        isSample: true,
        fields: [
          {
            id: 'sample-field-a',
            farmId: 'sample-farm-1',
            name: 'Sample Field A',
            cropType: 'Wheat',
            variety: 'Sample Variety',
            growthStage: 'Vegetative',
            plantingDate: '2026-11-10',
            areaAcres: 10.2,
            status: 'attention',
            notes: 'Placeholder monitoring status for preview.',
            updatedAt: hourAgo,
          },
          {
            id: 'sample-field-b',
            farmId: 'sample-farm-1',
            name: 'Sample Field B',
            cropType: 'Wheat',
            variety: 'Sample Variety',
            growthStage: 'Tillering',
            plantingDate: '2026-11-05',
            areaAcres: 8.5,
            status: 'healthy',
            notes: '',
            updatedAt: dayAgo,
          },
          {
            id: 'sample-field-c',
            farmId: 'sample-farm-1',
            name: 'Sample Field C',
            cropType: 'Mustard',
            variety: 'Sample Variety',
            growthStage: 'Flowering',
            plantingDate: '2026-10-22',
            areaAcres: 7.8,
            status: 'healthy',
            notes: '',
            updatedAt: dayAgo,
          },
        ],
      },
      {
        id: 'sample-farm-2',
        name: 'Sample Farm 2',
        subtitle: 'Preview placeholder farm record',
        location: 'Sample Sector (Placeholder)',
        totalAreaAcres: 16.0,
        notes: 'Clearly labelled sample entry for UI layout preview only.',
        createdAt: dayAgo,
        updatedAt: dayAgo,
        isSample: true,
        fields: [
          {
            id: 'sample-field-d',
            farmId: 'sample-farm-2',
            name: 'Sample Field D',
            cropType: 'Wheat',
            variety: '',
            growthStage: 'Vegetative',
            plantingDate: '2026-11-12',
            areaAcres: 8.0,
            status: 'healthy',
            notes: '',
            updatedAt: dayAgo,
          },
          {
            id: 'sample-field-e',
            farmId: 'sample-farm-2',
            name: 'Sample Field E',
            cropType: 'Wheat',
            variety: '',
            growthStage: 'Vegetative',
            plantingDate: '2026-11-14',
            areaAcres: 8.0,
            status: 'unassessed',
            notes: '',
            updatedAt: dayAgo,
          },
        ],
      },
    ],
    observations: [
      {
        id: 'sample-obs-1',
        farmId: 'sample-farm-1',
        fieldId: 'sample-field-a',
        note: 'Sample observation note — placeholder record for preview layout.',
        statusTag: 'attention',
        createdAt: hourAgo,
        isSample: true,
      },
      {
        id: 'sample-obs-2',
        farmId: 'sample-farm-2',
        fieldId: 'sample-field-d',
        note: 'Sample routine field check saved for preview layout.',
        statusTag: 'healthy',
        createdAt: dayAgo,
        isSample: true,
      },
    ],
    scans: [
      {
        id: 'sample-scan-1',
        method: 'single',
        fileNames: ['sample_crop_image.jpg'],
        totalSizeBytes: 2450000,
        mediaCount: 1,
        cropType: 'Wheat',
        growthStage: 'Vegetative',
        farmId: 'sample-farm-1',
        fieldId: 'sample-field-a',
        note: 'Sample scan record (no AI analysis executed).',
        status: 'sample_preview',
        previewDataUrl: activityLeafImg,
        createdAt: hourAgo,
        isSample: true,
      },
    ],
  };
}

function getLocalStorageKey(userId: string): string {
  return `agrivision_workspace_${userId}`;
}

export function readLocalWorkspace(userId: string): AgriVisionWorkspaceData {
  try {
    const raw = window.localStorage.getItem(getLocalStorageKey(userId));
    if (!raw) {
      return { farms: [], observations: [], scans: [], source: 'local' };
    }
    const parsed = JSON.parse(raw) as Partial<AgriVisionWorkspaceData>;
    return {
      farms: Array.isArray(parsed.farms) ? parsed.farms : [],
      observations: Array.isArray(parsed.observations) ? parsed.observations : [],
      scans: Array.isArray(parsed.scans) ? parsed.scans : [],
      source: 'local',
    };
  } catch {
    return { farms: [], observations: [], scans: [], source: 'local' };
  }
}

export function writeLocalWorkspace(
  userId: string,
  data: Pick<AgriVisionWorkspaceData, 'farms' | 'observations' | 'scans'>
): void {
  try {
    // Strip large inline preview data URLs before persisting to avoid quota errors
    const safeScans = data.scans.map((scan) => ({
      ...scan,
      previewDataUrl:
        scan.previewDataUrl && scan.previewDataUrl.length < 180_000
          ? scan.previewDataUrl
          : null,
    }));
    window.localStorage.setItem(
      getLocalStorageKey(userId),
      JSON.stringify({
        farms: data.farms,
        observations: data.observations,
        scans: safeScans,
      })
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

/**
 * Attempts to read user-isolated workspace data from Supabase tables if configured.
 * If Supabase is not configured OR tables are not yet created, honestly falls back
 * to user-isolated browser storage (`agrivision_workspace_<userId>`).
 */
export function invalidateWorkspaceCache(userId?: string | null): void {
  if (userId) {
    invalidateCache(`ws:${userId}`);
    invalidateCache(`dash:${userId}`);
    invalidateCache(`notif:${userId}`);
    invalidateCache(`env:${userId}`);
    invalidateCache(`rep:${userId}`);
  } else {
    invalidateCache();
  }
}

const inFlightWorkspace = new Map<string, Promise<AgriVisionWorkspaceData>>();

/**
 * Synchronous Frame-0 cache reader so navigating to My Farm, Scan, Reports,
 * or Insights renders previously loaded data immediately with zero loading flash.
 */
export function getCachedWorkspaceData(
  userId: string | null,
  previewMode: boolean
): AgriVisionWorkspaceData | null {
  if (previewMode || !userId) return previewMode ? getSampleWorkspaceData() : null;
  return getCached<AgriVisionWorkspaceData>(`ws:${userId}`);
}

/**
 * Non-blocking background prefetcher (called on Home idle or nav hover).
 * No-op if data is already fresh or a request is already in flight.
 */
export function prefetchWorkspaceData(userId: string | null): void {
  if (!userId) return;
  const cacheKey = `ws:${userId}`;
  if (isCacheFresh(cacheKey, 60_000) || inFlightWorkspace.has(cacheKey)) return;
  void loadWorkspaceData(userId, false, false).catch(() => {});
}

export async function loadWorkspaceData(
  userId: string | null,
  previewMode: boolean,
  forceRefresh = false
): Promise<AgriVisionWorkspaceData> {
  if (previewMode || !userId) {
    return getSampleWorkspaceData();
  }

  const cacheKey = `ws:${userId}`;
  if (!forceRefresh) {
    const cached = getCached<AgriVisionWorkspaceData>(cacheKey);
    if (cached) {
      // Stale-while-revalidate: return cached data immediately on Frame 0, and
      // silently refresh in the background if older than the 60s fresh window.
      if (!isCacheFresh(cacheKey, 60_000) && !inFlightWorkspace.has(cacheKey)) {
        const bgPromise = _fetchWorkspaceDataInternal(userId, cacheKey);
        inFlightWorkspace.set(cacheKey, bgPromise);
        bgPromise
          .catch(() => {})
          .finally(() => {
            if (inFlightWorkspace.get(cacheKey) === bgPromise) {
              inFlightWorkspace.delete(cacheKey);
            }
          });
      }
      return cached;
    }
    const inflight = inFlightWorkspace.get(cacheKey);
    if (inflight) return inflight;
  }

  const loaderPromise = _fetchWorkspaceDataInternal(userId, cacheKey);
  inFlightWorkspace.set(cacheKey, loaderPromise);
  try {
    return await loaderPromise;
  } finally {
    if (inFlightWorkspace.get(cacheKey) === loaderPromise) {
      inFlightWorkspace.delete(cacheKey);
    }
  }
}

async function _fetchWorkspaceDataInternal(
  userId: string,
  cacheKey: string
): Promise<AgriVisionWorkspaceData> {

  if (supabase) {
    try {
      const [farmsRes, fieldsRes, obsRes, scansRes, reportsRes, linksRes] = await Promise.all([
        supabase
          .from('farms')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false }),
        supabase.from('fields').select('*').eq('user_id', userId),
        supabase
          .from('observations')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false }),
        supabase
          .from('scans')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false }),
        supabase
          .from('reports')
          .select('id, scan_id, farm_id, field_id, status, summary, confidence, recommendations, pdf_storage_path, created_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false }),
        supabase
          .from('scan_farm_links')
          .select('*')
          .eq('user_id', userId),
      ]);

      const toNumberOrNull = (value: unknown): number | null => {
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        if (typeof value === 'string' && value.trim() !== '') {
          const parsed = Number(value);
          return Number.isFinite(parsed) ? parsed : null;
        }
        return null;
      };

      if (!farmsRes.error && !fieldsRes.error) {
        const fieldsByFarm = new Map<string, FieldRecord[]>();
        (fieldsRes.data ?? []).forEach((row: Record<string, unknown>) => {
          const farmId = String(row.farm_id ?? '');
          const list = fieldsByFarm.get(farmId) ?? [];
          list.push({
            id: String(row.id ?? ''),
            farmId,
            name: String(row.name ?? ''),
            cropType: String(row.crop_type ?? ''),
            variety: String(row.variety ?? ''),
            growthStage: String(row.growth_stage ?? ''),
            plantingDate: String(row.planting_date ?? ''),
            areaAcres: toNumberOrNull(row.area_acres),
            status:
              row.status === 'healthy' || row.status === 'attention'
                ? row.status
                : 'unassessed',
            notes: String(row.notes ?? ''),
            boundaryGeoJson:
              row.boundary_geojson && typeof row.boundary_geojson === 'object'
                ? (row.boundary_geojson as GeoJsonBoundary)
                : null,
            updatedAt: String(row.updated_at ?? row.created_at ?? ''),
          });
          fieldsByFarm.set(farmId, list);
        });

        const farms: FarmRecord[] = (farmsRes.data ?? []).map(
          (row: Record<string, unknown>) => {
            const id = String(row.id ?? '');
            return {
              id,
              name: String(row.name ?? ''),
              subtitle: String(row.subtitle ?? ''),
              location: String(row.location ?? ''),
              totalAreaAcres: toNumberOrNull(row.total_area_acres),
              notes: String(row.notes ?? ''),
              fields: fieldsByFarm.get(id) ?? [],
              createdAt: String(row.created_at ?? ''),
              updatedAt: String(row.updated_at ?? row.created_at ?? ''),
            };
          }
        );

        const observations: ObservationRecord[] = obsRes.error
          ? []
          : (obsRes.data ?? []).map((row: Record<string, unknown>) => ({
              id: String(row.id ?? ''),
              farmId: String(row.farm_id ?? ''),
              fieldId: row.field_id ? String(row.field_id) : null,
              note: String(row.note ?? ''),
              statusTag:
                row.status_tag === 'healthy' || row.status_tag === 'attention'
                  ? row.status_tag
                  : 'unassessed',
              createdAt: String(row.created_at ?? ''),
            }));

        const scans: ScanRecord[] = scansRes.error
          ? []
          : (scansRes.data ?? []).map((row: Record<string, unknown>) => ({
              id: String(row.id ?? ''),
              method:
                row.method === 'multiple' ||
                row.method === 'live' ||
                row.method === 'video'
                  ? row.method
                  : 'single',
              fileNames: Array.isArray(row.file_names)
                ? row.file_names.map(String)
                : [],
              storagePaths: Array.isArray(row.storage_paths)
                ? row.storage_paths.map(String)
                : [],
              totalSizeBytes: toNumberOrNull(row.total_size_bytes) ?? 0,
              mediaCount: toNumberOrNull(row.media_count) ?? 1,
              cropType: String(row.crop_type ?? ''),
              growthStage: String(row.growth_stage ?? ''),
              farmId: row.farm_id ? String(row.farm_id) : null,
              fieldId: row.field_id ? String(row.field_id) : null,
              note: String(row.note ?? ''),
              status:
                row.status === 'completed' || row.status === 'failed'
                  ? row.status
                  : row.status === 'sample_preview'
                  ? 'sample_preview'
                  : 'pending_backend',
              previewDataUrl: null,
              createdAt: String(row.created_at ?? ''),
            }));

        const reportStatusByScan = new Map<string, 'pending_backend' | 'completed' | 'failed'>();
        const reports: ReportRecord[] = reportsRes.error
          ? []
          : (reportsRes.data ?? []).map((row: Record<string, unknown>) => {
              const sid = String(row.scan_id ?? '');
              const st: 'pending_backend' | 'completed' | 'failed' =
                row.status === 'completed' || row.status === 'failed'
                  ? row.status
                  : 'pending_backend';
              if (sid && !reportStatusByScan.has(sid)) {
                reportStatusByScan.set(sid, st);
              }
              return {
                id: String(row.id ?? ''),
                scanId: sid,
                farmId: row.farm_id ? String(row.farm_id) : null,
                fieldId: row.field_id ? String(row.field_id) : null,
                status: st,
                summary: row.summary ? String(row.summary) : null,
              confidence: toNumberOrNull(row.confidence),
              recommendations: Array.isArray(row.recommendations)
                ? row.recommendations.map(String)
                : [],
              pdfStoragePath: row.pdf_storage_path
                ? String(row.pdf_storage_path)
                : null,
              createdAt: String(row.created_at ?? ''),
            };
          });

        const scanFarmLinks: ScanFarmLink[] = linksRes.error
          ? []
          : (linksRes.data ?? []).map((row: Record<string, unknown>) => ({
              id: String(row.id ?? ''),
              scanId: String(row.scan_id ?? ''),
              farmId: String(row.farm_id ?? ''),
              fieldId: row.field_id ? String(row.field_id) : null,
            }));

        // Sync scan status from authoritative persisted reports when available
        scans.forEach((sc) => {
          const repSt = reportStatusByScan.get(sc.id);
          if (repSt && sc.status !== 'sample_preview') {
            sc.status = repSt;
          }
        });

        const result: AgriVisionWorkspaceData = {
          farms,
          observations,
          scans,
          reports,
          scanFarmLinks,
          source: 'supabase',
        };
        setCached(cacheKey, result, 300_000);
        return result;
      }
    } catch {
      // Fall through honestly to local user-isolated storage
    }

    const local = readLocalWorkspace(userId);
    return {
      ...local,
      notice:
        'Database tables (farms, fields, observations, scans) are not available yet. Saving locally for your account in this browser only.',
    };
  }

  const local = readLocalWorkspace(userId);
  return {
    ...local,
    notice:
      'Backend database is not connected yet. Changes are stored locally per signed-in account in this browser only.',
  };
}

export function getScanFarmAssociations(
  scan: ScanRecord | null | undefined,
  workspace: AgriVisionWorkspaceData
): string[] {
  if (!scan) return [];
  const labels: string[] = [];
  const seen = new Set<string>();
  const addPair = (farmId: string | null | undefined, fieldId: string | null | undefined) => {
    if (!farmId) return;
    const key = `${farmId}::${fieldId || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    const farm = workspace.farms.find((f) => f.id === farmId);
    if (!farm) return;
    const field = fieldId ? farm.fields.find((fl) => fl.id === fieldId) : null;
    labels.push(field ? `${farm.name} • ${field.name}` : farm.name);
  };
  addPair(scan.farmId, scan.fieldId);
  (workspace.scanFarmLinks ?? []).forEach((lnk) => {
    if (lnk.scanId === scan.id) {
      addPair(lnk.farmId, lnk.fieldId);
    }
  });
  return labels;
}

export async function saveScanFarmLinks(
  userId: string,
  scanId: string,
  links: Array<{ farmId: string; fieldId: string | null }>
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || links.length === 0) return { ok: true };
  try {
    const rows = links.map((lnk) => ({
      id: makeId('slink'),
      user_id: userId,
      scan_id: scanId,
      farm_id: lnk.farmId,
      field_id: lnk.fieldId,
    }));
    const { error } = await supabase.from('scan_farm_links').insert(rows);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to link farms.' };
  }
}

/**
 * Generates a small compressed thumbnail data URL for image preview history.
 */
export async function createThumbnailDataUrl(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null;
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const maxDim = 220;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(null);
          return;
        }
        ctx.fillStyle = '#F4F7F5';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      } catch {
        URL.revokeObjectURL(url);
        resolve(null);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}
