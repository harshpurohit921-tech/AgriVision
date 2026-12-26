"""
Engine 2 — Multiple Image Intelligence (v5)
- Analyzes every uploaded viewpoint independently under one scan/session.
- Detects exact duplicate image bytes via SHA-256 to prevent double-weighting.
- Handles partial failures gracefully: NEVER silently discards failed images or
  crashes the whole batch when one image is corrupt/unreadable.
- Uses each viewpoint's real pixel-level CV detection_source (no hardcoded heuristic tag).
- Preserves all viewpoint evidence so Analysis UI and PDF display every uploaded image.
"""

from __future__ import annotations

import hashlib
from typing import Any

import numpy as np

from .image_engine import registry
from .universal_image_engine import analyze_universal_image


def analyze_multiple_images(
    items: list[tuple[str, bytes]],
    crop_hint: str | None = None,
) -> dict[str, Any]:
    if not items:
        raise ValueError("At least one image is required for multiple-image analysis.")

    seen_hashes: dict[str, str] = {}
    view_results: list[dict[str, Any]] = []
    weights: list[float] = []
    prob_matrix: list[np.ndarray] = []
    compact_views: list[dict[str, Any]] = []
    failed_count = 0
    duplicate_count = 0

    for idx_in, (filename, data) in enumerate(items):
        digest = hashlib.sha256(data).hexdigest() if data else ""
        image_id = f"img_{idx_in + 1}_{digest[:8]}" if digest else f"img_{idx_in + 1}_empty"
        if digest and digest in seen_hashes:
            duplicate_count += 1
            compact_views.append(
                {
                    "image_id": image_id,
                    "filename": filename,
                    "status": "duplicate",
                    "duplicate_of": seen_hashes[digest],
                    "weight": 0.0,
                    "crop_confirmed": False,
                    "crop_identification": "",
                    "condition": f"Skipped duplicate of {seen_hashes[digest]}",
                    "is_healthy": False,
                    "confidence": None,
                    "health_score": None,
                    "stress_level": "none",
                    "stress_ratio_percent": 0.0,
                    "chlorosis_percent": 0.0,
                    "necrosis_percent": 0.0,
                    "detections": [],
                    "reference_contours": [],
                    "detections_count": 0,
                    "detection_message": f"Identical bytes to {seen_hashes[digest]} — excluded from fusion weighting.",
                    "visual_evidence": {},
                }
            )
            continue

        try:
            res = analyze_universal_image(data, filename=filename, include_overlays=True, crop_hint=crop_hint)
        except Exception as exc:
            failed_count += 1
            compact_views.append(
                {
                    "image_id": image_id,
                    "filename": filename,
                    "status": "failed",
                    "error": str(exc)[:220],
                    "weight": 0.0,
                    "crop_confirmed": False,
                    "crop_identification": "",
                    "condition": "Image could not be analyzed",
                    "is_healthy": False,
                    "confidence": None,
                    "health_score": None,
                    "stress_level": "none",
                    "stress_ratio_percent": 0.0,
                    "chlorosis_percent": 0.0,
                    "necrosis_percent": 0.0,
                    "detections": [],
                    "reference_contours": [],
                    "detections_count": 0,
                    "detection_message": f"Failed: {str(exc)[:180]}",
                    "visual_evidence": {},
                }
            )
            continue

        if digest:
            seen_hashes[digest] = filename

        conf_for_w = float(res.get("raw_top_confidence") or 0.5)
        sharp_boost = 1.15 if res["quality"]["is_sharp"] else 0.75
        foliage_boost = 1.0 if res["stress_assessment"]["foliage_coverage_percent"] >= 10 else 0.65
        w = max(0.08, conf_for_w * sharp_boost * foliage_boost)
        weights.append(w)
        pv = res.get("probabilities_vector")
        prob_matrix.append(np.array(pv, dtype=np.float64) if pv else np.zeros(len(registry.classes), dtype=np.float64))
        view_results.append(res)
        compact_views.append(
            {
                "image_id": image_id,
                "engine": res.get("engine"),
                "predicted_class": res.get("predicted_class"),
                "input_type_detection": res.get("input_type_detection"),
                "field_analysis": res.get("field_analysis"),
                "field_indices": res.get("field_indices"),
                "filename": res["filename"],
                "status": "completed",
                "weight": 0.0,  # filled after normalization below
                "crop_confirmed": bool(crop_hint and str(crop_hint).strip()),
                "crop_identification": (crop_hint or "").strip(),
                "condition": res["condition"],
                "is_healthy": res["is_healthy"],
                "confidence": res["confidence"],
                "health_score": res["health_score"],
                "stress_level": res["stress_assessment"]["stress_level"],
                "stress_ratio_percent": res["stress_assessment"]["stress_ratio_percent"],
                "chlorosis_percent": res["stress_assessment"]["chlorosis_percent"],
                "necrosis_percent": res["stress_assessment"]["necrosis_percent"],
                "stress_assessment": res["stress_assessment"],
                "quality": res["quality"],
                "detections": res["detections"],
                "reference_contours": res.get("reference_contours", []),
                "detections_count": len(res["detections"]),
                "detection_source": res.get("detection_source", "heuristic_visual_screening"),
                "detection_message": res.get("detection_message", ""),
                "visual_evidence": res["visual_evidence"],
            }
        )

    if not view_results:
        first_err = next((v.get("error") for v in compact_views if v.get("status") == "failed"), "No valid images could be analyzed.")
        raise ValueError(f"All {len(items)} image(s) failed processing: {first_err}")

    w_arr = np.array(weights, dtype=np.float64)
    w_arr = w_arr / np.sum(w_arr)
    fused_probs = np.sum(np.vstack(prob_matrix) * w_arr[:, None], axis=0)

    # Backfill normalized weights onto completed entries
    wi = 0
    for cv_entry in compact_views:
        if cv_entry["status"] == "completed":
            cv_entry["weight"] = round(float(w_arr[wi]), 3)
            wi += 1

    classes = registry.classes
    meta_list = registry.class_metadata
    top_indices = np.argsort(fused_probs)[::-1][:5]
    top_predictions = []
    for idx in top_indices:
        meta = meta_list[idx] if idx < len(meta_list) else {"crop": classes[idx], "condition": "", "is_healthy": "false"}
        top_predictions.append(
            {
                "class_name": classes[idx],
                "crop": meta.get("crop", classes[idx]),
                "condition": meta.get("condition", ""),
                "is_healthy": meta.get("is_healthy") == "true",
                "probability": round(float(fused_probs[idx]), 4),
            }
        )

    best = top_predictions[0]
    best_class = best["class_name"]

    confirmed_views = [r for r in view_results if r.get("crop_confirmed") is True]
    agreeing = sum(1 for r in confirmed_views if r["predicted_class"] == best_class)
    agreement_ratio = agreeing / len(view_results)

    scored_pairs = [
        (r["health_score"], w_arr[i])
        for i, r in enumerate(view_results)
        if r["health_score"] is not None
    ]
    avg_health: float | None = None
    if scored_pairs:
        vals, wts = zip(*scored_pairs)
        avg_health = round(float(np.average(vals, weights=wts)), 1)

    avg_stress = float(np.average([r["stress_assessment"]["stress_ratio_percent"] for r in view_results], weights=w_arr))
    avg_chl = float(np.average([r["stress_assessment"]["chlorosis_percent"] for r in view_results], weights=w_arr))
    avg_nec = float(np.average([r["stress_assessment"]["necrosis_percent"] for r in view_results], weights=w_arr))

    rep_idx = int(np.argmax(w_arr))
    rep_view = view_results[rep_idx]

    any_ood = all(r["uncertainty"].get("out_of_scope_crop") for r in view_results)
    has_disease_view = any(r["status_kind"] == "disease" for r in view_results)
    has_healthy_view = any(r["status_kind"] == "healthy" for r in view_results)

    if any_ood or len(confirmed_views) == 0:
        crop_confirmed = False
        uncertainty_level = "high"
        display_crop = (crop_hint or "").strip()
        display_condition = "No Confirmed Diagnosis"
        display_healthy = False
        final_conf = None
        final_class = "unconfirmed"
        final_top_preds = []
        final_detections = rep_view.get("detections", [])
        final_ref_contours = rep_view.get("reference_contours", [])
        final_detection_msg = rep_view.get("detection_message", "")
    elif has_disease_view and has_healthy_view:
        crop_confirmed = True
        uncertainty_level = "moderate"
        display_crop = (crop_hint or "").strip()
        display_condition = "Mixed Findings Across Viewpoints"
        display_healthy = False
        final_conf = round(float(best["probability"]), 4)
        final_class = "mixed"
        final_top_preds = []
        final_detections = rep_view["detections"]
        final_ref_contours = rep_view.get("reference_contours", [])
        final_detection_msg = rep_view.get("detection_message", "")
    else:
        crop_confirmed = True
        display_crop = (crop_hint or "").strip()
        display_condition = best["condition"]
        display_healthy = best["is_healthy"]
        final_conf = round(float(best["probability"]), 4)
        final_class = best_class
        uncertainty_level = "low" if (agreement_ratio >= 0.75 and best["probability"] >= 0.85) else "moderate"
        final_top_preds = []
        final_detections = rep_view["detections"]
        final_ref_contours = rep_view.get("reference_contours", [])
        final_detection_msg = rep_view.get("detection_message", "")

    limitations = list(rep_view["limitations"])
    if failed_count > 0:
        limitations.insert(
            0,
            f"{failed_count} of {len(items)} uploaded image(s) failed processing and are listed individually below.",
        )
    if duplicate_count > 0:
        limitations.insert(
            0,
            f"{duplicate_count} duplicate image(s) were detected and excluded from fusion weighting to prevent double counting.",
        )
    if has_disease_view and has_healthy_view:
        limitations.insert(
            0,
            "Some images appeared healthy while others showed signs of disease. Review each individual viewpoint below.",
        )

    return {
        "engine": "multi_image_intelligence_v5",
        "image_count": len(items),
        "processed_count": len(view_results),
        "failed_count": failed_count,
        "duplicate_count": duplicate_count,
        "partial_failure": failed_count > 0,
        "crop_confirmed": crop_confirmed,
        "crop_identification": display_crop,
        "condition": display_condition,
        "is_healthy": display_healthy,
        "predicted_class": final_class,
        "health_score": avg_health,
        "confidence": final_conf,
        "viewpoint_agreement": {
            "agreeing_views": agreeing,
            "total_views": len(view_results),
            "agreement_ratio": round(agreement_ratio, 3),
        },
        "uncertainty": {
            "level": uncertainty_level,
            "out_of_scope_crop": any_ood,
            "supported_crops": sorted({m.get("crop", "") for m in meta_list if m.get("crop")}),
        },
        "top_predictions": final_top_preds,
        "quality": rep_view["quality"],
        "stress_assessment": {
            "stress_level": "none" if avg_stress < 1.5 else ("mild" if avg_stress < 4 else ("moderate" if avg_stress < 12 else "high")),
            "stress_ratio_percent": round(avg_stress, 2),
            "chlorosis_percent": round(avg_chl, 2),
            "necrosis_percent": round(avg_nec, 2),
        },
        "detections": final_detections,
        "reference_contours": final_ref_contours,
        "detection_source": rep_view.get("detection_source", "pixel_level_cv"),
        "detection_message": final_detection_msg,
        "pest_screening": rep_view["pest_screening"],
        "visual_evidence": rep_view["visual_evidence"],
        "representative_filename": rep_view["filename"],
        "viewpoint_results": compact_views,
        "limitations": limitations,
    }
