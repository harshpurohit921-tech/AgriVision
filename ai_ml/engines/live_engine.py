"""
Engine 3 — Live Vision (v2)
Optimized single-frame inference for live camera capture with:
  1. Strict crop-leaf presence gate (human faces, skin, walls, clothes, furniture,
     windows, and non-leaf backgrounds NEVER produce damage boxes or disease labels).
  2. Honest "Unconfirmed" state when leaf evidence is ambiguous.
  3. Capture-quality guidance (sharpness, brightness, foliage framing).
"""

from __future__ import annotations

from typing import Any

import cv2
import numpy as np

from .image_engine import analyze_image_bytes

NO_LEAF_MSG = "No crop leaf detected. Position a leaf in the camera."


def _has_real_leaf_evidence(frame_bytes: bytes) -> tuple[bool, float]:
    """
    Fast, strict non-leaf rejection check using chlorophyll-dominant green pixels
    (rejects human skin/faces, neutral walls, windows, wood/furniture, clothing).
    Returns `(leaf_present, green_ratio_pct)`.
    """
    buf = np.frombuffer(frame_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    if bgr is None or bgr.size == 0:
        return False, 0.0

    h, w = bgr.shape[:2]
    scale = min(1.0, 320.0 / max(h, w))
    small = cv2.resize(bgr, (max(1, int(w * scale)), max(1, int(h * scale)))) if scale < 1.0 else bgr

    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
    b_f, g_f, r_f = cv2.split(small.astype(np.float32))
    exg = 2.0 * g_f - r_f - b_f

    # Genuine green plant chlorophyll (excludes neutral gray walls, beige skin, wood, blue sky)
    green_chlorophyll = (
        (hsv[:, :, 0] >= 25)
        & (hsv[:, :, 0] <= 96)
        & (hsv[:, :, 1] >= 35)
        & (hsv[:, :, 2] >= 30)
        & (exg > 20.0)
        & (g_f > r_f + 6.0)
    )
    green_ratio_pct = round(float(np.mean(green_chlorophyll) * 100.0), 1)
    return green_ratio_pct >= 12.0, green_ratio_pct


def analyze_live_frame(
    frame_bytes: bytes,
    filename: str = "live_frame.jpg",
    crop_hint: str | None = None,
) -> dict[str, Any]:
    leaf_present, green_ratio_pct = _has_real_leaf_evidence(frame_bytes)
    result = analyze_image_bytes(
        frame_bytes,
        filename=filename,
        include_overlays=True,
        crop_hint=crop_hint,
    )
    result["engine"] = "live_vision_v2"
    result.pop("probabilities_vector", None)

    foliage_cov = float((result.get("stress_assessment") or {}).get("foliage_coverage_percent") or 0.0)
    guidance: list[str] = list((result.get("quality") or {}).get("quality_notes") or [])

    if not leaf_present or foliage_cov < 12.0:
        ve = result.get("visual_evidence") or {}
        clean_orig = ve.get("original_oriented_uri")
        result["leaf_detected"] = False
        result["crop_confirmed"] = False
        result["crop_identification"] = (crop_hint or "").strip()
        result["condition"] = NO_LEAF_MSG
        result["health_status"] = "No leaf detected"
        result["is_healthy"] = False
        result["predicted_class"] = "no_leaf"
        result["health_score"] = None
        result["confidence"] = None
        result["detections"] = []
        result["reference_contours"] = []
        result["detection_source"] = "live_leaf_gate"
        result["detection_message"] = NO_LEAF_MSG
        result["stress_assessment"] = {
            "stress_level": "none",
            "foliage_coverage_percent": green_ratio_pct,
            "stress_ratio_percent": 0.0,
            "chlorosis_percent": 0.0,
            "necrosis_percent": 0.0,
        }
        result["pest_screening"] = {
            "status": "not_applicable",
            "detected": False,
            "note": NO_LEAF_MSG,
        }
        if clean_orig and isinstance(ve, dict):
            ve["detection_overlay_uri"] = clean_orig
            ve["segmentation_overlay_uri"] = clean_orig
        result["live_guidance"] = [NO_LEAF_MSG]
        return result

    result["leaf_detected"] = True
    # Never display unconfirmed raw OpenCV heuristic boxes during live camera preview
    if not result.get("crop_confirmed"):
        ve = result.get("visual_evidence") or {}
        clean_orig = ve.get("original_oriented_uri")
        result["condition"] = "Unconfirmed"
        result["health_status"] = "Unconfirmed"
        result["detections"] = []
        result["detection_message"] = "Unconfirmed — Capture to run full analysis."
        if clean_orig and isinstance(ve, dict):
            ve["detection_overlay_uri"] = clean_orig
            ve["segmentation_overlay_uri"] = clean_orig

    if not guidance:
        guidance.append("Good frame clarity and framing. Tap Capture / Scan to analyze.")
    result["live_guidance"] = guidance
    return result
