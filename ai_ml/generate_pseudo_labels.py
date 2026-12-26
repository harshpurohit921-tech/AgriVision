"""
AgriVision — Automated Model B Pseudo-Label Proposal Generator (auto_v1)

Pipeline:
  Stage 1: Gemini semantic verification (Healthy/Unsuitable -> 0 proposals, stop).
  Stage 2: Gemini box_2d spatial grounding ([ymin, xmin, ymax, xmax] normalized 0..1000).
  Stage 3: Candidate pixel masks strictly inside grounded boxes using dual local cues
           (dark-hole local contrast + warm necrotic/lesion cue, excluding strong green).
  Stage 4: Confidence, uncertainty, over-segmentation & empty-box flags + side-by-side visuals.

STRICT SAFETY RULES:
  - Writes ONLY to `AgriVision/ai_ml/data/damage_seg/candidate_proposals/auto_v1/`.
  - NEVER writes to `damage_seg/masks/`.
  - NEVER reads or touches `regression_10/`.
  - NEVER modifies production models, thresholds, or backend endpoints.
  - NEVER trains Model B.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))
if str(PROJECT_ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT / "backend"))

from app.config import get_settings  # noqa: E402
from ai_ml.engines.gemini_engine import generate_gemini_explanation  # noqa: E402

SEG_ROOT = BASE_DIR / "data" / "damage_seg"
IMG_DIR = SEG_ROOT / "images"
OUT_DIR = SEG_ROOT / "candidate_proposals" / "auto_v1"

GROUNDING_PROMPT = (
    "Detect all clearly visible physical leaf damage regions (insect-chewed holes, "
    "perforations, shot-hole clusters, necrotic lesions, fungal spots, rust pustules) "
    "inside the leaf blades. Do NOT detect water droplets, reflections, shadows, veins, "
    "healthy green tissue, soil, stems, or image borders. "
    "Do NOT mention or guess any crop or plant species name. "
    "If no reliable damage is visible, return []. "
    "Return a JSON array of objects with exactly: "
    '{"label": "insect_hole_cluster|necrotic_lesion|fungal_spot|physical_damage", '
    '"box_2d": [ymin, xmin, ymax, xmax]} '
    "with coordinates normalized to 0..1000."
)


def _gemini_ground_boxes(api_key: str, model_name: str, image_bytes: bytes, mime_type: str) -> list[dict[str, Any]]:
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=api_key)
    for attempt in range(3):
        try:
            resp = client.models.generate_content(
                model=model_name,
                contents=[types.Part.from_bytes(data=image_bytes, mime_type=mime_type), GROUNDING_PROMPT],
                config=types.GenerateContentConfig(temperature=0.0, response_mime_type="application/json"),
            )
            parsed = json.loads((resp.text or "[]").strip())
            if not isinstance(parsed, list):
                return []
            clean: list[dict[str, Any]] = []
            for item in parsed:
                if not isinstance(item, dict):
                    continue
                box = item.get("box_2d")
                if isinstance(box, list) and len(box) == 4:
                    try:
                        y0, x0, y1, x1 = [max(0.0, min(1000.0, float(v))) for v in box]
                    except (TypeError, ValueError):
                        continue
                    if y1 > y0 and x1 > x0:
                        clean.append({
                            "label": str(item.get("label") or "damage_region").strip(),
                            "box_2d": [y0, x0, y1, x1],
                        })
            return clean
        except Exception:
            if attempt < 2:
                time.sleep(0.8 * (2 ** attempt))
                continue
            return []
    return []


def _segment_inside_boxes(bgr: np.ndarray, boxes: list[dict[str, Any]]) -> tuple[np.ndarray, np.ndarray, list[dict[str, Any]]]:
    h, w = bgr.shape[:2]
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
    b_f, g_f, r_f = cv2.split(bgr.astype(np.float32))
    exg = 2.0 * g_f - r_f - b_f
    l_ch = lab[:, :, 0].astype(np.float32)
    a_ch = lab[:, :, 1].astype(np.float32)
    v_ch = hsv[:, :, 2].astype(np.float32)

    strong_green = (exg > 24.0) & (g_f > r_f + 6.0) & (a_ch <= 116.0)
    local_mean_l = cv2.GaussianBlur(l_ch, (21, 21), 0)

    # Cue A: Warm brown / necrotic / fungal spot discoloration
    cue_a = (
        (r_f - b_f >= 16.0)
        & (r_f >= g_f * 0.86)
        & ((a_ch >= 125.0) | (hsv[:, :, 0] <= 22) | (hsv[:, :, 0] >= 160))
        & (~strong_green)
        & (v_ch >= 25.0)
    )
    # Cue B: Dark-hole / dark-lesion local contrast (works on canopy-backed holes!)
    cue_b = (
        ((local_mean_l - l_ch) >= 24.0)
        & (v_ch < 130.0)
        & (~strong_green)
    )

    k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    cand_full = np.zeros((h, w), dtype=np.uint8)
    unc_full = np.zeros((h, w), dtype=np.uint8)
    box_stats: list[dict[str, Any]] = []

    for idx, b in enumerate(boxes):
        ymin, xmin, ymax, xmax = b["box_2d"]
        x0 = max(0, min(w - 1, int(round(xmin / 1000.0 * w))))
        y0 = max(0, min(h - 1, int(round(ymin / 1000.0 * h))))
        x1 = max(x0 + 1, min(w, int(round(xmax / 1000.0 * w))))
        y1 = max(y0 + 1, min(h, int(round(ymax / 1000.0 * h))))

        roi_a = cue_a[y0:y1, x0:x1]
        roi_b = cue_b[y0:y1, x0:x1]
        roi_union = (roi_a | roi_b).astype(np.uint8) * 255
        roi_both = (roi_a & roi_b).astype(np.uint8) * 255
        roi_union = cv2.morphologyEx(roi_union, cv2.MORPH_OPEN, k3)
        roi_both = cv2.morphologyEx(roi_both, cv2.MORPH_OPEN, k3)

        # Boundary ring + single-cue disagreement flagged as uncertain
        dil = cv2.dilate(roi_union, k3, iterations=1)
        ero = cv2.erode(roi_union, k3, iterations=1)
        boundary_ring = cv2.subtract(dil, ero)
        roi_unc = cv2.bitwise_or(cv2.bitwise_xor(roi_union, roi_both), boundary_ring)

        cand_full[y0:y1, x0:x1] = cv2.bitwise_or(cand_full[y0:y1, x0:x1], roi_union)
        unc_full[y0:y1, x0:x1] = cv2.bitwise_or(unc_full[y0:y1, x0:x1], roi_unc)

        box_area = max(1, (x1 - x0) * (y1 - y0))
        fill_pct = round(int(np.count_nonzero(roi_union)) / box_area * 100.0, 2)
        both_pct = round(int(np.count_nonzero(roi_both)) / max(1, int(np.count_nonzero(roi_union))) * 100.0, 1)
        box_stats.append({
            "box_index": idx + 1,
            "label": b["label"],
            "px_rect": [x0, y0, x1, y1],
            "fill_ratio_pct": fill_pct,
            "two_cue_agreement_pct": both_pct,
            "empty_or_missed": fill_pct < 0.5,
            "over_segmentation_risk": fill_pct > 65.0,
        })

    return cand_full, unc_full, box_stats


def process_image(img_path: Path, api_key: str, model_name: str) -> dict[str, Any]:
    raw = img_path.read_bytes()
    bgr = cv2.imread(str(img_path))
    h, w = bgr.shape[:2]
    stem = img_path.stem
    t0 = time.perf_counter()

    # Stage 1: Independent Gemini semantic verification
    sem = generate_gemini_explanation(
        api_key=api_key,
        model_name=model_name,
        analysis_summary={"image_dimensions": {"width": w, "height": h}},
        context={},
        language="en",
        image_bytes=raw,
        mime_type="image/png",
    )
    is_suitable = sem.get("is_suitable_leaf_image") is not False
    health_status = str(sem.get("health_status") or "Inconclusive")

    # Save exact original copy
    orig_out = OUT_DIR / f"{stem}_original.png"
    orig_out.write_bytes(raw)

    # Gate: Healthy or unsuitable -> strictly ZERO proposals
    if not sem.get("available") or not is_suitable or health_status == "Healthy":
        empty_mask = np.zeros((h, w), dtype=np.uint8)
        Image.fromarray(empty_mask, mode="L").save(OUT_DIR / f"{stem}_candidate_mask.png")
        Image.fromarray(empty_mask, mode="L").save(OUT_DIR / f"{stem}_uncertain_mask.png")
        return {
            "filename": img_path.name,
            "dimensions": f"{w}x{h}",
            "stage1_health_status": health_status,
            "stage1_suitable": is_suitable,
            "stage2_boxes_count": 0,
            "candidate_px": 0,
            "candidate_pct": 0.0,
            "uncertain_px": 0,
            "uncertainty_ratio": 0.0,
            "missed_or_empty_boxes": 0,
            "over_segmentation_boxes": 0,
            "proposal_status": "zero_proposals_healthy_or_blocked",
            "latency_s": round(time.perf_counter() - t0, 2),
        }

    # Stage 2: Gemini box_2d spatial grounding
    boxes = _gemini_ground_boxes(api_key, model_name, raw, "image/png")

    # Stage 3: Candidate pixel mask strictly inside grounded boxes
    cand_mask, unc_mask, box_stats = _segment_inside_boxes(bgr, boxes)

    # Verify exact dimensions & binary values strictly
    assert cand_mask.shape == (h, w) and unc_mask.shape == (h, w)
    Image.fromarray(cand_mask, mode="L").save(OUT_DIR / f"{stem}_candidate_mask.png")
    Image.fromarray(unc_mask, mode="L").save(OUT_DIR / f"{stem}_uncertain_mask.png")

    # Render Gemini boxes image + candidate/uncertain overlay
    vis_boxes = bgr.copy()
    for bs in box_stats:
        x0, y0, x1, y1 = bs["px_rect"]
        cv2.rectangle(vis_boxes, (x0, y0), (x1, y1), (0, 200, 255), 2)
    cv2.imwrite(str(OUT_DIR / f"{stem}_gemini_boxes.png"), vis_boxes)

    vis_seg = bgr.copy()
    red = np.zeros_like(vis_seg); red[:] = (40, 40, 235)
    amb = np.zeros_like(vis_seg); amb[:] = (0, 175, 255)
    if np.count_nonzero(cand_mask) > 0:
        b1 = cv2.addWeighted(vis_seg, 0.45, red, 0.55, 0)
        vis_seg[cand_mask > 0] = b1[cand_mask > 0]
    if np.count_nonzero(unc_mask) > 0:
        b2 = cv2.addWeighted(vis_seg, 0.65, amb, 0.35, 0)
        vis_seg[unc_mask > 0] = b2[unc_mask > 0]

    # Side-by-side comparison (scaled uniformly for readable review)
    target_h = min(420, h)
    scale = target_h / h
    tw = max(1, int(round(w * scale)))
    panel = np.hstack([
        cv2.resize(bgr, (tw, target_h)),
        cv2.resize(vis_boxes, (tw, target_h)),
        cv2.resize(vis_seg, (tw, target_h)),
    ])
    cv2.imwrite(str(OUT_DIR / f"{stem}_side_by_side.jpg"), panel, [int(cv2.IMWRITE_JPEG_QUALITY), 88])

    cand_px = int(np.count_nonzero(cand_mask))
    unc_px = int(np.count_nonzero(unc_mask))
    total_px = max(1, h * w)
    missed = sum(1 for bs in box_stats if bs["empty_or_missed"])
    overseg = sum(1 for bs in box_stats if bs["over_segmentation_risk"])
    unc_ratio = round(unc_px / max(1, cand_px), 2)

    if len(boxes) == 0 or cand_px == 0:
        status = "rejected_empty_proposal"
    elif overseg > 0 or unc_ratio > 0.85:
        status = "flagged_uncertain_needs_review"
    else:
        status = "candidate_ready_for_human_review"

    return {
        "filename": img_path.name,
        "dimensions": f"{w}x{h}",
        "stage1_health_status": health_status,
        "stage1_severity": sem.get("severity"),
        "stage1_damage_type": sem.get("damage_type"),
        "stage2_boxes_count": len(boxes),
        "candidate_px": cand_px,
        "candidate_pct": round(cand_px / total_px * 100.0, 2),
        "uncertain_px": unc_px,
        "uncertainty_ratio": unc_ratio,
        "missed_or_empty_boxes": missed,
        "over_segmentation_boxes": overseg,
        "proposal_status": status,
        "box_stats": box_stats,
        "latency_s": round(time.perf_counter() - t0, 2),
    }


def main() -> None:
    settings = get_settings()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # Process all 10 damaged training images + 1 healthy sanity gate image
    targets = sorted(
        p for p in IMG_DIR.glob("*.png")
        if p.name.startswith("damaged_") or p.name.startswith("insect_damaged_") or p.name == "healthy_wet_leaves_001.png"
    )
    results = []
    for p in targets:
        r = process_image(p, settings.GEMINI_API_KEY, settings.GEMINI_MODEL)
        results.append(r)
        print(
            f"[{r['filename']}] stage1={r['stage1_health_status']} | boxes={r['stage2_boxes_count']} | "
            f"cand={r['candidate_px']}px ({r['candidate_pct']}%) | unc_ratio={r['uncertainty_ratio']} | "
            f"status={r['proposal_status']} | {r['latency_s']}s"
        )
    summary_path = OUT_DIR / "auto_v1_proposals_report.json"
    summary_path.write_text(json.dumps({"note": "Pseudo-label proposals ONLY — NOT ground truth. Written strictly outside damage_seg/masks/ and regression_10/.", "results": results}, indent=2), encoding="utf-8")
    print(f"\nSaved report to {summary_path}")


if __name__ == "__main__":
    main()
