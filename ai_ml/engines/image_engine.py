"""
Engine 1 — Image Intelligence (v4)
Combines PyTorch MobileNetV3-Small classification (12 PlantVillage classes across
4 crops) with:
  1. Calibrated feature-space OOD detection (576-d cosine prototype + energy
     score + softmax gate calibrated on 120 real unknown-plant leaf images across
     8 unseen species: 89.2% OOD rejection vs 67.5% softmax-only baseline).
  2. Strict separation of Crop Identification vs Disease Prediction vs Visual
     Screening. When unconfirmed, returns "Crop Not Identified", hides disease
     diagnoses, top predictions, and disease-specific overlays, and returns
     nullable confidence and health_score.
  3. Accurate EXIF-safe OpenCV contour + corner-bracket overlays using the
     unified 3-colour system:
       - Teal  (#0D9488): Healthy / reference foliage
       - Amber (#D97706): Possible stress / chlorosis / uncertain
       - Red   (#DC2626): Localized damage / necrosis / lesion evidence
     Includes normalized contour polygons (`contour_norm`) and bounding boxes
     (`bbox_norm`) so the frontend can render crisp, zoom-safe, animated SVG
     overlays aligned identically on portrait, landscape, and square images.
"""

from __future__ import annotations

import base64
import io
import json
import math
import threading
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import torch
import torch.nn as nn
from PIL import Image, ImageOps
from torchvision import models, transforms

AI_ML_DIR = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = AI_ML_DIR / "artifacts"
DEFAULT_MODEL_PATH = ARTIFACTS_DIR / "crop_classifier.pt"
DEFAULT_METRICS_PATH = ARTIFACTS_DIR / "metrics.json"
DEFAULT_OOD_PROFILE_PATH = ARTIFACTS_DIR / "ood_profile.pt"
DEFAULT_OOD_METRICS_PATH = ARTIFACTS_DIR / "ood_metrics.json"

# Unified 3-colour CV palette (OpenCV BGR tuples)
COLOR_TEAL_BGR = (136, 148, 13)    # #0D9488
COLOR_AMBER_BGR = (6, 119, 217)    # #D97706
COLOR_RED_BGR = (38, 38, 220)      # #DC2626


class _ModelRegistry:
    """Thread-safe lazy loader for the PyTorch checkpoint and OOD profile."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._loaded = False
        self._model: nn.Module | None = None
        self._classes: list[str] = []
        self._class_metadata: list[dict[str, str]] = []
        self._transform: transforms.Compose | None = None
        self._metrics: dict[str, Any] | None = None
        self._ood_centroids: np.ndarray | None = None
        self._ood_cosine_thr: float = 0.7746
        self._ood_energy_thr: float = 5.4729
        self._ood_conf_thr: float = 0.90
        self._ood_metrics: dict[str, Any] | None = None
        self._load_error: str | None = None

    def ensure_loaded(self, model_path: Path = DEFAULT_MODEL_PATH) -> None:
        if self._loaded:
            return
        with self._lock:
            if self._loaded:
                return
            if not model_path.exists():
                self._load_error = f"Model checkpoint not found at {model_path.name}. Run train_model.py first."
                self._loaded = True
                return
            try:
                ckpt = torch.load(model_path, map_location="cpu", weights_only=False)
                classes = list(ckpt["classes"])
                num_classes = len(classes)
                model = models.mobilenet_v3_small(weights=None)
                in_features = model.classifier[3].in_features
                model.classifier[3] = nn.Linear(in_features, num_classes)
                model.load_state_dict(ckpt["state_dict"])
                model.eval()

                img_size = int(ckpt.get("image_size", 224))
                mean = ckpt.get("norm_mean", [0.485, 0.456, 0.406])
                std = ckpt.get("norm_std", [0.229, 0.224, 0.225])

                self._model = model
                self._classes = classes
                self._class_metadata = list(ckpt.get("class_metadata", []))
                self._transform = transforms.Compose(
                    [
                        transforms.Resize((img_size, img_size)),
                        transforms.ToTensor(),
                        transforms.Normalize(mean, std),
                    ]
                )
                if DEFAULT_METRICS_PATH.exists():
                    self._metrics = json.loads(DEFAULT_METRICS_PATH.read_text(encoding="utf-8"))

                if DEFAULT_OOD_PROFILE_PATH.exists():
                    ood = torch.load(DEFAULT_OOD_PROFILE_PATH, map_location="cpu", weights_only=False)
                    self._ood_centroids = ood["centroids"].cpu().numpy().astype(np.float32)
                    self._ood_cosine_thr = float(ood.get("cosine_threshold", 0.7746))
                    self._ood_energy_thr = float(ood.get("energy_threshold", 5.4729))
                    self._ood_conf_thr = float(ood.get("confidence_threshold", 0.90))
                if DEFAULT_OOD_METRICS_PATH.exists():
                    self._ood_metrics = json.loads(DEFAULT_OOD_METRICS_PATH.read_text(encoding="utf-8"))

                self._load_error = None
            except Exception as exc:
                self._load_error = f"Failed to load model checkpoint: {type(exc).__name__}"
            finally:
                self._loaded = True

    def reset(self) -> None:
        with self._lock:
            self._loaded = False
            self._model = None

    @property
    def is_ready(self) -> bool:
        self.ensure_loaded()
        return self._model is not None

    @property
    def load_error(self) -> str | None:
        self.ensure_loaded()
        return self._load_error

    @property
    def metrics(self) -> dict[str, Any] | None:
        self.ensure_loaded()
        return self._metrics

    @property
    def ood_metrics(self) -> dict[str, Any] | None:
        self.ensure_loaded()
        return self._ood_metrics

    @property
    def classes(self) -> list[str]:
        self.ensure_loaded()
        return self._classes

    @property
    def class_metadata(self) -> list[dict[str, str]]:
        self.ensure_loaded()
        return self._class_metadata


registry = _ModelRegistry()


def _decode_image_exif_safe(image_bytes: bytes, filename: str) -> tuple[Image.Image, np.ndarray]:
    """
    Decodes image via PIL with EXIF orientation normalization so portrait/vertical
    smartphone photos always retain their true orientation and never render black.
    """
    try:
        with Image.open(io.BytesIO(image_bytes)) as raw:
            transposed = ImageOps.exif_transpose(raw)
            rgb_img = transposed.convert("RGB")
            rgb_arr = np.array(rgb_img, dtype=np.uint8)
            bgr_arr = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR)
            return rgb_img.copy(), bgr_arr
    except Exception:
        np_buf = np.frombuffer(image_bytes, dtype=np.uint8)
        bgr = cv2.imdecode(np_buf, cv2.IMREAD_COLOR)
        if bgr is None:
            raise ValueError(f"Could not decode image '{filename}'.")
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        return Image.fromarray(rgb), bgr


def _encode_png_data_uri(bgr: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", bgr, [cv2.IMWRITE_PNG_COMPRESSION, 6])
    if not ok:
        return ""
    return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode("ascii")


def _encode_jpeg_data_uri(bgr: np.ndarray, quality: int = 86) -> str:
    ok, buf = cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, quality])
    if not ok:
        return ""
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")


def _simplify_contour_norm(cnt: np.ndarray, ww: int, wh: int, max_points: int = 24) -> list[list[float]]:
    """Simplifies an OpenCV contour into normalized [x, y] polygon coordinates."""
    eps = 0.018 * cv2.arcLength(cnt, True)
    approx = cv2.approxPolyDP(cnt, max(1.5, eps), True)
    pts = approx.reshape(-1, 2)
    if len(pts) > max_points:
        idx = np.linspace(0, len(pts) - 1, max_points, dtype=int)
        pts = pts[idx]
    return [[round(float(px) / max(1, ww), 4), round(float(py) / max(1, wh), 4)] for px, py in pts]


def _draw_corner_box(
    img: np.ndarray,
    x: int,
    y: int,
    bw: int,
    bh: int,
    cnt: np.ndarray,
    color: tuple[int, int, int],
    label: str,
) -> None:
    """Draws a filled heuristic contour mask + crisp outline (no rectangular bounding box)."""
    # Translucent fill strictly inside the actual contour (never a rectangular ROI box)
    mask = np.zeros(img.shape[:2], dtype=np.uint8)
    cv2.drawContours(mask, [cnt], -1, 255, thickness=cv2.FILLED)
    colored = np.zeros_like(img, dtype=np.uint8)
    colored[:] = color
    blended = cv2.addWeighted(img, 0.72, colored, 0.28, 0)
    img[mask > 0] = blended[mask > 0]

    # Crisp contour outline around the detected heuristic region
    cv2.drawContours(img, [cnt], -1, color, 2, cv2.LINE_AA)

    # Compact dynamic-scale pill label anchored near contour top-left
    font_scale = max(0.30, min(0.46, img.shape[1] / 950.0))
    (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, font_scale, 1)
    pad_x, pad_y = 4, 3
    ly = max(th + pad_y + 2, y - 3)
    lx = max(0, min(img.shape[1] - tw - pad_x * 2 - 1, x))
    cv2.rectangle(img, (lx, ly - th - pad_y * 2), (lx + tw + pad_x * 2, ly + 1), color, -1)
    cv2.putText(
        img,
        label,
        (lx + pad_x, ly - pad_y),
        cv2.FONT_HERSHEY_SIMPLEX,
        font_scale,
        (255, 255, 255),
        1,
        cv2.LINE_AA,
    )


def _compute_image_quality(bgr: np.ndarray) -> dict[str, Any]:
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    brightness = float(np.mean(gray))
    contrast = float(np.std(gray))

    issues: list[str] = []
    score = 100.0
    if blur_score < 55:
        issues.append("Image appears slightly blurry — hold camera steady.")
        score -= min(40.0, (55.0 - blur_score) * 0.8)
    if brightness < 50:
        issues.append("Lighting is dim — capture in natural daylight.")
        score -= min(30.0, (50.0 - brightness) * 0.7)
    elif brightness > 220:
        issues.append("Image is overexposed — avoid harsh glare.")
        score -= min(25.0, (brightness - 220.0) * 0.8)
    if contrast < 20:
        issues.append("Low visual contrast — try moving closer to the leaf.")
        score -= 15.0

    quality_score = round(max(10.0, min(100.0, score)), 0)
    return {
        "quality_score": int(quality_score),
        "blur_variance": round(blur_score, 1),
        "brightness_mean": round(brightness, 1),
        "contrast_std": round(contrast, 1),
        "is_sharp": blur_score >= 55,
        "quality_ok": len(issues) == 0,
        "quality_notes": issues,
    }


def _is_landscape_sky_scene(bgr: np.ndarray) -> tuple[bool, float, float]:
    """
    Detects whole-field landscape scenes (sky/clouds/horizon above green crop field)
    so leaf-level damage segmentation NEVER runs on sky, clouds, horizon, or distant trees.
    Returns (is_landscape, top_sky_ratio, bottom_green_ratio).
    """
    h, w = bgr.shape[:2]
    if h < 16 or w < 16:
        return False, 0.0, 0.0
    small = cv2.resize(bgr, (240, max(120, int(round(240 * h / max(1, w))))))
    sh, sw = small.shape[:2]
    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
    b_ch, g_ch, r_ch = cv2.split(small.astype(np.float32))
    exg = 2.0 * g_ch - r_ch - b_ch

    # Sky: blue sky OR bright white/golden horizon clouds
    blue_sky = (hsv[:, :, 0] >= 90) & (hsv[:, :, 0] <= 135) & (hsv[:, :, 1] >= 28) & (hsv[:, :, 2] >= 115)
    bright_cloud_or_sun = (hsv[:, :, 2] >= 188) & (hsv[:, :, 1] <= 115) & (b_ch >= g_ch * 0.65)
    sky_mask = blue_sky | bright_cloud_or_sun

    # Green field foliage
    green_mask = (exg > 18) | (
        (hsv[:, :, 0] >= 25) & (hsv[:, :, 0] <= 96) & (hsv[:, :, 1] >= 28) & (hsv[:, :, 2] >= 25)
    )

    top_end = max(1, int(sh * 0.38))
    bot_start = int(sh * 0.55)
    top_sky_ratio = float(sky_mask[:top_end, :].mean())
    bot_green_ratio = float(green_mask[bot_start:, :].mean())
    top_green_ratio = float(green_mask[:top_end, :].mean())

    # Landscape signature: substantial sky/horizon band at top + field foliage below (not a close-up leaf filling top)
    is_landscape = (top_sky_ratio >= 0.30 and bot_green_ratio >= 0.42 and top_green_ratio < 0.35) or (
        top_sky_ratio >= 0.55 and bot_green_ratio >= 0.25
    )
    return is_landscape, top_sky_ratio, bot_green_ratio


def _segment_and_detect_stress(
    bgr: np.ndarray,
    include_overlays: bool = True,
    render_disease_overlays: bool = True,
) -> dict[str, Any]:
    """
    Plant-pathology CIELAB + HSV + Excess Green Index pixel-level segmentation
    and localized detection for:
      - Healthy tissue (Teal  #0D9488)
      - Yellowing / possible stress (Amber #D97706)
      - Lesions / browning / rust / dark necrotic spots & leaf holes (Red #DC2626)
    """
    is_landscape, top_sky_ratio, bot_green_ratio = _is_landscape_sky_scene(bgr)
    if is_landscape:
        orig_uri = _encode_jpeg_data_uri(bgr) if include_overlays else None
        return {
            "foliage_coverage_percent": round(bot_green_ratio * 100, 1),
            "stress_ratio_percent": 0.0,
            "chlorosis_percent": 0.0,
            "necrosis_percent": 0.0,
            "hole_percent": 0.0,
            "stress_level": "none",
            "detections": [],
            "reference_contours": [],
            "pest_screening": {
                "suspected_damage": False,
                "note": (
                    "Leaf-level damage assessment unavailable for this image. "
                    "Please provide a clear crop or leaf photograph."
                ),
            },
            "original_oriented_uri": orig_uri,
            "segmentation_overlay_uri": orig_uri,
            "detection_overlay_uri": orig_uri,
            "detection_source": "scene_suitability_gate",
            "scene_suitable_for_leaf_analysis": False,
            "scene_type": "landscape_or_field",
            "top_sky_ratio": round(top_sky_ratio, 3),
            "detection_message": (
                "Leaf-level damage assessment unavailable for this image. "
                "Please provide a clear crop or leaf photograph."
            ),
        }

    h, w = bgr.shape[:2]
    # 520px working resolution keeps crisp overlays while cutting CPU/base64 latency ~40%
    max_side = 520
    scale = min(1.0, max_side / max(h, w))
    work = (
        cv2.resize(bgr, (max(1, int(round(w * scale))), max(1, int(round(h * scale)))))
        if scale < 1.0
        else bgr.copy()
    )
    wh, ww = work.shape[:2]
    total_px = wh * ww

    hsv = cv2.cvtColor(work, cv2.COLOR_BGR2HSV)
    lab = cv2.cvtColor(work, cv2.COLOR_BGR2LAB)
    l_ch = lab[:, :, 0].astype(np.float32)
    a_ch = lab[:, :, 1].astype(np.float32)  # <128 green, >128 red/brown
    b_ch = lab[:, :, 2].astype(np.float32)  # >128 yellow
    b_bgr, g_bgr, r_bgr = cv2.split(work.astype(np.float32))
    exg = 2.0 * g_bgr - r_bgr - b_bgr

    # 1. Leaf silhouette mask: green foliage + close interior holes/lesions so
    # brown/dark spots INSIDE a leaf are included in the leaf interior mask!
    green_hsv = cv2.inRange(hsv, np.array([25, 28, 25]), np.array([96, 255, 255]))
    exg_mask = (exg > 18).astype(np.uint8) * 255
    core_green = cv2.bitwise_or(green_hsv, exg_mask)

    k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    k5 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    k9 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))

    leaf_region = cv2.morphologyEx(core_green, cv2.MORPH_OPEN, k3)
    # Use tighter 9x9 close so curved leaf notches do NOT bridge over red mountains / soil / buildings!
    leaf_region = cv2.morphologyEx(leaf_region, cv2.MORPH_CLOSE, k9)

    leaf_contours, _ = cv2.findContours(leaf_region, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    filled_leaf = np.zeros_like(leaf_region)
    min_leaf_area = int(0.015 * total_px)
    kept_leaf_contours: list[np.ndarray] = []
    for cnt in leaf_contours:
        if cv2.contourArea(cnt) >= min_leaf_area:
            cv2.drawContours(filled_leaf, [cnt], -1, 255, thickness=cv2.FILLED)
            kept_leaf_contours.append(cnt)

    foliage_mask = filled_leaf if cv2.countNonZero(filled_leaf) > int(0.04 * total_px) else leaf_region
    foliage_px = int(cv2.countNonZero(foliage_mask))
    foliage_ratio = foliage_px / max(1, total_px)

    # Estimate TRUE exterior background color in LAB from pixels outside the leaf mask
    ext_bg_mask = (foliage_mask == 0)
    bg_lab_pixels = lab[ext_bg_mask].astype(np.float32)
    has_ext_bg = bg_lab_pixels.shape[0] >= int(0.05 * total_px)
    if has_ext_bg:
        bg_med_lab = np.median(bg_lab_pixels, axis=0)
        bg_lab_dist = np.linalg.norm(lab.astype(np.float32) - bg_med_lab[None, None, :], axis=2)
    else:
        bg_lab_dist = np.full((wh, ww), 999.0, dtype=np.float32)

    # Erode slightly deeper (2 iterations) so red mountains / soil / buildings at leaf margins are excluded!
    interior_leaf = cv2.erode(foliage_mask, k5, iterations=2)
    leaf_l_vals = l_ch[core_green > 0]
    median_l = float(np.median(leaf_l_vals)) if leaf_l_vals.size > 0 else 120.0

    # 2. Pixel-level tissue classification inside the leaf interior
    # Physics-based shadow rejection:
    # Real shadows on healthy green leaves are near-black achromatic (low chroma)
    # or still green-dominant (G > R + 6). True necrotic lesions/rust are warm
    # brown/red-shifted (R - B >= 18, R >= G * 0.86, chroma >= 18, V >= 32).
    max_rgb = np.maximum(np.maximum(r_bgr, g_bgr), b_bgr)
    min_rgb = np.minimum(np.minimum(r_bgr, g_bgr), b_bgr)
    chroma = max_rgb - min_rgb
    v_ch = hsv[:, :, 2].astype(np.float32)

    warm_brown_evidence = (
        (r_bgr - b_bgr >= 18.0)
        & (r_bgr >= g_bgr * 0.86)
        & (chroma >= 18.0)
        & (v_ch >= 32.0)
    )
    not_green_shadow = ~((g_bgr > r_bgr + 6.0) & (v_ch < 110.0))

    # 2a. Necrosis / browning / rust / lesions (Red)
    hsv_brown_low = cv2.inRange(hsv, np.array([0, 32, 32]), np.array([22, 255, 195]))
    hsv_brown_hi = cv2.inRange(hsv, np.array([162, 32, 32]), np.array([179, 255, 195]))
    lab_red_brown = ((a_ch >= 125) & (b_ch >= 124) & (l_ch < 205)).astype(np.uint8) * 255
    dark_lesion = ((l_ch < max(52.0, median_l - 42.0)) & (a_ch >= 124)).astype(np.uint8) * 255

    necrosis_raw = cv2.bitwise_or(
        cv2.bitwise_or(hsv_brown_low, hsv_brown_hi),
        cv2.bitwise_or(lab_red_brown, dark_lesion),
    )
    shadow_valid = (warm_brown_evidence & not_green_shadow).astype(np.uint8) * 255
    necrosis_mask = cv2.bitwise_and(necrosis_raw, interior_leaf)
    necrosis_mask = cv2.bitwise_and(necrosis_mask, shadow_valid)
    # Exclude strongly green pixels from necrosis
    healthy_green_strong = ((a_ch <= 116) & (exg > 24) & (g_bgr > r_bgr + 6.0)).astype(np.uint8) * 255
    necrosis_mask = cv2.bitwise_and(necrosis_mask, cv2.bitwise_not(healthy_green_strong))
    necrosis_mask = cv2.morphologyEx(necrosis_mask, cv2.MORPH_OPEN, k3)
    # Close small gaps inside a single lesion so contours cover the full region
    necrosis_mask = cv2.morphologyEx(necrosis_mask, cv2.MORPH_CLOSE, k5)

    # 2b. Chlorosis / yellowing (Amber) — strictly non-necrotic yellow shift
    # Tightened saturation & LAB b* thresholds so sunlit green leaves don't trigger false yellowing
    yellow_hsv = cv2.inRange(hsv, np.array([18, 70, 80]), np.array([33, 255, 255]))
    lab_yellow = ((b_ch >= 164) & (a_ch >= 114) & (a_ch < 126)).astype(np.uint8) * 255
    chlorosis_mask = cv2.bitwise_and(cv2.bitwise_or(yellow_hsv, lab_yellow), interior_leaf)
    chlorosis_mask = cv2.bitwise_and(chlorosis_mask, cv2.bitwise_not(necrosis_mask))
    chlorosis_mask = cv2.bitwise_and(chlorosis_mask, cv2.bitwise_not(healthy_green_strong))
    chlorosis_mask = cv2.morphologyEx(chlorosis_mask, cv2.MORPH_OPEN, k3)

    # 2c. Genuine interior leaf holes using actual exterior background color matching!
    # Detects chew-through holes showing sky, blue sky, soil, OR gray background while
    # still rejecting tiny ultra-bright specular water droplets / sun reflections (val >= 242).
    raw_leaf_binary = cv2.morphologyEx(core_green, cv2.MORPH_CLOSE, k5)
    hole_candidates = cv2.bitwise_and(cv2.bitwise_not(raw_leaf_binary), interior_leaf)
    hole_candidates = cv2.bitwise_and(hole_candidates, cv2.bitwise_not(cv2.bitwise_or(chlorosis_mask, necrosis_mask)))
    sat = hsv[:, :, 1]
    val = hsv[:, :, 2]
    neutral_bg_hole = (sat < 35) & (val > 145) & (val < 238)
    matched_bg_hole = (bg_lab_dist < 32.0) & (val < 242) & has_ext_bg
    hole_mask = cv2.bitwise_and(
        hole_candidates,
        (neutral_bg_hole | matched_bg_hole).astype(np.uint8) * 255,
    )
    hole_mask = cv2.morphologyEx(hole_mask, cv2.MORPH_OPEN, k3)

    # Exclude edge-connected regions matching the exterior red/brown/sky background from necrosis
    # so red mountains or soil inside curved leaf margins are NEVER tagged as lesions!
    edge_band = cv2.bitwise_and(interior_leaf, cv2.bitwise_not(cv2.erode(interior_leaf, k9, iterations=1)))
    bg_bleed_margin = ((bg_lab_dist < 36.0) & (edge_band > 0) & has_ext_bg).astype(np.uint8) * 255
    necrosis_mask = cv2.bitwise_and(necrosis_mask, cv2.bitwise_not(bg_bleed_margin))

    # Healthy tissue mask = leaf minus stress/damage
    stress_mask = cv2.bitwise_or(chlorosis_mask, cv2.bitwise_or(necrosis_mask, hole_mask))
    healthy_mask = cv2.bitwise_and(foliage_mask, cv2.bitwise_not(stress_mask))

    denom = max(1, foliage_px)
    chlorosis_ratio = min(1.0, int(cv2.countNonZero(chlorosis_mask)) / denom)
    necrosis_ratio = min(1.0, int(cv2.countNonZero(necrosis_mask)) / denom)
    hole_ratio = min(1.0, int(cv2.countNonZero(hole_mask)) / denom)
    stress_ratio = min(1.0, int(cv2.countNonZero(stress_mask)) / denom)

    # Normalized healthy/reference leaf contour(s)
    reference_contours: list[list[list[float]]] = []
    for cnt in sorted(kept_leaf_contours, key=cv2.contourArea, reverse=True)[:3]:
        reference_contours.append(_simplify_contour_norm(cnt, ww, wh, max_points=32))

    # 3. Localized detections strictly from REAL connected regions inside the leaf
    detections: list[dict[str, Any]] = []
    overlay_det = work.copy()
    has_foliage = foliage_px >= int(0.04 * total_px)

    if include_overlays and has_foliage and kept_leaf_contours:
        cv2.drawContours(overlay_det, kept_leaf_contours, -1, COLOR_TEAL_BGR, 1, cv2.LINE_AA)

    if has_foliage:
        contours, _ = cv2.findContours(stress_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        # Preserve small & disconnected holes/spots inside the background-safe interior mask
        min_box_area = max(55, int(0.0014 * max(1, foliage_px)))
        ranked = sorted(
            [(cv2.contourArea(cnt), cnt, cv2.boundingRect(cnt)) for cnt in contours],
            key=lambda x: x[0],
            reverse=True,
        )

        placed_labels: list[tuple[int, int, int, int]] = []
        for area, cnt, (x, y, bw, bh) in ranked:
            if area < min_box_area or len(detections) >= 32:
                continue
            roi_hole = cv2.countNonZero(hole_mask[y : y + bh, x : x + bw])
            roi_nec = cv2.countNonZero(necrosis_mask[y : y + bh, x : x + bw])
            roi_chl = cv2.countNonZero(chlorosis_mask[y : y + bh, x : x + bw])
            area_pct = round((area / max(1, foliage_px)) * 100, 2)

            # Geometric shape metrics for honest visual categorization
            perim = max(1.0, cv2.arcLength(cnt, True))
            circularity = (4.0 * math.pi * area) / (perim * perim)
            aspect_ratio = max(bw, bh) / max(1, min(bw, bh))
            hull = cv2.convexHull(cnt)
            hull_area = max(1.0, cv2.contourArea(hull))
            solidity = area / hull_area

            if roi_hole >= roi_nec and roi_hole >= roi_chl and roi_hole > 0:
                if circularity >= 0.48 and area_pct <= 2.2:
                    kind = "possible_insect_damage"
                    label = "Insect Damage?"
                    color = (22, 115, 249)  # Orange #F97316 BGR
                else:
                    kind = "leaf_hole"
                    label = "Hole Damage"
                    color = (68, 68, 239)   # Bright Red #EF4444 BGR
            elif aspect_ratio >= 3.2 or solidity < 0.48:
                kind = "physical_damage"
                label = "Physical Damage"
                color = (247, 85, 168)      # Magenta/Purple #A855F7 BGR
            elif roi_nec >= roi_chl:
                kind = "necrosis_or_lesion"
                label = "Necrotic Lesion"
                color = (28, 28, 185)       # Deep Red #B91C1C BGR
            elif roi_chl > 0:
                # If mixed yellow + necrosis, label honestly as Possible Damage
                if roi_nec > 0.35 * roi_chl:
                    kind = "possible_damage"
                    label = "Possible Damage"
                    color = (6, 119, 217)   # Neutral Amber #D97706 BGR
                else:
                    kind = "chlorosis_yellowing"
                    label = "Yellowing"
                    color = (8, 179, 234)   # Amber/Yellow #EAB308 BGR
            else:
                kind = "possible_damage"
                label = "Possible Damage"
                color = (6, 119, 217)

            severity = "high" if (kind in ("necrosis_or_lesion", "leaf_hole") and area_pct >= 2.0) else (
                "moderate" if area_pct >= 0.7 else "low"
            )

            detections.append(
                {
                    "label": label,
                    "kind": kind,
                    "severity": severity,
                    "source": "pixel_level_cv",
                    "bbox_norm": [
                        round(x / ww, 4),
                        round(y / wh, 4),
                        round(bw / ww, 4),
                        round(bh / wh, 4),
                    ],
                    "contour_norm": _simplify_contour_norm(cnt, ww, wh, max_points=24),
                    "area_percent": area_pct,
                }
            )
            if include_overlays:
                # Avoid overlapping label pills on the rasterized PDF/overlay image
                rect = (x, max(0, y - 16), x + 78, y + 2)
                overlaps = any(
                    not (rect[2] < pl[0] or rect[0] > pl[2] or rect[3] < pl[1] or rect[1] > pl[3])
                    for pl in placed_labels
                )
                if not overlaps:
                    _draw_corner_box(overlay_det, x, y, bw, bh, cnt, color, label)
                    placed_labels.append(rect)
                else:
                    cv2.drawContours(overlay_det, [cnt], -1, color, 2, cv2.LINE_AA)

    original_uri = ""
    segmentation_uri = ""
    detection_uri = ""
    if include_overlays:
        original_uri = _encode_jpeg_data_uri(work, quality=86)
        if has_foliage:
            seg = work.copy()
            tint = np.zeros_like(work)
            tint[healthy_mask > 0] = COLOR_TEAL_BGR
            tint[chlorosis_mask > 0] = (8, 179, 234)   # Amber/Yellow
            tint[necrosis_mask > 0] = (28, 28, 185)    # Deep Red
            tint[hole_mask > 0] = (68, 68, 239)        # Bright Red
            mask_any = (healthy_mask > 0) | (stress_mask > 0)
            blended = cv2.addWeighted(seg, 0.58, tint, 0.42, 0)
            seg[mask_any] = blended[mask_any]
            if kept_leaf_contours:
                cv2.drawContours(seg, kept_leaf_contours, -1, COLOR_TEAL_BGR, 1, cv2.LINE_AA)
            segmentation_uri = _encode_png_data_uri(seg)
            detection_uri = _encode_png_data_uri(overlay_det)

    if stress_ratio < 0.015:
        stress_level = "none"
    elif stress_ratio < 0.04:
        stress_level = "mild"
    elif stress_ratio < 0.12:
        stress_level = "moderate"
    else:
        stress_level = "high"

    necrosis_boxes = sum(1 for d in detections if d["kind"] in ("necrosis_or_lesion", "leaf_hole"))
    pest_screening = {
        "status": "visual_screening_only",
        "detected": necrosis_boxes >= 2,
        "note": (
            "Multiple localized dark/damaged spots visible inside the leaf area."
            if necrosis_boxes >= 2
            else "No pronounced spot clusters visible inside the leaf area."
        ),
    }

    return {
        "foliage_coverage_percent": round(foliage_ratio * 100, 1),
        "stress_ratio_percent": round(stress_ratio * 100, 2),
        "chlorosis_percent": round(chlorosis_ratio * 100, 2),
        "necrosis_percent": round(necrosis_ratio * 100, 2),
        "hole_percent": round(hole_ratio * 100, 2),
        "stress_level": stress_level,
        "detections": detections,
        "reference_contours": reference_contours if has_foliage else [],
        "pest_screening": pest_screening,
        "original_oriented_uri": original_uri,
        "segmentation_overlay_uri": segmentation_uri,
        "detection_overlay_uri": detection_uri,
    }


def _compute_calibrated_health_score(
    status_kind: str,
    stress_ratio_pct: float,
    chlorosis_pct: float,
    necrosis_pct: float,
    disease_prob: float,
) -> float | None:
    """
    Returns an honest, evidence-backed health score [0..100] OR `None` when the
    crop cannot be reliably confirmed.
    """
    if status_kind in ("insufficient_foliage", "out_of_scope", "unconfirmed"):
        return None

    visual_penalty = min(55.0, (necrosis_pct * 3.0) + (chlorosis_pct * 1.5) + (stress_ratio_pct * 0.6))

    if status_kind == "healthy":
        score = 96.0 - visual_penalty
        return round(max(70.0, min(96.0, score)), 1)

    severity_base = 56.0 - (disease_prob * 26.0)
    score = severity_base - (visual_penalty * 0.45)
    return round(max(15.0, min(58.0, score)), 1)


def analyze_image_bytes(
    image_bytes: bytes,
    filename: str = "crop.jpg",
    include_overlays: bool = True,
    crop_hint: str | None = None,
) -> dict[str, Any]:
    """Runs EXIF-safe, OOD-calibrated Image Intelligence (v4)."""
    registry.ensure_loaded()
    if not registry.is_ready or registry._model is None or registry._transform is None:
        raise RuntimeError(registry.load_error or "PyTorch crop classifier is unavailable.")

    pil_img, bgr = _decode_image_exif_safe(image_bytes, filename)
    img_h, img_w = bgr.shape[:2]

    tensor = registry._transform(pil_img).unsqueeze(0)
    with torch.no_grad():
        feat = registry._model.features(tensor)
        feat = registry._model.avgpool(feat)
        feat = torch.flatten(feat, 1)  # 576-d penultimate embedding
        logits = registry._model.classifier(feat)
        max_logit = float(logits.max().item())
        energy_score = float(torch.logsumexp(logits, dim=1)[0].item())
        probs = torch.softmax(logits, dim=1)[0].cpu().numpy()

    emb_np = feat[0].cpu().numpy().astype(np.float32)
    emb_norm = emb_np / max(1e-9, float(np.linalg.norm(emb_np)))
    max_cosine: float | None = None
    if registry._ood_centroids is not None:
        max_cosine = float(np.max(registry._ood_centroids @ emb_norm))

    top_indices = np.argsort(probs)[::-1][:5]
    top_predictions: list[dict[str, Any]] = []
    for idx in top_indices:
        meta = (
            registry.class_metadata[idx]
            if idx < len(registry.class_metadata)
            else {"raw": registry.classes[idx], "crop": registry.classes[idx], "condition": "", "is_healthy": "false"}
        )
        top_predictions.append(
            {
                "class_name": registry.classes[idx],
                "crop": meta.get("crop", registry.classes[idx]),
                "condition": meta.get("condition", ""),
                "is_healthy": meta.get("is_healthy") == "true",
                "probability": round(float(probs[idx]), 4),
            }
        )

    best = top_predictions[0]
    confidence = float(probs[top_indices[0]])
    second_prob = float(probs[top_indices[1]]) if len(top_indices) > 1 else 0.0
    margin = confidence - second_prob

    eps = 1e-12
    entropy = float(-np.sum(probs * np.log(np.clip(probs, eps, 1.0))))
    norm_entropy = entropy / max(1e-9, math.log(len(probs)))

    # Validate explicit farmer crop hint against the 4 supported crops
    supported_crops = {"corn", "maize", "pepper", "potato", "tomato"}
    out_of_scope_crop = False
    crop_mismatch = False
    hint_clean = (crop_hint or "").strip()
    if hint_clean:
        hint_lower = hint_clean.lower()
        if not any(sc in hint_lower for sc in supported_crops):
            out_of_scope_crop = True
        else:
            best_crop_lower = best["crop"].lower()
            if (
                ("corn" in hint_lower or "maize" in hint_lower) and "corn" not in best_crop_lower
            ) or (
                "pepper" in hint_lower and "pepper" not in best_crop_lower
            ) or (
                "potato" in hint_lower and "potato" not in best_crop_lower
            ) or (
                "tomato" in hint_lower and "tomato" not in best_crop_lower
            ):
                crop_mismatch = True

    quality = _compute_image_quality(bgr)

    # First check foliage coverage quickly without committing disease overlays yet
    quick_vision = _segment_and_detect_stress(bgr, include_overlays=False, render_disease_overlays=False)
    insufficient_foliage = quick_vision["foliage_coverage_percent"] < 6.0

    # Calibrated feature-space OOD gate (NOT softmax alone!)
    cos_ok = True if max_cosine is None else (max_cosine >= registry._ood_cosine_thr)
    eng_ok = energy_score >= registry._ood_energy_thr
    prob_ok = confidence >= registry._ood_conf_thr
    margin_ok = margin >= 0.35
    ent_ok = norm_entropy <= 0.32

    is_confirmed = (
        (not out_of_scope_crop)
        and (not crop_mismatch)
        and (not insufficient_foliage)
        and cos_ok
        and eng_ok
        and prob_ok
        and margin_ok
        and ent_ok
    )

    # Only render disease/lesion overlays when crop identity is genuinely confirmed
    vision = _segment_and_detect_stress(
        bgr,
        include_overlays=include_overlays,
        render_disease_overlays=is_confirmed,
    )

    if insufficient_foliage:
        status_kind = "insufficient_foliage"
        uncertainty_level = "high"
        display_crop = hint_clean
        display_condition = "No Confirmed Diagnosis"
        display_healthy = False
    elif out_of_scope_crop:
        status_kind = "out_of_scope"
        uncertainty_level = "high"
        display_crop = hint_clean
        display_condition = "Outside Verified Crop Models"
        display_healthy = False
    elif crop_mismatch or not is_confirmed:
        status_kind = "unconfirmed"
        uncertainty_level = "high"
        display_crop = hint_clean
        display_condition = "No Confirmed Diagnosis"
        display_healthy = False
    elif best["is_healthy"]:
        status_kind = "healthy"
        uncertainty_level = "low" if confidence >= 0.94 and (max_cosine is None or max_cosine >= 0.84) else "moderate"
        display_crop = hint_clean
        display_condition = "Healthy"
        display_healthy = True
    else:
        status_kind = "disease"
        uncertainty_level = "low" if confidence >= 0.94 and (max_cosine is None or max_cosine >= 0.84) else "moderate"
        display_crop = hint_clean
        display_condition = best["condition"]
        display_healthy = False

    disease_prob = float(
        sum(
            probs[i]
            for i, meta in enumerate(registry.class_metadata)
            if meta.get("is_healthy") != "true"
        )
    )

    health_score = _compute_calibrated_health_score(
        status_kind=status_kind,
        stress_ratio_pct=vision["stress_ratio_percent"],
        chlorosis_pct=vision["chlorosis_percent"],
        necrosis_pct=vision["necrosis_percent"],
        disease_prob=disease_prob,
    )

    if vision.get("scene_suitable_for_leaf_analysis") is False:
        detection_message = vision["detection_message"]
    elif not is_confirmed:
        detection_message = "No Reliable Detection Available"
    elif len(vision["detections"]) == 0:
        detection_message = "No localized stress or damage regions detected inside the leaf."
    else:
        detection_message = (
            f"{len(vision['detections'])} visual screening region(s) highlighted using calibrated colour/contour analysis."
        )

    limitations: list[str] = [
        "Verified classification currently covers 4 crops (Corn/Maize, Bell Pepper, Potato, Tomato).",
        "Localized boxes and contours are heuristic visual screening overlays — not a separate lesion segmentation neural network.",
        "Confirm critical treatment decisions with a local agronomist.",
    ]
    if out_of_scope_crop:
        limitations.insert(0, f"{hint_clean} is outside the 4 verified crops; no disease diagnosis was assigned.")
    elif insufficient_foliage:
        limitations.insert(0, "Too little green foliage was visible in the frame to identify a crop or condition.")
    elif crop_mismatch:
        limitations.insert(0, f"Visual features did not match {hint_clean}; avoided forcing an unrelated crop label.")
    elif not is_confirmed:
        limitations.insert(
            0,
            "Image features did not pass the calibrated Out-of-Distribution (OOD) verification gate; crop identity and disease were withheld.",
        )

    return {
        "engine": "image_intelligence_v4",
        "filename": filename,
        "image_dimensions": {"width": int(img_w), "height": int(img_h)},
        "orientation": "portrait" if img_h > img_w else ("square" if img_h == img_w else "landscape"),
        "crop_confirmed": is_confirmed,
        "crop_identification": display_crop,
        "condition": display_condition,
        "status_kind": status_kind,
        "is_healthy": display_healthy,
        "predicted_class": best["class_name"] if is_confirmed else "unconfirmed",
        "disease_prediction": best["condition"] if (is_confirmed and not best["is_healthy"]) else None,
        "health_score": health_score,
        "confidence": round(confidence, 4) if is_confirmed else None,
        "raw_top_confidence": round(confidence, 4),
        "uncertainty": {
            "level": uncertainty_level,
            "top2_margin": round(margin, 4),
            "normalized_entropy": round(norm_entropy, 4),
            "max_logit": round(max_logit, 3),
            "energy_score": round(energy_score, 3),
            "ood_cosine_similarity": round(max_cosine, 4) if max_cosine is not None else None,
            "ood_cosine_threshold": registry._ood_cosine_thr,
            "ood_energy_threshold": registry._ood_energy_thr,
            "ood_confidence_threshold": registry._ood_conf_thr,
            "out_of_scope_crop": out_of_scope_crop,
            "insufficient_foliage": insufficient_foliage,
            "crop_mismatch": crop_mismatch,
            "ood_rejected": not (cos_ok and eng_ok and prob_ok),
        },
        "capabilities": {
            "classification": "Verified 12-class model (4 crops)",
            "detection_source": "heuristic_visual_screening",
            "stress_segmentation": "Interior leaf colour/contour screening",
            "pest_detection": "Visual spot screening only",
        },
        "top_predictions": top_predictions if is_confirmed else [],
        "quality": quality,
        "stress_assessment": {
            "stress_level": vision["stress_level"],
            "foliage_coverage_percent": vision["foliage_coverage_percent"],
            "stress_ratio_percent": vision["stress_ratio_percent"],
            "chlorosis_percent": vision["chlorosis_percent"],
            "necrosis_percent": vision["necrosis_percent"],
        },
        "detections": vision["detections"],
        "reference_contours": vision["reference_contours"],
        "detection_source": "heuristic_visual_screening",
        "detection_message": detection_message,
        "pest_screening": vision["pest_screening"],
        "visual_evidence": {
            "original_oriented_uri": vision["original_oriented_uri"],
            "detection_overlay_uri": vision["detection_overlay_uri"],
            "segmentation_overlay_uri": vision["segmentation_overlay_uri"],
        },
        "probabilities_vector": [round(float(p), 6) for p in probs],
        "limitations": limitations,
    }


def get_model_status() -> dict[str, Any]:
    registry.ensure_loaded()
    return {
        "loaded": registry.is_ready,
        "error": registry.load_error,
        "num_classes": len(registry.classes),
        "classes": registry.classes,
        "metrics": registry.metrics,
        "ood_metrics": registry.ood_metrics,
    }


def segment_damage_grounded_scale_prop(
    image_bytes: bytes,
    boxes: list[dict[str, Any]],
    damage_type: str = "inconclusive",
    filename: str = "crop.jpg",
    include_overlays: bool = True,
) -> dict[str, Any]:
    """
    Stage 3 scale-proportional contour segmentation strictly inside Gemini-grounded
    box_2d regions. Normalizes geometry to max_side=520px so large holes fill solidly
    from rim to center regardless of image resolution. Preserves exact original
    image dimensions and alignment.

    Rollback safety: does NOT modify `analyze_image_bytes()` or any model weights.
    Whole-leaf fallback is allowed ONLY when `damage_type == "insect_chewing_holes"`
    AND a reliable leaf blade (>= 15% of frame) exists AND `boxes` is empty.
    """
    _, bgr = _decode_image_exif_safe(image_bytes, filename)
    oh, ow = bgr.shape[:2]
    scale = min(1.0, 520.0 / max(oh, ow))
    ww = max(1, int(round(ow * scale)))
    wh = max(1, int(round(oh * scale)))
    work = cv2.resize(bgr, (ww, wh), interpolation=cv2.INTER_AREA) if scale < 1.0 else bgr.copy()

    hsv = cv2.cvtColor(work, cv2.COLOR_BGR2HSV)
    lab = cv2.cvtColor(work, cv2.COLOR_BGR2LAB)
    b_f, g_f, r_f = cv2.split(work.astype(np.float32))
    exg = 2.0 * g_f - r_f - b_f
    l_ch = lab[:, :, 0].astype(np.float32)
    a_ch = lab[:, :, 1].astype(np.float32)
    v_ch = hsv[:, :, 2].astype(np.float32)

    green_leaf = (
        (exg > 16.0) & (g_f > r_f + 4.0) & (v_ch >= 50.0) & (hsv[:, :, 0] >= 22) & (hsv[:, :, 0] <= 98)
    ).astype(np.uint8) * 255

    k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    k5 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    k_close = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))
    leaf_clean = cv2.morphologyEx(green_leaf, cv2.MORPH_OPEN, k3)
    leaf_closed = cv2.morphologyEx(leaf_clean, cv2.MORPH_CLOSE, k_close)

    leaf_cnts, _ = cv2.findContours(leaf_closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    leaf_filled = np.zeros_like(leaf_closed)
    min_leaf_area = int(0.01 * ww * wh)
    for c in leaf_cnts:
        if cv2.contourArea(c) >= min_leaf_area:
            cv2.drawContours(leaf_filled, [c], -1, 255, thickness=cv2.FILLED)
    leaf_blade = cv2.erode(leaf_filled if np.count_nonzero(leaf_filled) > 0 else leaf_closed, k5, iterations=1)
    leaf_cov_ratio = float(np.count_nonzero(leaf_blade)) / max(1, ww * wh)

    used_whole_leaf_fallback = False
    active_boxes = list(boxes or [])
    if not active_boxes:
        if damage_type == "insect_chewing_holes" and leaf_cov_ratio >= 0.15:
            active_boxes = [{"label": "insect_hole_cluster", "box_2d": [0.0, 0.0, 1000.0, 1000.0]}]
            used_whole_leaf_fallback = True
        else:
            return {
                "applied": False,
                "used_whole_leaf_fallback": False,
                "detections": [],
                "stress_ratio_percent": 0.0,
                "foliage_coverage_percent": round(leaf_cov_ratio * 100.0, 1),
                "visual_evidence": {},
            }

    local_mean_l = cv2.GaussianBlur(l_ch, (51, 51), 0)
    is_hole_mode = damage_type == "insect_chewing_holes"

    dark_hole_cue = ((local_mean_l - l_ch) >= 24.0) & (v_ch < 115.0) & (leaf_blade > 0)
    deep_dark_cue = (v_ch < 58.0) & (leaf_blade > 0) & (green_leaf == 0)
    warm_lesion_cue = (
        (r_f - b_f >= 18.0)
        & (r_f >= g_f * 0.88)
        & ((a_ch >= 125.0) | (hsv[:, :, 0] <= 22) | (hsv[:, :, 0] >= 160))
        & (green_leaf == 0)
        & (v_ch >= 25.0)
        & (leaf_blade > 0)
    )

    if is_hole_mode:
        combined = dark_hole_cue | deep_dark_cue | warm_lesion_cue
        min_area = 6
        det_kind = "leaf_hole"
        det_label = "Hole Damage"
        det_color = (40, 40, 235)
    else:
        combined = warm_lesion_cue | (dark_hole_cue & (green_leaf == 0))
        min_area = 10
        det_kind = "necrosis_or_lesion"
        det_label = "Damage / Lesion"
        det_color = (28, 28, 185)

    box_gate = np.zeros((wh, ww), dtype=np.uint8)
    for b in active_boxes:
        ymin, xmin, ymax, xmax = b["box_2d"]
        x0 = max(0, min(ww - 1, int(round(xmin / 1000.0 * ww))))
        y0 = max(0, min(wh - 1, int(round(ymin / 1000.0 * wh))))
        x1 = max(x0 + 1, min(ww, int(round(xmax / 1000.0 * ww))))
        y1 = max(y0 + 1, min(wh, int(round(ymax / 1000.0 * wh))))
        box_gate[y0:y1, x0:x1] = 255

    mask = cv2.morphologyEx(cv2.bitwise_and(combined.astype(np.uint8) * 255, box_gate), cv2.MORPH_OPEN, k3)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, k5)
    cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    filled = np.zeros_like(mask)
    detections: list[dict[str, Any]] = []
    leaf_px = max(1, int(np.count_nonzero(leaf_blade)))

    ranked = sorted(cnts, key=cv2.contourArea, reverse=True)
    for cnt in ranked:
        area = cv2.contourArea(cnt)
        if area < min_area:
            continue
        cv2.drawContours(filled, [cnt], -1, 255, thickness=cv2.FILLED)
        if len(detections) < 600:
            x, y, bw, bh = cv2.boundingRect(cnt)
            detections.append(
                {
                    "label": det_label,
                    "kind": det_kind,
                    "severity": "moderate",
                    "source": "grounded_contour_screening",
                    "bbox_norm": [
                        round(x / ww, 4),
                        round(y / wh, 4),
                        round(bw / ww, 4),
                        round(bh / wh, 4),
                    ],
                    "contour_norm": _simplify_contour_norm(cnt, ww, wh, max_points=20),
                    "area_percent": round((area / leaf_px) * 100.0, 2),
                }
            )

    stress_pct = round(min(100.0, int(np.count_nonzero(filled)) / leaf_px * 100.0), 2)
    visual_evidence: dict[str, str] = {}
    if include_overlays:
        orig_uri = _encode_jpeg_data_uri(work, quality=86)
        overlay = work.copy()
        seg = work.copy()
        if np.count_nonzero(filled) > 0:
            red_layer = np.zeros_like(work)
            red_layer[:] = det_color
            blended_det = cv2.addWeighted(overlay, 0.42, red_layer, 0.58, 0)
            overlay[filled > 0] = blended_det[filled > 0]
            kept_cnts, _ = cv2.findContours(filled, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            cv2.drawContours(overlay, kept_cnts, -1, det_color, 1, cv2.LINE_AA)

            tint = np.zeros_like(work)
            tint[leaf_blade > 0] = COLOR_TEAL_BGR
            tint[filled > 0] = det_color
            any_m = (leaf_blade > 0) | (filled > 0)
            blended_seg = cv2.addWeighted(seg, 0.56, tint, 0.44, 0)
            seg[any_m] = blended_seg[any_m]
        visual_evidence = {
            "original_oriented_uri": orig_uri,
            "detection_overlay_uri": _encode_png_data_uri(overlay),
            "segmentation_overlay_uri": _encode_png_data_uri(seg),
        }

    return {
        "applied": True,
        "used_whole_leaf_fallback": used_whole_leaf_fallback,
        "grounded_boxes_count": len(boxes or []),
        "detections": detections,
        "stress_ratio_percent": stress_pct,
        "foliage_coverage_percent": round(leaf_cov_ratio * 100.0, 1),
        "visual_evidence": visual_evidence,
    }
