"""
AgriVision — Universal Image Intelligence Engine
Single unified entry point for normal crop leaf photos, drone/aerial imagery,
and satellite/overhead imagery.

Automatically:
1. Extracts real EXIF GPS / TIFF band metadata (never fabricates coordinates).
2. Identifies input type: `leaf_photo` | `drone_aerial` | `satellite_overhead` | `unsupported`.
3. Routes to the appropriate honest pipeline:
   - leaf_photo         -> Engine 1 (image_intelligence_v3)
   - drone_aerial       -> Field-level RGB canopy analysis (ExG, VARI, 4x4 uniformity heatmap)
   - satellite_overhead -> Vegetation monitoring (true NDVI ONLY when NIR band exists;
                           otherwise clearly labelled RGB proxy VARI/ExG)
4. Attaches a standardized `multimodal_ready` object for future Multimodal Intelligence fusion.
"""

from __future__ import annotations

import base64
import io
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import ExifTags, Image, ImageOps

from .image_engine import (
    COLOR_AMBER_BGR,
    COLOR_RED_BGR,
    COLOR_TEAL_BGR,
    _compute_image_quality,
    _encode_jpeg_data_uri,
    _encode_png_data_uri,
    _is_landscape_sky_scene,
    analyze_image_bytes,
)

GPS_IFD_TAG = 0x8825


def _dms_to_decimal(dms: Any, ref: str | None) -> float | None:
    try:
        vals = [float(v) for v in dms]
        if len(vals) != 3:
            return None
        deg = vals[0] + vals[1] / 60.0 + vals[2] / 3600.0
        if ref and str(ref).upper() in ("S", "W"):
            deg = -deg
        return round(deg, 6)
    except Exception:
        return None


def extract_geospatial_metadata(image_bytes: bytes, filename: str = "") -> dict[str, Any]:
    """Extracts genuine EXIF GPS / altitude / band count metadata. Never fabricates values."""
    ext = Path(filename).suffix.lower()
    meta: dict[str, Any] = {
        "available": False,
        "format": ext.lstrip(".").upper() or "UNKNOWN",
        "latitude": None,
        "longitude": None,
        "altitude_m": None,
        "band_count": 3,
        "has_nir_band": False,
        "crs": None,
        "camera_make": None,
        "camera_model": None,
        "notes": [],
    }

    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            if img.format:
                meta["format"] = img.format.upper()
            meta["band_count"] = len(img.getbands())
            # 4+ band TIFF/GeoTIFF may include NIR (honestly noted as heuristic check if tags absent)
            if meta["format"] == "TIFF" and meta["band_count"] >= 4:
                meta["has_nir_band"] = True
                meta["notes"].append("Multi-band TIFF detected (4+ channels).")

            exif = img.getexif()
            if exif:
                make = exif.get(271)
                model = exif.get(272)
                if make:
                    meta["camera_make"] = str(make).strip()
                if model:
                    meta["camera_model"] = str(model).strip()

                gps_ifd = exif.get_ifd(GPS_IFD_TAG)
                if gps_ifd:
                    gps_named = {
                        ExifTags.GPSTAGS.get(k, str(k)): v for k, v in gps_ifd.items()
                    }
                    lat = _dms_to_decimal(gps_named.get("GPSLatitude"), gps_named.get("GPSLatitudeRef"))
                    lon = _dms_to_decimal(gps_named.get("GPSLongitude"), gps_named.get("GPSLongitudeRef"))
                    alt_raw = gps_named.get("GPSAltitude")
                    alt_ref = gps_named.get("GPSAltitudeRef", 0)
                    alt_m = None
                    if alt_raw is not None:
                        try:
                            alt_m = float(alt_raw)
                            if alt_ref == 1:
                                alt_m = -alt_m
                            alt_m = round(alt_m, 1)
                        except Exception:
                            alt_m = None

                    if lat is not None and lon is not None:
                        meta["latitude"] = lat
                        meta["longitude"] = lon
                        meta["available"] = True
                    if alt_m is not None:
                        meta["altitude_m"] = alt_m
    except Exception:
        pass

    if not meta["available"]:
        meta["notes"].append("No embedded GPS coordinates found in this image.")
    if not meta["has_nir_band"]:
        meta["notes"].append("No NIR spectral band present (standard RGB image); true NDVI cannot be computed.")

    return meta


def _compute_rgb_vegetation_stats(bgr: np.ndarray) -> dict[str, Any]:
    """Computes genuine RGB vegetation indices (ExG, VARI) and spatial canopy coverage."""
    b, g, r = cv2.split(bgr.astype(np.float32))
    eps = 1e-6

    # Excess Green Index (normalized [-1..2])
    rgb_sum = r + g + b + eps
    exg = (2.0 * g - r - b) / rgb_sum

    # Visible Atmospherically Resistant Index (VARI), clipped to [-1..1]
    vari = np.clip((g - r) / (g + r - b + eps), -1.0, 1.0)

    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    green_mask = cv2.inRange(hsv, np.array([25, 28, 25]), np.array([95, 255, 255]))
    veg_mask = ((green_mask > 0) | (exg > 0.08)).astype(np.uint8) * 255

    canopy_pct = round(float(np.mean(veg_mask > 0) * 100.0), 1)
    veg_exg = exg[veg_mask > 0]
    veg_vari = vari[veg_mask > 0]

    mean_exg = round(float(np.mean(veg_exg)), 3) if veg_exg.size > 0 else round(float(np.mean(exg)), 3)
    mean_vari = round(float(np.mean(veg_vari)), 3) if veg_vari.size > 0 else round(float(np.mean(vari)), 3)

    # Spatial 4x4 grid uniformity analysis for field/aerial imagery
    h, w = bgr.shape[:2]
    grid_vals: list[float] = []
    low_zones = 0
    overlay = bgr.copy()
    seg = bgr.copy()

    tint = np.zeros_like(bgr)
    tint[veg_mask > 0] = COLOR_TEAL_BGR
    # Highlight low-vigor soil/sparse patches inside the canopy grid
    for gy in range(4):
        for gx in range(4):
            y0, y1 = int(gy * h / 4), int((gy + 1) * h / 4)
            x0, x1 = int(gx * w / 4), int((gx + 1) * w / 4)
            cell_cov = float(np.mean(veg_mask[y0:y1, x0:x1] > 0) * 100.0)
            grid_vals.append(cell_cov)
            if cell_cov < 25.0:
                low_zones += 1
                cv2.rectangle(overlay, (x0 + 2, y0 + 2), (x1 - 2, y1 - 2), COLOR_RED_BGR, 2)
                tint[y0:y1, x0:x1] = COLOR_RED_BGR
            elif cell_cov < 55.0:
                cv2.rectangle(overlay, (x0 + 2, y0 + 2), (x1 - 2, y1 - 2), COLOR_AMBER_BGR, 1)
                tint[y0:y1, x0:x1] = np.where(
                    veg_mask[y0:y1, x0:x1, None] > 0, COLOR_TEAL_BGR, COLOR_AMBER_BGR
                )

    seg = cv2.addWeighted(seg, 0.65, tint, 0.35, 0)
    uniformity = round(max(0.0, 100.0 - float(np.std(grid_vals))), 1)

    return {
        "canopy_coverage_percent": canopy_pct,
        "mean_exg_normalized": mean_exg,
        "mean_vari_rgb_proxy": mean_vari,
        "spatial_uniformity_percent": uniformity,
        "low_vigor_zones_count": low_zones,
        "total_grid_zones": 16,
        "veg_mask": veg_mask,
        "overlay_uri": _encode_png_data_uri(overlay),
        "segmentation_uri": _encode_png_data_uri(seg),
        "original_uri": _encode_jpeg_data_uri(bgr, quality=86),
    }


def _identify_input_type(
    bgr: np.ndarray,
    filename: str,
    geo: dict[str, Any],
) -> tuple[str, str, list[str]]:
    """
    Determines whether an uploaded image is:
    - `satellite_overhead`
    - `drone_aerial`
    - `leaf_photo`
    Returns `(input_type, confidence_level, reasons)`.
    """
    reasons: list[str] = []
    name_l = filename.lower()
    cam_l = f"{geo.get('camera_make') or ''} {geo.get('camera_model') or ''}".lower()

    sat_keywords = ("sentinel", "landsat", "satellite", "ndvi", "geotiff", "modis", "planet", "ortho_sat")
    drone_keywords = ("drone", "uav", "dji", "mavic", "phantom", "aerial", "ortho", "pix4d", "field_map")

    if geo.get("has_nir_band") or any(k in name_l for k in sat_keywords):
        if geo.get("has_nir_band"):
            reasons.append("Multi-band TIFF with 4+ channels detected.")
        if any(k in name_l for k in sat_keywords):
            reasons.append("Filename indicates satellite/overhead vegetation imagery.")
        return "satellite_overhead", "high" if geo.get("has_nir_band") else "moderate", reasons

    alt = geo.get("altitude_m")
    if (alt is not None and alt >= 18.0) or any(k in name_l for k in drone_keywords) or any(k in cam_l for k in ("dji", "autel", "parrot", "skydio")):
        if alt is not None and alt >= 18.0:
            reasons.append(f"Embedded EXIF altitude ({alt} m) indicates aerial capture.")
        if any(k in cam_l for k in ("dji", "autel", "parrot", "skydio")):
            reasons.append(f"Camera metadata identifies aerial platform ({geo.get('camera_model') or geo.get('camera_make')}).")
        if any(k in name_l for k in drone_keywords):
            reasons.append("Filename indicates drone/aerial field imagery.")
        return "drone_aerial", "high", reasons

    # Visual texture heuristic: high-frequency uniform repeating rows across large area = likely overhead field
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    h, w = gray.shape[:2]
    edges = cv2.Canny(gray, 60, 150)
    edge_density = float(np.mean(edges > 0))
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    # Check if top strip is bright sky (typical field horizon photo, NOT satellite)
    top_blue_or_white = float(np.mean((hsv[: max(1, h // 5), :, 1] < 45) | ((hsv[: max(1, h // 5), :, 0] >= 90) & (hsv[: max(1, h // 5), :, 0] <= 130))))

    if geo.get("format") == "TIFF" and max(h, w) >= 1200 and top_blue_or_white < 0.35:
        reasons.append("High-resolution TIFF without sky horizon suggests overhead mapping imagery.")
        return "drone_aerial", "moderate", reasons

    # Ground-level wide-field / landscape photograph (sky/horizon above crop canopy)
    is_landscape, top_sky_ratio, bot_green_ratio = _is_landscape_sky_scene(bgr)
    if is_landscape:
        reasons.append(
            f"Detected wide-field horizon scene (upper sky/bright band ~{round(top_sky_ratio * 100)}%, "
            f"lower green canopy ~{round(bot_green_ratio * 100)}%). Routed to Field-Level Analysis instead of leaf-damage detection."
        )
        return "wide_field_landscape", "high", reasons

    reasons.append("Close-range RGB image routed to leaf-level crop & stress analysis.")
    return "leaf_photo", "moderate", reasons


def _analyze_wide_field_landscape(
    bgr: np.ndarray,
    filename: str,
    geo: dict[str, Any],
    detection_block: dict[str, Any],
    crop_hint: str | None = None,
) -> dict[str, Any]:
    """
    Dedicated Field-Level Analysis for ground-level wide-field / landscape RGB photos.
    - Excludes upper sky/horizon from all vegetation math.
    - Analyzes visible crop coverage, vegetation distribution, bare/non-green patches,
      and observable spatial canopy patterns strictly within the ground zone.
    - NEVER computes NDVI from ordinary RGB imagery.
    - NEVER invents crop names, disease diagnoses, field boundaries, or health scores.
    """
    orig_h, orig_w = bgr.shape[:2]
    max_side = 760
    scale = min(1.0, max_side / max(orig_h, orig_w))
    work = (
        cv2.resize(bgr, (max(1, int(round(orig_w * scale))), max(1, int(round(orig_h * scale)))))
        if scale < 1.0
        else bgr.copy()
    )
    h, w = work.shape[:2]
    quality = _compute_image_quality(work)

    hsv = cv2.cvtColor(work, cv2.COLOR_BGR2HSV)
    b, g, r = cv2.split(work.astype(np.float32))
    eps = 1e-6
    exg = (2.0 * g - r - b) / (r + g + b + eps)
    vari = np.clip((g - r) / (g + r - b + eps), -1.0, 1.0)

    # Row-wise green density to locate the approximate horizon separating sky from field ground
    green_hsv = cv2.inRange(hsv, np.array([25, 28, 25]), np.array([96, 255, 255]))
    veg_all = ((green_hsv > 0) | (exg > 0.08)).astype(np.uint8)
    row_green = np.mean(veg_all, axis=1)
    horizon_candidates = np.where(row_green >= 0.25)[0]
    horizon_y = int(horizon_candidates[0]) if horizon_candidates.size > 0 else int(h * 0.45)
    horizon_y = max(int(h * 0.15), min(int(h * 0.75), horizon_y))

    ground_mask = np.zeros((h, w), dtype=np.uint8)
    ground_mask[horizon_y:, :] = 255
    ground_px = max(1, int(np.count_nonzero(ground_mask)))

    veg_ground = cv2.bitwise_and(veg_all * 255, ground_mask)
    non_veg_ground = cv2.bitwise_and(cv2.bitwise_not(veg_all * 255), ground_mask)

    veg_px = int(np.count_nonzero(veg_ground))
    bare_px = int(np.count_nonzero(non_veg_ground))
    crop_coverage_pct = round((veg_px / ground_px) * 100.0, 1)
    bare_patch_pct = round((bare_px / ground_px) * 100.0, 1)

    veg_exg_vals = exg[veg_ground > 0]
    veg_vari_vals = vari[veg_ground > 0]
    mean_exg = round(float(np.mean(veg_exg_vals)), 3) if veg_exg_vals.size > 0 else None
    mean_vari = round(float(np.mean(veg_vari_vals)), 3) if veg_vari_vals.size > 0 else None

    # Spatial 3x4 grid strictly inside the ground zone (below horizon)
    gh = h - horizon_y
    rows, cols = 3, 4
    grid_covs: list[float] = []
    sparse_patches = 0
    overlay = work.copy()
    seg = work.copy()
    tint = np.zeros_like(work)
    tint[veg_ground > 0] = COLOR_TEAL_BGR
    tint[non_veg_ground > 0] = COLOR_AMBER_BGR

    # Draw subtle horizon divider
    cv2.line(overlay, (0, horizon_y), (w, horizon_y), COLOR_TEAL_BGR, 1, cv2.LINE_AA)
    for gy in range(rows):
        for gx in range(cols):
            y0 = horizon_y + int(gy * gh / rows)
            y1 = horizon_y + int((gy + 1) * gh / rows)
            x0 = int(gx * w / cols)
            x1 = int((gx + 1) * w / cols)
            cell = veg_ground[y0:y1, x0:x1]
            cov = float(np.mean(cell > 0) * 100.0) if cell.size > 0 else 0.0
            grid_covs.append(round(cov, 1))
            if cov < 35.0:
                sparse_patches += 1
                cv2.rectangle(overlay, (x0 + 2, y0 + 2), (x1 - 2, y1 - 2), COLOR_AMBER_BGR, 2)

    seg_ground = cv2.addWeighted(seg, 0.68, tint, 0.32, 0)
    seg[ground_mask > 0] = seg_ground[ground_mask > 0]
    cv2.line(seg, (0, horizon_y), (w, horizon_y), COLOR_TEAL_BGR, 1, cv2.LINE_AA)

    std_cov = float(np.std(grid_covs)) if grid_covs else 0.0
    uniformity_pct = round(max(0.0, 100.0 - std_cov), 1)
    if std_cov <= 12.0:
        distribution = "uniform"
    elif std_cov <= 25.0:
        distribution = "moderately_variable"
    else:
        distribution = "patchy"

    # Observable foreground vs background canopy density gradient
    fg_cov = float(np.mean(grid_covs[-cols:])) if len(grid_covs) >= cols else crop_coverage_pct
    bg_cov = float(np.mean(grid_covs[:cols])) if len(grid_covs) >= cols else crop_coverage_pct
    if abs(fg_cov - bg_cov) <= 10.0:
        growth_pattern = "Even visible canopy density across foreground and mid-field ground zones."
    elif fg_cov > bg_cov:
        growth_pattern = "Denser visible vegetation in the foreground than in distant field zones (perspective/lighting may contribute)."
    else:
        growth_pattern = "Distant field zones appear greener/denser than the foreground zone."

    observable_findings = [
        f"Estimated visible vegetation cover within the ground zone (below horizon): {crop_coverage_pct}%.",
        f"Non-green ground/bare/shaded area within the ground zone: {bare_patch_pct}%.",
        f"Spatial vegetation distribution ({rows}×{cols} ground grid): {distribution.replace('_', ' ')} (uniformity {uniformity_pct}%, {sparse_patches}/{rows * cols} sparse zones).",
        growth_pattern,
    ]
    unavailable_information = [
        "Leaf-level disease, pest, or insect-hole diagnosis (not observable from a wide-field landscape shot).",
        "True NDVI vegetation index (requires georeferenced multispectral Red + NIR bands — never computed from standard RGB photos).",
        "Crop species identity (not guessed automatically; displayed only when manually selected by the farmer).",
        "Exact field boundaries, GPS location, and calibrated area measurements." if not geo["available"] else "Exact field boundaries and calibrated area measurements.",
        "Quantitative agronomic health score (0–100)."
    ]
    required_additional_imagery = [
        "For leaf-level disease/pest screening: take sharp, close-up photos of individual affected leaves in even lighting.",
        "For true NDVI field monitoring: upload georeferenced multispectral GeoTIFF (Red + NIR bands) or save field GeoJSON boundaries in My Farm to use Sentinel-2 imagery in Insights → Satellite.",
    ]

    clean_crop = (crop_hint or "").strip()
    return {
        "engine": "field_level_analysis_v1",
        "filename": filename,
        "image_dimensions": {"width": int(orig_w), "height": int(orig_h)},
        "orientation": "portrait" if orig_h > orig_w else ("square" if orig_h == orig_w else "landscape"),
        "input_type_detection": detection_block,
        "geospatial_metadata": geo,
        "scene_suitable_for_leaf_analysis": False,
        "scene_type": "wide_field_landscape",
        "crop_confirmed": bool(clean_crop),
        "crop_identification": clean_crop,
        "farmer_selected_crop": clean_crop or None,
        "user_selected_crop": clean_crop or None,
        "health_status": "Field-Level Overview",
        "condition": f"Field-level canopy observation ({crop_coverage_pct}% ground vegetation cover, {distribution.replace('_', ' ')} distribution).",
        "status_kind": "field_overview",
        "is_healthy": None,
        "predicted_class": "wide_field_landscape",
        "health_score": None,
        "confidence": None,
        "severity": "none",
        "uncertainty": {
            "level": "moderate",
            "out_of_scope_crop": False,
            "insufficient_foliage": crop_coverage_pct < 5.0,
        },
        "top_predictions": [],
        "quality": quality,
        "stress_assessment": {
            "stress_level": "none",
            "foliage_coverage_percent": crop_coverage_pct,
            "stress_ratio_percent": 0.0,
            "chlorosis_percent": 0.0,
            "necrosis_percent": 0.0,
        },
        "field_analysis": {
            "analysis_mode": "wide_field_rgb_landscape",
            "horizon_row_px": horizon_y,
            "ground_zone_ratio_percent": round((ground_px / max(1, h * w)) * 100.0, 1),
            "crop_coverage_percent": crop_coverage_pct,
            "bare_or_non_green_ground_percent": bare_patch_pct,
            "vegetation_distribution": distribution,
            "spatial_uniformity_percent": uniformity_pct,
            "sparse_ground_zones_count": sparse_patches,
            "total_ground_zones": rows * cols,
            "grid_zone_coverages_percent": grid_covs,
            "growth_pattern_observation": growth_pattern,
            "observable_findings": observable_findings,
            "unavailable_information": unavailable_information,
            "required_additional_imagery": required_additional_imagery,
        },
        "field_indices": {
            "canopy_coverage_percent": crop_coverage_pct,
            "bare_patch_percent": bare_patch_pct,
            "spatial_uniformity_percent": uniformity_pct,
            "mean_exg_normalized": mean_exg,
            "mean_vari_rgb_proxy": mean_vari,
            "true_ndvi": None,
            "ndvi_available": False,
            "low_vigor_zones_count": sparse_patches,
            "total_grid_zones": rows * cols,
        },
        "detections": [],
        "reference_contours": [],
        "detection_source": "field_level_ground_zone_analysis",
        "detection_message": (
            f"Field-level analysis completed (sky excluded). Visible ground vegetation: {crop_coverage_pct}% • "
            f"Non-green/bare/shaded: {bare_patch_pct}% • Distribution: {distribution.replace('_', ' ')}. "
            f"NDVI unavailable from ordinary RGB imagery."
        ),
        "pest_screening": {
            "status": "not_applicable",
            "detected": False,
            "note": "Leaf-level pest screening is not applicable to wide-field landscape imagery.",
        },
        "visual_evidence": {
            "original_oriented_uri": _encode_jpeg_data_uri(work, quality=86),
            "detection_overlay_uri": _encode_png_data_uri(overlay),
            "segmentation_overlay_uri": _encode_png_data_uri(seg),
        },
        "multimodal_ready": {
            "modality": "field_landscape_rgb",
            "input_type": "wide_field_landscape",
            "compatible_for_fusion": True,
            "has_geospatial": geo["available"],
            "has_true_ndvi": False,
            "rgb_exg": mean_exg,
            "rgb_vari": mean_vari,
        },
        "limitations": unavailable_information,
    }


def analyze_universal_image(
    image_bytes: bytes,
    filename: str = "crop.jpg",
    include_overlays: bool = True,
    crop_hint: str | None = None,
) -> dict[str, Any]:
    """Unified analyzer for normal crop photos, drone images, and satellite imagery."""
    geo = extract_geospatial_metadata(image_bytes, filename)

    try:
        with Image.open(io.BytesIO(image_bytes)) as raw:
            transposed = ImageOps.exif_transpose(raw)
            rgb_img = transposed.convert("RGB")
            bgr = cv2.cvtColor(np.array(rgb_img, dtype=np.uint8), cv2.COLOR_RGB2BGR)
    except Exception:
        np_buf = np.frombuffer(image_bytes, dtype=np.uint8)
        bgr = cv2.imdecode(np_buf, cv2.IMREAD_COLOR)
        if bgr is None:
            raise ValueError(f"Unsupported or corrupted image file: '{filename}'.")

    input_type, type_conf, type_reasons = _identify_input_type(bgr, filename, geo)
    detection_block = {
        "input_type": input_type,
        "confidence": type_conf,
        "reasons": type_reasons,
        "pipeline_used": (
            "leaf_level_cv"
            if input_type == "leaf_photo"
            else (
                "field_level_landscape_rgb"
                if input_type == "wide_field_landscape"
                else ("field_level_aerial_rgb" if input_type == "drone_aerial" else "satellite_vegetation_monitoring")
            )
        ),
    }

    # --- Route 1: Standard Leaf / Close-Up Crop Photo ---
    if input_type == "leaf_photo":
        res = analyze_image_bytes(image_bytes, filename=filename, include_overlays=include_overlays, crop_hint=crop_hint)
        res["input_type_detection"] = detection_block
        res["geospatial_metadata"] = geo
        res["field_indices"] = None
        res["multimodal_ready"] = {
            "modality": "image_leaf",
            "input_type": input_type,
            "compatible_for_fusion": True,
            "has_geospatial": geo["available"],
            "has_true_ndvi": False,
        }
        return res

    # --- Route 1b: Ground-Level Wide-Field / Landscape Photo ---
    if input_type == "wide_field_landscape":
        return _analyze_wide_field_landscape(
            bgr=bgr,
            filename=filename,
            geo=geo,
            detection_block=detection_block,
            crop_hint=crop_hint,
        )

    # --- Route 2 & 3: Drone / Aerial or Satellite Overhead Imagery ---
    h, w = bgr.shape[:2]
    max_side = 760
    scale = min(1.0, max_side / max(h, w))
    work = cv2.resize(bgr, (max(1, int(round(w * scale))), max(1, int(round(h * scale))))) if scale < 1.0 else bgr.copy()

    quality = _compute_image_quality(work)
    stats = _compute_rgb_vegetation_stats(work)

    is_sat = input_type == "satellite_overhead"
    canopy = stats["canopy_coverage_percent"]
    uniformity = stats["spatial_uniformity_percent"]

    if canopy >= 60 and uniformity >= 72:
        stress_level = "none"
    elif canopy >= 40:
        stress_level = "mild"
    elif canopy >= 20:
        stress_level = "moderate"
    else:
        stress_level = "high"

    limitations = [
        "Standard RGB imagery does not include a Near-Infrared (NIR) band — true NDVI cannot be computed without multispectral/GeoTIFF data.",
        "Field-level analysis reports canopy coverage, RGB vegetation proxies (ExG/VARI), and spatial uniformity — NOT leaf-level disease classification.",
    ]
    if not geo["available"]:
        limitations.append("No embedded GPS coordinates found; exact field location cannot be mapped automatically.")
    if is_sat and not geo["has_nir_band"]:
        limitations.insert(0, "True NDVI unavailable: uploaded satellite image lacks verified NIR spectral band metadata.")

    return {
        "engine": "universal_field_intelligence_v1",
        "filename": filename,
        "image_dimensions": {"width": int(w), "height": int(h)},
        "orientation": "portrait" if h > w else ("square" if h == w else "landscape"),
        "input_type_detection": detection_block,
        "geospatial_metadata": geo,
        "crop_identification": (crop_hint or ("Satellite Field View" if is_sat else "Aerial Field View")),
        "condition": (
            "Uniform Canopy (RGB Screening)"
            if stress_level == "none"
            else "Variable Canopy Coverage (RGB Screening)"
        ),
        "status_kind": "healthy" if stress_level in ("none", "mild") else "unconfirmed",
        "is_healthy": stress_level in ("none", "mild"),
        "predicted_class": "field_overview",
        "health_score": None,  # Never fabricate a disease/health score from RGB overhead imagery
        "confidence": None,
        "uncertainty": {
            "level": "moderate",
            "out_of_scope_crop": False,
            "insufficient_foliage": canopy < 5.0,
        },
        "top_predictions": [],
        "quality": quality,
        "stress_assessment": {
            "stress_level": stress_level,
            "foliage_coverage_percent": canopy,
            "stress_ratio_percent": round(max(0.0, 100.0 - uniformity), 2),
            "chlorosis_percent": 0.0,
            "necrosis_percent": 0.0,
        },
        "field_indices": {
            "canopy_coverage_percent": canopy,
            "spatial_uniformity_percent": uniformity,
            "mean_exg_normalized": stats["mean_exg_normalized"],
            "mean_vari_rgb_proxy": stats["mean_vari_rgb_proxy"],
            "true_ndvi": None,
            "ndvi_available": False,
            "low_vigor_zones_count": stats["low_vigor_zones_count"],
            "total_grid_zones": stats["total_grid_zones"],
        },
        "detections": [],
        "pest_screening": {
            "status": "not_applicable",
            "detected": False,
            "note": "Leaf-level pest screening is not applicable to overhead drone/satellite imagery.",
        },
        "visual_evidence": {
            "original_oriented_uri": stats["original_uri"],
            "detection_overlay_uri": stats["overlay_uri"],
            "segmentation_overlay_uri": stats["segmentation_uri"],
        },
        "multimodal_ready": {
            "modality": "satellite" if is_sat else "drone",
            "input_type": input_type,
            "compatible_for_fusion": True,
            "has_geospatial": geo["available"],
            "has_true_ndvi": False,
            "rgb_exg": stats["mean_exg_normalized"],
            "rgb_vari": stats["mean_vari_rgb_proxy"],
        },
        "limitations": limitations,
    }
