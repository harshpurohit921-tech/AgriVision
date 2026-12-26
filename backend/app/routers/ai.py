import logging
import os
import sys
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import AuthenticatedUser, get_current_user
from ..config import PROJECT_ROOT, get_settings
from ..database import get_db
from ..models import Farm, Field, Report, Scan
from ..rate_limit import enforce_user_or_ip_rate_limit
from ..schemas import APIResponse
from ..storage import ALLOWED_IMAGE_TYPES, ALLOWED_VIDEO_TYPES, CROP_MEDIA_BUCKET, create_signed_url

# Ensure project root is importable so `ai_ml` package works cleanly
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from ai_ml.engines.gemini_engine import generate_gemini_explanation, ground_damage_boxes  # noqa: E402
from ai_ml.engines.image_engine import (  # noqa: E402
    analyze_image_bytes,
    get_model_status,
    segment_damage_grounded_scale_prop,
)
from ai_ml.engines.live_engine import analyze_live_frame  # noqa: E402
from ai_ml.engines.multi_image_engine import analyze_multiple_images  # noqa: E402
from ai_ml.engines.universal_image_engine import analyze_universal_image  # noqa: E402
from ai_ml.engines.video_engine import analyze_video_bytes  # noqa: E402

logger = logging.getLogger("agrivision.ai")
router = APIRouter(prefix="/api/v1/ai", tags=["AI Intelligence"])

UPLOAD_CHUNK_BYTES = 1024 * 1024  # 1 MiB


async def _read_upload_limited(upload: UploadFile, max_bytes: int, label: str = "File") -> bytes:
    """Reads an UploadFile in chunks and aborts with HTTP 413 before exhausting memory."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(UPLOAD_CHUNK_BYTES)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"{label} exceeds maximum allowed upload size ({max_bytes // (1024 * 1024)} MB).",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def _compact_for_gemini(result: dict[str, Any], *, has_raw_image: bool = False) -> dict[str, Any]:
    """
    When a raw image is sent to Gemini, pass ONLY neutral metadata so Gemini
    performs an independent assessment without being biased by unverified
    OpenCV heuristic counts or OOD-rejected predictions.
    """
    if has_raw_image:
        return {
            "engine": result.get("engine"),
            "image_dimensions": result.get("image_dimensions"),
            "orientation": result.get("orientation"),
            "scene_type": result.get("scene_type"),
            "viewpoint_count": len(result.get("individual_results") or []) or None,
            "crop_confirmed": False,
        }
    return {
        "engine": result.get("engine"),
        "crop_confirmed": bool(result.get("crop_confirmed", False)),
        "condition": result.get("condition") if result.get("crop_confirmed") else None,
        "stress_assessment": result.get("stress_assessment"),
        "viewpoint_agreement": result.get("viewpoint_agreement"),
        "temporal_comparison": result.get("temporal_comparison"),
        "limitations": result.get("limitations", []),
    }


def _is_grounded_seg_enabled() -> bool:
    """Feature flag allowing instant rollback to the previous pipeline via AGRIVISION_GROUNDED_SEG=false."""
    return os.getenv("AGRIVISION_GROUNDED_SEG", "true").strip().lower() != "false"


def _apply_grounded_segmentation(
    result: dict[str, Any],
    gemini: dict[str, Any] | None,
    image_bytes: bytes | None,
    mime_type: str = "image/jpeg",
    filename: str = "crop.jpg",
    prefetched_boxes: list[dict[str, Any]] | None = None,
) -> None:
    """
    Runs Stage 2 (Gemini box_2d with 1 retry on empty) -> Stage 3 (scale-proportional
    filled contour segmentation) ONLY for Gemini-confirmed Unhealthy / damaged leaf photos.
    Never runs on Healthy, Inconclusive, or wide_field_landscape images.
    When `prefetched_boxes` is supplied (from concurrent Stage 1+2 execution), skips
    the redundant Gemini Stage 2 call unless the prefetch returned empty.
    """
    if not _is_grounded_seg_enabled() or not image_bytes or not gemini or not gemini.get("available"):
        return
    if result.get("predicted_class") == "wide_field_landscape" or result.get("scene_suitable_for_leaf_analysis") is False:
        return
    if result.get("health_status") not in ("Unhealthy", "Possible Damage", "Possible Stress"):
        return

    settings = get_settings()
    if not settings.GEMINI_API_KEY.strip():
        return

    if prefetched_boxes:
        boxes = prefetched_boxes
    else:
        boxes = ground_damage_boxes(
            api_key=settings.GEMINI_API_KEY,
            model_name=settings.GEMINI_MODEL,
            image_bytes=image_bytes,
            mime_type=mime_type,
            retry_on_empty=True,
        )
    damage_type = str(gemini.get("damage_type") or result.get("damage_type") or "inconclusive")
    seg_out = segment_damage_grounded_scale_prop(
        image_bytes=image_bytes,
        boxes=boxes,
        damage_type=damage_type,
        filename=filename,
        include_overlays=True,
    )
    if not seg_out.get("applied"):
        return

    result["detections"] = seg_out["detections"]
    result["detections_count"] = len(seg_out["detections"])
    result["detection_source"] = "grounded_contour_screening"
    result["grounded_boxes_count"] = seg_out.get("grounded_boxes_count", len(boxes))
    result["used_whole_leaf_fallback"] = bool(seg_out.get("used_whole_leaf_fallback", False))
    if isinstance(result.get("stress_assessment"), dict):
        result["stress_assessment"] = {
            **result["stress_assessment"],
            "stress_ratio_percent": seg_out["stress_ratio_percent"],
            "foliage_coverage_percent": seg_out["foliage_coverage_percent"],
        }
    else:
        result["stress_ratio_percent"] = seg_out["stress_ratio_percent"]
    if seg_out.get("visual_evidence"):
        result["visual_evidence"] = seg_out["visual_evidence"]
    fb_note = " (leaf-blade fallback used)" if result["used_whole_leaf_fallback"] else ""
    result["detection_message"] = (
        f"Grounded contour screening located {len(seg_out['detections'])} region(s) "
        f"({seg_out['stress_ratio_percent']}% of leaf blade){fb_note}."
    )


def _apply_unified_identification(result: dict[str, Any], gemini: dict[str, Any] | None, user_crop: str | None = None) -> dict[str, Any]:
    """
    Reconciles CV visual screening with independent Gemini image assessment WITHOUT
    inventing crop names, suppressing real damage, or showing false boxes on healthy leaves.

    Rules:
    1. User-selected crop is strictly separated from AI crop prediction.
    2. Landscape / non-leaf scenes are always rejected from leaf-level damage assessment.
    3. When Gemini independently confirms 'Healthy' (no damage), suppress bogus heuristic
       OpenCV false-positive boxes so wet droplets, veins, shadows and borders never show
       red/purple damage overlays.
    4. When Gemini independently detects real damage (e.g., severe insect chewing holes),
       preserve the real severity/diagnosis instead of downgrading it via under-counted
       OpenCV stress ratios.
    5. When evidence is unavailable or inconclusive, return 'Inconclusive'.
    """
    g = gemini or {}
    clean_user_crop = (user_crop or "").strip()

    # Automatic crop naming is COMPLETELY disabled.
    # Only surface a crop name when explicitly selected by the farmer.
    result["user_selected_crop"] = clean_user_crop or None
    result["farmer_selected_crop"] = clean_user_crop or None
    result["crop_identification"] = clean_user_crop
    result["crop_confirmed"] = bool(clean_user_crop)
    result["identification_source"] = "user_provided" if clean_user_crop else "none"
    result["alternative_plants"] = []
    result["top_predictions"] = []
    result.pop("ai_crop_identification", None)
    result.pop("supplementary_plant_id", None)

    # Preserve raw CV metrics separately for transparent auditing
    if "stress_assessment" in result and "raw_cv_stress_assessment" not in result:
        result["raw_cv_stress_assessment"] = dict(result["stress_assessment"] or {})

    ve = result.get("visual_evidence") or {}
    clean_orig_uri = ve.get("original_oriented_uri")

    # 0. Dedicated Field-Level Analysis pipeline (wide-field / landscape RGB images)
    if result.get("predicted_class") == "wide_field_landscape" or result.get("engine") == "field_level_analysis_v1":
        result["detections"] = []
        result["health_score"] = None
        result["confidence"] = None
        return result

    # 1. Scene-suitability gate (landscapes / sky / non-leaf images)
    if result.get("scene_suitable_for_leaf_analysis") is False or g.get("is_suitable_leaf_image") is False:
        msg = (
            "Leaf-level damage assessment unavailable for this image. "
            "Please provide a clear crop or leaf photograph."
        )
        result["scene_suitable_for_leaf_analysis"] = False
        result["health_status"] = "Inconclusive"
        result["condition"] = msg
        result["is_healthy"] = False
        result["severity"] = "none"
        result["damage_type"] = "inconclusive"
        result["health_score"] = None
        result["detections"] = []
        result["detection_source"] = "scene_suitability_gate"
        result["detection_message"] = msg
        if clean_orig_uri and isinstance(ve, dict):
            ve["detection_overlay_uri"] = clean_orig_uri
            ve["segmentation_overlay_uri"] = clean_orig_uri
        return result

    g_available = bool(g.get("available"))
    g_health = (g.get("health_status") or "").strip()
    g_damage_type = (g.get("damage_type") or "inconclusive").strip().lower()
    g_severity = (g.get("severity") or "none").strip().lower()
    g_diag = g.get("possible_diagnosis") or g.get("disease_or_issue")

    # 2. Independent Gemini assessment available
    if g_available and g_health:
        result["damage_type"] = g_damage_type
        result["assessment_confidence_level"] = g.get("confidence_level", "low")
        result["assessment_uncertainty"] = g.get("uncertainty")
        if g.get("visible_symptoms"):
            result["visible_symptoms"] = g["visible_symptoms"]

        if g_health == "Healthy":
            result["health_status"] = "Healthy"
            result["condition"] = "Healthy — No clear visible damage detected."
            result["is_healthy"] = True
            result["severity"] = "none"
            result["health_score"] = None
            # Suppress heuristic OpenCV false positives (water droplets, veins, shadows, borders)
            result["detections"] = []
            result["detection_source"] = "verified_healthy_no_reliable_damage"
            result["detection_message"] = "No reliable damage detected."
            if isinstance(result.get("stress_assessment"), dict):
                result["stress_assessment"] = {
                    **result["stress_assessment"],
                    "stress_level": "none",
                    "stress_ratio_percent": 0.0,
                    "chlorosis_percent": 0.0,
                    "necrosis_percent": 0.0,
                }
            if isinstance(result.get("pest_screening"), dict):
                result["pest_screening"] = {
                    "status": "visual_screening_only",
                    "detected": False,
                    "note": "No reliable pest or lesion damage detected.",
                }
            if clean_orig_uri and isinstance(ve, dict):
                ve["detection_overlay_uri"] = clean_orig_uri
                ve["segmentation_overlay_uri"] = clean_orig_uri
            return result

        if g_health in ("Unhealthy", "Possible Damage", "Possible Stress"):
            result["health_status"] = g_health
            result["condition"] = (
                g_diag if (g_diag and g_diag.lower() != "no disease signs visible") else "Possible visible damage detected."
            )
            result["is_healthy"] = False
            result["severity"] = g_severity if g_severity in ("mild", "moderate", "severe") else "moderate"
            result["health_score"] = None
            det_count = len(result.get("detections") or [])
            if g_damage_type == "insect_chewing_holes":
                result["detection_message"] = (
                    f"Visible insect-chewing hole damage assessed ({result['severity']}). "
                    f"Heuristic overlay located {det_count} region(s); dark or small canopy-backed holes may not all be boxed."
                )
            elif det_count > 0:
                result["detection_message"] = (
                    f"{det_count} visual screening region(s) highlighted (heuristic overlay, not pixel-level segmentation)."
                )
            else:
                result["detection_message"] = (
                    "Visual damage assessed by AI review; automated overlay could not localize all regions."
                )
            return result

        # Inconclusive
        result["health_status"] = "Inconclusive"
        result["condition"] = "Inconclusive — Further observation needed."
        result["is_healthy"] = False
        result["severity"] = "none"
        result["health_score"] = None
        result["detections"] = []
        result["detection_message"] = "No reliable damage detected."
        if clean_orig_uri and isinstance(ve, dict):
            ve["detection_overlay_uri"] = clean_orig_uri
            ve["segmentation_overlay_uri"] = clean_orig_uri
        return result

    # 3. Gemini unavailable — never fake results or surface unconfirmed OpenCV boxes
    result["health_status"] = "Inconclusive"
    result["condition"] = "Inconclusive — Further observation needed."
    result["is_healthy"] = False
    result["severity"] = "none"
    result["damage_type"] = "inconclusive"
    result["health_score"] = None
    if not result.get("crop_confirmed"):
        result["detections"] = []
        result["detection_message"] = "No Reliable Detection Available"
        if clean_orig_uri and isinstance(ve, dict):
            ve["detection_overlay_uri"] = clean_orig_uri
            ve["segmentation_overlay_uri"] = clean_orig_uri
    return result


def _verify_multi_viewpoints(
    result: dict[str, Any],
    items: list[tuple[str, bytes]],
    *,
    api_key: str,
    model_name: str,
    context: dict[str, Any],
    language: str,
    user_crop: str | None = None,
) -> dict[str, Any] | None:
    """
    Runs independent Gemini verification for EVERY completed uploaded image in a
    multi-image scan (in parallel), reconciles each individual viewpoint through
    `_apply_unified_identification()`, and strips any unverified raw OpenCV false
    positives on healthy/inconclusive images so raw detections NEVER leak into
    Supabase or the frontend.
    """
    from concurrent.futures import ThreadPoolExecutor

    vpr: list[dict[str, Any]] = result.get("viewpoint_results") or []
    tasks: list[tuple[int, dict[str, Any], bytes]] = []
    for idx, vp in enumerate(vpr):
        if vp.get("status") == "completed" and idx < len(items) and items[idx][1]:
            tasks.append((idx, vp, items[idx][1]))

    if not tasks:
        return None

    def _run_one(entry: tuple[int, dict[str, Any], bytes]) -> tuple[int, dict[str, Any]]:
        idx, vp, raw_bytes = entry
        gem = generate_gemini_explanation(
            api_key=api_key,
            model_name=model_name,
            analysis_summary=_compact_for_gemini(vp, has_raw_image=True),
            context=context,
            language=language,
            image_bytes=raw_bytes,
        )
        return idx, gem

    results_by_idx: dict[int, dict[str, Any]] = {}
    with ThreadPoolExecutor(max_workers=min(4, len(tasks))) as pool:
        for idx, gem in pool.map(_run_one, tasks):
            results_by_idx[idx] = gem

    # Reconcile every individual viewpoint entry with its OWN verified Gemini result,
    # and run Stage 2/3 grounded segmentation IN PARALLEL for Unhealthy viewpoints.
    severity_rank = {"severe": 4, "moderate": 3, "mild": 2, "none": 1}
    health_rank = {"Unhealthy": 4, "Possible Damage": 3, "Possible Stress": 2, "Inconclusive": 1, "Healthy": 0}
    best_idx: int | None = None
    best_score: tuple[int, int] = (-1, -1)

    seg_candidates: list[tuple[int, dict[str, Any], dict[str, Any], bytes]] = []
    for idx, vp, raw_bytes in tasks:
        vp_gem = results_by_idx[idx]
        vp["gemini_explanation"] = vp_gem
        _apply_unified_identification(vp, vp_gem, user_crop=user_crop)
        if vp.get("health_status") in ("Unhealthy", "Possible Damage", "Possible Stress"):
            seg_candidates.append((idx, vp, vp_gem, raw_bytes))

    if seg_candidates:
        def _seg_vp(entry: tuple[int, dict[str, Any], dict[str, Any], bytes]) -> None:
            idx_s, vp_s, gem_s, rb_s = entry
            _apply_grounded_segmentation(
                vp_s,
                gem_s,
                rb_s,
                filename=str(vp_s.get("filename") or f"view_{idx_s + 1}.jpg"),
            )

        with ThreadPoolExecutor(max_workers=min(4, len(seg_candidates))) as pool:
            list(pool.map(_seg_vp, seg_candidates))

    for idx, vp, _ in tasks:
        vp_gem = results_by_idx[idx]
        vp["detections_count"] = len(vp.get("detections") or [])
        sa = vp.get("stress_assessment") or {}
        if isinstance(sa, dict):
            vp["stress_ratio_percent"] = sa.get("stress_ratio_percent", 0.0)
            vp["chlorosis_percent"] = sa.get("chlorosis_percent", 0.0)
            vp["necrosis_percent"] = sa.get("necrosis_percent", 0.0)
            vp["stress_level"] = sa.get("stress_level", "none")
        vp["recommendations"] = vp_gem.get("recommendations") or []
        score = (
            health_rank.get(str(vp.get("health_status") or ""), 0),
            severity_rank.get(str(vp.get("severity") or ""), 0),
        )
        if score > best_score:
            best_score = score
            best_idx = idx

    primary_gem = results_by_idx.get(best_idx) if best_idx is not None else None
    if primary_gem is not None and best_idx is not None:
        primary_vp = vpr[best_idx]
        result["gemini_explanation"] = primary_gem
        _apply_unified_identification(result, primary_gem, user_crop=user_crop)
        # Keep representative detections/visuals aligned with the primary verified viewpoint
        if primary_vp.get("visual_evidence"):
            result["visual_evidence"] = dict(primary_vp["visual_evidence"])
        result["detections"] = list(primary_vp.get("detections") or [])
        result["reference_contours"] = list(primary_vp.get("reference_contours") or [])
        result["detection_message"] = primary_vp.get("detection_message", result.get("detection_message", ""))
        result["detection_source"] = primary_vp.get("detection_source", result.get("detection_source"))
    return primary_gem


def _verify_video_frames(
    result: dict[str, Any],
    *,
    api_key: str,
    model_name: str,
    context: dict[str, Any],
    language: str,
    user_crop: str | None = None,
) -> dict[str, Any] | None:
    """
    Runs independent Stage 1 Gemini verification + Stage 2 box_2d grounding +
    Stage 3 scale-proportional filled contour segmentation across ALL extracted
    video keyframes (in parallel). Strips transient `_frame_bytes_by_index` before
    JSON serialization or Supabase persistence.
    """
    from concurrent.futures import ThreadPoolExecutor

    frame_bytes_map: dict[int, bytes] = result.pop("_frame_bytes_by_index", None) or {}
    timeline: list[dict[str, Any]] = result.get("timeline") or []
    tasks: list[tuple[int, dict[str, Any], bytes]] = []
    for idx, fr in enumerate(timeline):
        fb = frame_bytes_map.get(fr.get("frame_index"))
        if fb:
            tasks.append((idx, fr, fb))

    if not tasks:
        return None

    # Deduplicate near-identical static consecutive frames so we don't make redundant Gemini calls
    import cv2
    import numpy as np

    def _frame_thumb(fbytes: bytes) -> np.ndarray | None:
        try:
            arr = np.frombuffer(fbytes, dtype=np.uint8)
            img = cv2.imdecode(arr, cv2.IMREAD_GRAYSCALE)
            if img is None:
                return None
            return cv2.resize(img, (96, 96), interpolation=cv2.INTER_AREA)
        except Exception:
            return None

    unique_tasks: list[tuple[int, dict[str, Any], bytes]] = []
    alias_of: dict[int, int] = {}
    seen_thumbs: list[tuple[int, np.ndarray]] = []
    for entry in tasks:
        idx, fr, fbytes = entry
        th = _frame_thumb(fbytes)
        matched_idx: int | None = None
        if th is not None:
            for prev_idx, prev_th in seen_thumbs:
                if float(np.mean(np.abs(th.astype(np.float32) - prev_th.astype(np.float32)))) < 3.0:
                    matched_idx = prev_idx
                    break
        if matched_idx is not None:
            alias_of[idx] = matched_idx
        else:
            unique_tasks.append(entry)
            if th is not None:
                seen_thumbs.append((idx, th))

    def _run_frame(entry: tuple[int, dict[str, Any], bytes]) -> tuple[int, dict[str, Any]]:
        idx, fr, fbytes = entry
        gem = generate_gemini_explanation(
            api_key=api_key,
            model_name=model_name,
            analysis_summary=_compact_for_gemini(fr, has_raw_image=True),
            context={**context, "timestamp_seconds": fr.get("timestamp_seconds")},
            language=language,
            image_bytes=fbytes,
            mime_type="image/jpeg",
        )
        return idx, gem

    gems_by_idx: dict[int, dict[str, Any]] = {}
    with ThreadPoolExecutor(max_workers=min(4, len(unique_tasks))) as pool:
        for idx, gem in pool.map(_run_frame, unique_tasks):
            gems_by_idx[idx] = gem
    for dup_idx, src_idx in alias_of.items():
        gems_by_idx[dup_idx] = dict(gems_by_idx[src_idx])

    severity_rank = {"severe": 4, "moderate": 3, "mild": 2, "none": 1}
    health_rank = {"Unhealthy": 4, "Possible Damage": 3, "Possible Stress": 2, "Inconclusive": 1, "Healthy": 0}
    best_idx: int | None = None
    best_score: tuple[int, int] = (-1, -1)

    seg_candidates: list[tuple[int, dict[str, Any], dict[str, Any], bytes]] = []
    for idx, fr, fbytes in tasks:
        fg = gems_by_idx[idx]
        fr["gemini_explanation"] = fg
        _apply_unified_identification(fr, fg, user_crop=user_crop)
        if idx not in alias_of and fr.get("health_status") in ("Unhealthy", "Possible Damage", "Possible Stress"):
            seg_candidates.append((idx, fr, fg, fbytes))

    if seg_candidates:
        def _seg_fr(entry: tuple[int, dict[str, Any], dict[str, Any], bytes]) -> None:
            idx_s, fr_s, fg_s, fb_s = entry
            _apply_grounded_segmentation(
                fr_s,
                fg_s,
                fb_s,
                mime_type="image/jpeg",
                filename=f"frame_{fr_s.get('frame_index', idx_s)}.jpg",
            )

        with ThreadPoolExecutor(max_workers=min(4, len(seg_candidates))) as pool:
            list(pool.map(_seg_fr, seg_candidates))

    fr_by_idx = {idx: fr for idx, fr, _ in tasks}
    for dup_idx, src_idx in alias_of.items():
        src_fr = fr_by_idx[src_idx]
        dup_fr = fr_by_idx[dup_idx]
        dup_fr["detections"] = list(src_fr.get("detections") or [])
        dup_fr["detection_source"] = src_fr.get("detection_source")
        dup_fr["detection_message"] = src_fr.get("detection_message", "")
        if src_fr.get("visual_evidence"):
            dup_fr["visual_evidence"] = dict(src_fr["visual_evidence"])
        if isinstance(src_fr.get("stress_assessment"), dict):
            dup_fr["stress_assessment"] = dict(src_fr["stress_assessment"])

    for idx, fr, _ in tasks:
        fg = gems_by_idx[idx]
        fr["detections_count"] = len(fr.get("detections") or [])
        sa = fr.get("stress_assessment") or {}
        if isinstance(sa, dict):
            fr["stress_ratio_percent"] = sa.get("stress_ratio_percent", 0.0)
            fr["stress_level"] = sa.get("stress_level", "none")
        score = (
            health_rank.get(str(fr.get("health_status") or ""), 0),
            severity_rank.get(str(fr.get("severity") or ""), 0),
        )
        if score > best_score:
            best_score = score
            best_idx = idx

    primary_gem = gems_by_idx.get(best_idx) if best_idx is not None else None
    if primary_gem is not None and best_idx is not None:
        primary_fr = timeline[best_idx]
        result["gemini_explanation"] = primary_gem
        _apply_unified_identification(result, primary_gem, user_crop=user_crop)
        if primary_fr.get("visual_evidence"):
            result["visual_evidence"] = dict(primary_fr["visual_evidence"])
        result["detections"] = list(primary_fr.get("detections") or [])
        result["detections_count"] = len(result["detections"])
        result["reference_contours"] = list(primary_fr.get("reference_contours") or [])
        result["detection_message"] = primary_fr.get("detection_message", result.get("detection_message", ""))
        result["detection_source"] = primary_fr.get("detection_source", result.get("detection_source"))
        if isinstance(primary_fr.get("stress_assessment"), dict):
            result["stress_assessment"] = dict(primary_fr["stress_assessment"])
    return primary_gem


def _persist_report(
    db: Session,
    user_id: str,
    scan_id: str | None,
    result: dict[str, Any],
    gemini: dict[str, Any] | None,
) -> None:
    if not scan_id:
        return
    scan = db.scalar(select(Scan).where(Scan.id == scan_id, Scan.user_id == user_id))
    if not scan:
        return

    report = db.scalar(
        select(Report).where(
            (Report.scan_id == scan_id) | (Report.id == f"report_{scan_id}"),
            Report.user_id == user_id,
        )
    )
    if report is None:
        report = Report(
            id=f"report_{scan_id}",
            user_id=user_id,
            scan_id=scan_id,
            farm_id=scan.farm_id,
            field_id=scan.field_id,
        )
        db.add(report)

    conf_val = result.get("confidence")
    health_status = result.get("health_status") or result.get("condition") or "Assessment Inconclusive"
    health_val = result.get("health_score")
    health_text = f"Health Score: {health_val}/100" if health_val is not None else f"Status: {health_status}"
    summary_text = (
        (gemini or {}).get("summary")
        or f"{result.get('condition', health_status)} ({health_text})."
    )

    stored_assessment = dict(result)
    stored_assessment.pop("probabilities_vector", None)
    if gemini:
        stored_assessment["gemini_explanation"] = gemini

    report.status = "completed"
    report.summary = summary_text
    report.assessment = stored_assessment
    report.confidence = conf_val
    report.uncertainty = result.get("uncertainty")
    report.recommendations = (gemini or {}).get("recommendations") or []
    scan.status = "completed"
    # Never overwrite scan.crop_type with any automatic or guessed crop name!
    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("Failed to persist report for scan %s: %s", scan_id, type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Analysis completed but failed to save report to database.",
        ) from exc


@router.get("/status", response_model=APIResponse[dict])
def ai_status():
    settings = get_settings()
    model_info = get_model_status()
    return APIResponse(
        data={
            "model": model_info,
            "gemini": {
                "configured": bool(settings.GEMINI_API_KEY.strip()),
                "model": settings.GEMINI_MODEL,
            },
            "engines": [
                "image_intelligence_v1",
                "multi_image_intelligence_v1",
                "live_vision_v1",
                "video_intelligence_v1",
                "gemini_intelligence_v1",
            ],
        }
    )


@router.post("/analyze/image", response_model=APIResponse[dict])
async def analyze_single_image(
    request: Request,
    file: UploadFile = File(...),
    scan_id: str | None = Form(default=None),
    crop_type: str | None = Form(default=None),
    growth_stage: str | None = Form(default=None),
    note: str | None = Form(default=None),
    language: str = Form(default="en"),
    include_gemini: bool = Form(default=True),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforce_user_or_ip_rate_limit(request, "ai_analyze_image", user.id, limit=20, window_seconds=60)
    ctype = (file.content_type or "").lower()
    if ctype not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail=f"Unsupported image type: {ctype}")
    settings = get_settings()
    data = await _read_upload_limited(file, settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024, label="Image")
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty image uploaded.")

    filename = file.filename or "crop.jpg"
    mime_type = ctype or "image/jpeg"
    gemini = None
    prefetched_boxes: list[dict[str, Any]] | None = None

    try:
        if include_gemini:
            from concurrent.futures import ThreadPoolExecutor

            settings = get_settings()
            use_ground_prefetch = _is_grounded_seg_enabled() and bool(settings.GEMINI_API_KEY.strip())
            with ThreadPoolExecutor(max_workers=3) as pool:
                cv_fut = pool.submit(
                    analyze_universal_image,
                    data,
                    filename=filename,
                    include_overlays=True,
                    crop_hint=crop_type,
                )
                s1_fut = pool.submit(
                    generate_gemini_explanation,
                    api_key=settings.GEMINI_API_KEY,
                    model_name=settings.GEMINI_MODEL,
                    analysis_summary={"crop_confirmed": False},
                    context={"crop_type": crop_type, "growth_stage": growth_stage, "farmer_note": note},
                    language=language,
                    image_bytes=data,
                    mime_type=mime_type,
                )
                s2_fut = (
                    pool.submit(
                        ground_damage_boxes,
                        api_key=settings.GEMINI_API_KEY,
                        model_name=settings.GEMINI_MODEL,
                        image_bytes=data,
                        mime_type=mime_type,
                        retry_on_empty=False,
                    )
                    if use_ground_prefetch
                    else None
                )
                result = cv_fut.result()
                result.pop("probabilities_vector", None)
                gemini = s1_fut.result()
                if s2_fut is not None:
                    prefetched_boxes = s2_fut.result()
        else:
            result = analyze_universal_image(data, filename=filename, include_overlays=True, crop_hint=crop_type)
            result.pop("probabilities_vector", None)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if include_gemini and gemini is not None:
        result["gemini_explanation"] = gemini
        _apply_unified_identification(result, gemini, user_crop=crop_type)
        # Stage 2 boxes are strictly discarded when Healthy / Inconclusive / non-leaf landscape.
        _apply_grounded_segmentation(
            result,
            gemini,
            data,
            mime_type=mime_type,
            filename=filename,
            prefetched_boxes=prefetched_boxes,
        )
        result["detections_count"] = len(result.get("detections") or [])

    _persist_report(db, user.id, scan_id, result, gemini)
    return APIResponse(data=result, message="Image analysis completed.")


@router.post("/analyze/multiple", response_model=APIResponse[dict])
async def analyze_multiple_viewpoints(
    request: Request,
    files: list[UploadFile] = File(...),
    scan_id: str | None = Form(default=None),
    crop_type: str | None = Form(default=None),
    growth_stage: str | None = Form(default=None),
    note: str | None = Form(default=None),
    language: str = Form(default="en"),
    include_gemini: bool = Form(default=True),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforce_user_or_ip_rate_limit(request, "ai_analyze_multiple", user.id, limit=10, window_seconds=60)
    if not files:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="At least one image is required.")
    if len(files) > 10:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Maximum 10 images per request.")

    settings = get_settings()
    max_file_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    max_total_bytes = max_file_bytes * 4  # cap total batch payload in memory
    total_bytes = 0
    items: list[tuple[str, bytes]] = []
    for upload in files:
        ctype = (upload.content_type or "").lower()
        if ctype not in ALLOWED_IMAGE_TYPES:
            raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail=f"Unsupported image type: {ctype}")
        raw = await _read_upload_limited(upload, max_file_bytes, label=f"Image '{upload.filename or 'view.jpg'}'")
        if not raw:
            continue
        total_bytes += len(raw)
        if total_bytes > max_total_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"Combined upload exceeds maximum allowed batch size ({max_total_bytes // (1024 * 1024)} MB).",
            )
        items.append((upload.filename or "view.jpg", raw))

    if not items:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No valid image files provided.")

    try:
        result = analyze_multiple_images(items, crop_hint=crop_type)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    gemini = None
    if include_gemini:
        settings = get_settings()
        gemini = _verify_multi_viewpoints(
            result,
            items,
            api_key=settings.GEMINI_API_KEY,
            model_name=settings.GEMINI_MODEL,
            context={"growth_stage": growth_stage, "farmer_note": note, "viewpoints": len(items)},
            language=language,
            user_crop=crop_type,
        )

    _persist_report(db, user.id, scan_id, result, gemini)
    return APIResponse(data=result, message="Multiple-image analysis completed.")


@router.post("/analyze/live", response_model=APIResponse[dict])
async def analyze_live_capture(
    request: Request,
    file: UploadFile = File(...),
    scan_id: str | None = Form(default=None),
    crop_type: str | None = Form(default=None),
    growth_stage: str | None = Form(default=None),
    note: str | None = Form(default=None),
    language: str = Form(default="en"),
    include_gemini: bool = Form(default=False),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforce_user_or_ip_rate_limit(request, "ai_analyze_live", user.id, limit=30, window_seconds=60)
    ctype = (file.content_type or "").lower()
    if ctype not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail=f"Unsupported frame type: {ctype}")
    settings = get_settings()
    data = await _read_upload_limited(file, settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024, label="Camera frame")
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty camera frame.")

    try:
        result = analyze_live_frame(data, filename=file.filename or "live_frame.jpg", crop_hint=crop_type)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    gemini = None
    prefetched_boxes: list[dict[str, Any]] | None = None
    if include_gemini and result.get("leaf_detected") is True:
        from concurrent.futures import ThreadPoolExecutor

        settings = get_settings()
        mime_type = ctype or "image/jpeg"
        filename = file.filename or "crop.jpg"
        use_ground_prefetch = _is_grounded_seg_enabled() and bool(settings.GEMINI_API_KEY.strip())
        with ThreadPoolExecutor(max_workers=2) as pool:
            s1_fut = pool.submit(
                generate_gemini_explanation,
                api_key=settings.GEMINI_API_KEY,
                model_name=settings.GEMINI_MODEL,
                analysis_summary=_compact_for_gemini(result, has_raw_image=True),
                context={"crop_type": crop_type, "growth_stage": growth_stage, "farmer_note": note},
                language=language,
                image_bytes=data,
                mime_type=mime_type,
            )
            s2_fut = (
                pool.submit(
                    ground_damage_boxes,
                    api_key=settings.GEMINI_API_KEY,
                    model_name=settings.GEMINI_MODEL,
                    image_bytes=data,
                    mime_type=mime_type,
                    retry_on_empty=False,
                )
                if use_ground_prefetch
                else None
            )
            gemini = s1_fut.result()
            if s2_fut is not None:
                prefetched_boxes = s2_fut.result()
        result["gemini_explanation"] = gemini
        _apply_unified_identification(result, gemini, user_crop=crop_type)
        _apply_grounded_segmentation(
            result,
            gemini,
            data,
            mime_type=mime_type,
            filename=filename,
            prefetched_boxes=prefetched_boxes,
        )
        result["detections_count"] = len(result.get("detections") or [])

    _persist_report(db, user.id, scan_id, result, gemini)
    return APIResponse(data=result, message="Live frame analyzed.")


@router.post("/analyze/video", response_model=APIResponse[dict])
async def analyze_video_upload(
    request: Request,
    file: UploadFile = File(...),
    scan_id: str | None = Form(default=None),
    crop_type: str | None = Form(default=None),
    growth_stage: str | None = Form(default=None),
    note: str | None = Form(default=None),
    language: str = Form(default="en"),
    max_frames: int = Form(default=5),
    include_gemini: bool = Form(default=True),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    import asyncio

    enforce_user_or_ip_rate_limit(request, "ai_analyze_video", user.id, limit=8, window_seconds=60)
    ctype = (file.content_type or "").lower()
    if ctype not in ALLOWED_VIDEO_TYPES:
        raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail=f"Unsupported video type: {ctype}")
    settings = get_settings()
    max_video_bytes = max(settings.MAX_UPLOAD_SIZE_MB, 50) * 1024 * 1024
    data = await _read_upload_limited(file, max_video_bytes, label="Video")
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty video uploaded.")

    clamped_frames = max(2, min(8, max_frames))
    try:
        # Offload blocking OpenCV decode + PyTorch inference off the FastAPI event loop
        result = await asyncio.wait_for(
            asyncio.to_thread(
                analyze_video_bytes,
                data,
                filename=file.filename or "crop_video.mp4",
                max_frames=clamped_frames,
                crop_hint=crop_type,
            ),
            timeout=30.0,
        )
    except asyncio.TimeoutError as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Video decoding and frame extraction timed out. Try a shorter clip.",
        ) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    gemini = None
    if include_gemini:
        try:
            gemini = await asyncio.wait_for(
                asyncio.to_thread(
                    _verify_video_frames,
                    result,
                    api_key=settings.GEMINI_API_KEY,
                    model_name=settings.GEMINI_MODEL,
                    context={"growth_stage": growth_stage, "farmer_note": note},
                    language=language,
                    user_crop=crop_type,
                ),
                timeout=45.0,
            )
        except asyncio.TimeoutError:
            result.pop("_frame_bytes_by_index", None)
            logger.warning("Video Gemini verification timed out after 45s for scan %s", scan_id)
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail="AI video verification timed out due to upstream API latency. Please retry with a shorter clip.",
            )
    else:
        result.pop("_frame_bytes_by_index", None)

    _persist_report(db, user.id, scan_id, result, gemini)
    return APIResponse(data=result, message="Video analysis completed.")


class ExplainRequest(BaseModel):
    analysis_summary: dict[str, Any]
    context: dict[str, Any] | None = None
    language: str = "en"


@router.post("/explain", response_model=APIResponse[dict])
def explain_findings(
    payload: ExplainRequest,
    _user: AuthenticatedUser = Depends(get_current_user),
):
    settings = get_settings()
    explanation = generate_gemini_explanation(
        api_key=settings.GEMINI_API_KEY,
        model_name=settings.GEMINI_MODEL,
        analysis_summary=payload.analysis_summary,
        context=payload.context,
        language=payload.language,
    )
    return APIResponse(data=explanation)


@router.post("/analyze/scan/{scan_id}", response_model=APIResponse[dict])
async def analyze_saved_scan(
    scan_id: str,
    language: str = Form(default="en"),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Analyzes a scan already uploaded to private Supabase Storage."""
    import httpx

    scan = db.scalar(select(Scan).where(Scan.id == scan_id, Scan.user_id == user.id))
    if not scan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scan not found.")
    if not scan.storage_paths:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Scan has no stored media files.")

    downloaded: list[tuple[str, bytes]] = []
    async with httpx.AsyncClient(timeout=30.0) as client:
        for idx, path in enumerate(scan.storage_paths):
            if not path.startswith(f"{user.id}/"):
                continue
            signed = await create_signed_url(CROP_MEDIA_BUCKET, path, user.token)
            resp = await client.get(signed)
            if resp.status_code == 200:
                name = scan.file_names[idx] if idx < len(scan.file_names) else path.split("/")[-1]
                downloaded.append((name, resp.content))

    if not downloaded:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Could not retrieve scan media from storage.")

    farm = db.get(Farm, scan.farm_id) if scan.farm_id else None
    field = db.get(Field, scan.field_id) if scan.field_id else None

    if scan.method == "video":
        result = analyze_video_bytes(downloaded[0][1], filename=downloaded[0][0], crop_hint=scan.crop_type)
    elif scan.method == "multiple" and len(downloaded) > 1:
        result = analyze_multiple_images(downloaded, crop_hint=scan.crop_type)
    elif scan.method == "live":
        result = analyze_live_frame(downloaded[0][1], filename=downloaded[0][0], crop_hint=scan.crop_type)
    else:
        result = analyze_universal_image(downloaded[0][1], filename=downloaded[0][0], include_overlays=True, crop_hint=scan.crop_type)
        result.pop("probabilities_vector", None)

    settings = get_settings()
    if scan.method == "multiple" and len(downloaded) > 1:
        gemini = _verify_multi_viewpoints(
            result,
            downloaded,
            api_key=settings.GEMINI_API_KEY,
            model_name=settings.GEMINI_MODEL,
            context={
                "growth_stage": scan.growth_stage or (field.growth_stage if field else None),
                "farm": farm.name if farm else None,
                "field": field.name if field else None,
                "farmer_note": scan.note,
            },
            language=language,
            user_crop=scan.crop_type,
        )
    elif scan.method == "video":
        gemini = _verify_video_frames(
            result,
            api_key=settings.GEMINI_API_KEY,
            model_name=settings.GEMINI_MODEL,
            context={
                "growth_stage": scan.growth_stage or (field.growth_stage if field else None),
                "farm": farm.name if farm else None,
                "field": field.name if field else None,
                "farmer_note": scan.note,
            },
            language=language,
            user_crop=scan.crop_type,
        )
    else:
        first_img = downloaded[0][1] if scan.method != "video" else None
        gemini = generate_gemini_explanation(
            api_key=settings.GEMINI_API_KEY,
            model_name=settings.GEMINI_MODEL,
            analysis_summary=_compact_for_gemini(result, has_raw_image=bool(first_img)),
            context={
                "crop_type": scan.crop_type or (field.crop_type if field else None),
                "growth_stage": scan.growth_stage or (field.growth_stage if field else None),
                "farm": farm.name if farm else None,
                "field": field.name if field else None,
                "farmer_note": scan.note,
            },
            language=language,
            image_bytes=first_img,
        )
        result["gemini_explanation"] = gemini
        _apply_unified_identification(result, gemini, user_crop=scan.crop_type)
        if first_img:
            _apply_grounded_segmentation(result, gemini, first_img, filename=downloaded[0][0])
    _persist_report(db, user.id, scan_id, result, gemini)
    return APIResponse(data=result, message="Saved scan analyzed and report updated.")
