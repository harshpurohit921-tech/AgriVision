import type { ScanRecord } from './farmData';

export interface ActiveMediaAsset {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  kind: 'image' | 'video';
  previewUrl: string;
  file?: File;
}

export interface AIAnalysisResult {
  engine: string;
  image_dimensions?: { width: number; height: number };
  crop_confirmed?: boolean;
  crop_identification: string;
  farmer_selected_crop?: string | null;
  user_selected_crop?: string | null;
  condition: string;
  health_status?: string;
  health_score_kind?: string | null;
  severity?: string;
  identification_source?: string;
  identification_confidence_label?: string;
  alternative_plants?: string[];
  visible_symptoms?: string[];
  is_healthy: boolean;
  predicted_class: string;
  disease_prediction?: string | null;
  health_score: number | null;
  confidence: number | null;
  status_kind?: string;
  orientation?: string;
  uncertainty: {
    level: string;
    top2_margin?: number;
    normalized_entropy?: number;
    energy_score?: number;
    ood_cosine_similarity?: number | null;
    ood_rejected?: boolean;
    out_of_scope_crop?: boolean;
    insufficient_foliage?: boolean;
    crop_mismatch?: boolean;
  };
  top_predictions: Array<{
    class_name: string;
    crop: string;
    condition: string;
    is_healthy: boolean;
    probability: number;
  }>;
  quality?: {
    quality_score?: number;
    blur_variance: number;
    brightness_mean: number;
    is_sharp: boolean;
    quality_ok: boolean;
    quality_notes: string[];
  };
  live_guidance?: string[];
  stress_assessment: {
    stress_level: string;
    foliage_coverage_percent?: number;
    stress_ratio_percent: number;
    chlorosis_percent: number;
    necrosis_percent: number;
  };
  detections: Array<{
    label: string;
    kind: string;
    severity?: string;
    source?: string;
    bbox_norm: number[];
    contour_norm?: number[][];
    area_percent: number;
  }>;
  reference_contours?: number[][][];
  detection_source?: string;
  detection_message?: string;
  pest_screening?: {
    status: string;
    detected: boolean;
    note: string;
  };
  visual_evidence?: {
    original_oriented_uri?: string;
    detection_overlay_uri?: string;
    segmentation_overlay_uri?: string;
  };
  viewpoint_agreement?: {
    agreeing_views: number;
    total_views: number;
    agreement_ratio: number;
  };
  viewpoint_results?: Array<{
    filename: string;
    weight: number;
    crop_identification: string;
    condition: string;
    is_healthy: boolean;
    confidence: number | null;
    health_score: number | null;
    stress_level: string;
    stress_ratio_percent: number;
    chlorosis_percent?: number;
    necrosis_percent?: number;
    detections_count: number;
    visual_evidence?: {
      detection_overlay_uri?: string;
      segmentation_overlay_uri?: string;
    };
  }>;
  video_metadata?: {
    total_frames: number;
    fps: number;
    duration_seconds: number;
    frames_analyzed: number;
  };
  temporal_comparison?: {
    trend: string;
    first_half_avg_health: number;
    second_half_avg_health: number;
    health_delta: number;
    min_health_score: number;
    max_health_score: number;
    avg_stress_percent: number;
    frame_agreement: string;
  };
  timeline?: Array<{
    frame_index: number;
    timestamp_seconds: number;
    crop_identification?: string;
    condition: string;
    confidence: number | null;
    health_score: number | null;
    stress_ratio_percent: number;
    stress_level: string;
    sharpness?: number;
    detections_count?: number;
    visual_evidence?: {
      detection_overlay_uri?: string;
      segmentation_overlay_uri?: string;
    };
  }>;
  supplementary_plant_id?: {
    plant_name: string;
    confidence_level: 'high' | 'medium' | 'low';
    source: string;
    agrees_with_local_model?: boolean;
  } | null;
  gemini_explanation?: {
    available: boolean;
    used_image_vision?: boolean;
    model?: string | null;
    language?: string;
    supplementary_plant_id?: {
      plant_name: string;
      confidence_level: 'high' | 'medium' | 'low';
      source: string;
      agrees_with_local_model?: boolean;
    } | null;
    visible_symptoms?: string[];
    summary?: string | null;
    reasoning?: string | null;
    recommendations: string[];
    when_to_consult_expert?: string | null;
    error?: string | null;
  };
  limitations: string[];
  input_type_detection?: {
    input_type: 'leaf_photo' | 'drone_aerial' | 'satellite_overhead' | 'unsupported';
    confidence: string;
    reasons: string[];
    pipeline_used: string;
  };
  geospatial_metadata?: {
    available: boolean;
    format: string;
    latitude: number | null;
    longitude: number | null;
    altitude_m: number | null;
    band_count: number;
    has_nir_band: boolean;
    crs: string | null;
    camera_make: string | null;
    camera_model: string | null;
    notes: string[];
  };
  field_indices?: {
    canopy_coverage_percent: number;
    spatial_uniformity_percent: number;
    mean_exg_normalized: number;
    mean_vari_rgb_proxy: number;
    true_ndvi: number | null;
    ndvi_available: boolean;
    low_vigor_zones_count: number;
    total_grid_zones: number;
  } | null;
  multimodal_ready?: {
    modality: string;
    input_type: string;
    compatible_for_fusion: boolean;
    has_geospatial: boolean;
    has_true_ndvi: boolean;
  };
}

export interface ScanSessionPayload {
  scan: ScanRecord;
  media: ActiveMediaAsset[];
  previewMode: boolean;
  aiResult?: AIAnalysisResult | null;
}

const sessions = new Map<string, ScanSessionPayload>();

export function saveScanSession(payload: ScanSessionPayload): void {
  sessions.set(payload.scan.id, payload);
}

export function updateScanSessionResult(scanId: string, aiResult: AIAnalysisResult): void {
  const existing = sessions.get(scanId);
  if (existing) {
    sessions.set(scanId, { ...existing, aiResult });
  }
}

export function getScanSession(scanId: string): ScanSessionPayload | null {
  return sessions.get(scanId) ?? null;
}

export function cloneMediaAssets(
  items: Array<{
    id: string;
    file: File;
    kind: 'image' | 'video';
  }>
): ActiveMediaAsset[] {
  return items.map((item) => ({
    id: item.id,
    name: item.file.name,
    size: item.file.size,
    mimeType: item.file.type || (item.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
    kind: item.kind,
    previewUrl: URL.createObjectURL(item.file),
    file: item.file,
  }));
}
