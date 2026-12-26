"""
Engine 4 — Video Intelligence (v4)
Uses OpenCV VideoCapture to extract uniformly sampled keyframes from an uploaded
video, runs OOD-calibrated Image Intelligence on each frame, preserves mixed
healthy+diseased frame honesty, and produces a temporal comparison timeline.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import os
import tempfile
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from .image_engine import analyze_image_bytes, registry

VIDEO_FRAME_MAX_SIDE = 960
VIDEO_FRAME_JPEG_QUALITY = 82


def _resize_frame_if_needed(frame: np.ndarray, max_side: int = VIDEO_FRAME_MAX_SIDE) -> np.ndarray:
    h, w = frame.shape[:2]
    longest = max(h, w)
    if longest <= max_side:
        return frame
    scale = max_side / float(longest)
    return cv2.resize(
        frame,
        (max(1, int(w * scale)), max(1, int(h * scale))),
        interpolation=cv2.INTER_AREA,
    )


def _frame_thumb_gray(frame: np.ndarray) -> np.ndarray:
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    return cv2.resize(gray, (96, 96), interpolation=cv2.INTER_AREA)


def analyze_video_bytes(
    video_bytes: bytes,
    filename: str = "crop_video.mp4",
    max_frames: int = 5,
    crop_hint: str | None = None,
) -> dict[str, Any]:
    t0 = time.perf_counter()
    suffix = Path(filename).suffix.lower() or ".mp4"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(video_bytes)
        tmp_path = tmp.name

    duplicate_frames_skipped = 0
    try:
        cap = cv2.VideoCapture(tmp_path)
        if not cap.isOpened():
            raise ValueError(f"OpenCV could not open video '{filename}'.")

        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        duration_sec = round(total_frames / fps, 2) if fps > 0 and total_frames > 0 else 0.0

        sample_count = min(max_frames, max(1, total_frames if total_frames > 0 else max_frames))
        if total_frames > 0:
            indices = sorted(set(np.linspace(0, total_frames - 1, sample_count, dtype=int).tolist()))
        else:
            indices = list(range(sample_count))

        extracted: list[tuple[int, float, bytes]] = []
        seen_thumbs: list[np.ndarray] = []
        for fidx in indices:
            cap.set(cv2.CAP_PROP_POS_FRAMES, fidx)
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            frame = _resize_frame_if_needed(frame)
            th = _frame_thumb_gray(frame)
            is_dup = any(
                float(np.mean(np.abs(th.astype(np.float32) - prev.astype(np.float32)))) < 3.0
                for prev in seen_thumbs
            )
            if is_dup and len(extracted) >= 1:
                duplicate_frames_skipped += 1
                continue
            seen_thumbs.append(th)
            ok_enc, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, VIDEO_FRAME_JPEG_QUALITY])
            if not ok_enc:
                continue
            ts = round(fidx / fps, 2) if fps > 0 else round(float(fidx), 2)
            extracted.append((fidx, ts, buf.tobytes()))
        cap.release()
    finally:
        try:
            os.remove(tmp_path)
        except OSError:
            pass

    if not extracted:
        raise ValueError("No readable video frames could be extracted.")

    def _analyze_one(entry: tuple[int, float, bytes]) -> tuple[int, float, bytes, dict[str, Any]]:
        fidx, ts, fbytes = entry
        res = analyze_image_bytes(
            fbytes,
            filename=f"{filename}@frame_{fidx}.jpg",
            include_overlays=True,
            crop_hint=crop_hint,
        )
        return fidx, ts, fbytes, res

    if len(extracted) > 1:
        with ThreadPoolExecutor(max_workers=min(4, len(extracted))) as pool:
            analyzed_frames = list(pool.map(_analyze_one, extracted))
    else:
        analyzed_frames = [_analyze_one(extracted[0])]

    frame_results: list[dict[str, Any]] = []
    prob_list: list[np.ndarray] = []
    weights: list[float] = []

    for fidx, ts, _fbytes, res in analyzed_frames:
        w = max(0.08, float(res.get("raw_top_confidence") or 0.5) * (1.15 if res["quality"]["is_sharp"] else 0.75))
        weights.append(w)
        prob_list.append(np.array(res["probabilities_vector"], dtype=np.float64))
        frame_results.append(
            {
                "frame_index": fidx,
                "timestamp_seconds": ts,
                "crop_confirmed": res.get("crop_confirmed", False),
                "status_kind": res.get("status_kind", "unconfirmed"),
                "crop_identification": res["crop_identification"],
                "condition": res["condition"],
                "predicted_class": res["predicted_class"],
                "is_healthy": res["is_healthy"],
                "confidence": res["confidence"],
                "health_score": res["health_score"],
                "stress_ratio_percent": res["stress_assessment"]["stress_ratio_percent"],
                "stress_level": res["stress_assessment"]["stress_level"],
                "sharpness": res["quality"]["blur_variance"],
                "visual_evidence": res["visual_evidence"],
                "_raw_detections": res["detections"],
                "_ref_contours": res.get("reference_contours", []),
                "_detection_message": res.get("detection_message", ""),
                "_pest_screening": res["pest_screening"],
                "_limitations": res["limitations"],
                "_stress": res["stress_assessment"],
            }
        )

    w_arr = np.array(weights, dtype=np.float64)
    w_arr = w_arr / np.sum(w_arr)
    fused_probs = np.sum(np.vstack(prob_list) * w_arr[:, None], axis=0)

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
    confirmed_frames = [f for f in frame_results if f["crop_confirmed"]]
    has_disease_frame = any(f["status_kind"] == "disease" for f in confirmed_frames)
    has_healthy_frame = any(f["status_kind"] == "healthy" for f in confirmed_frames)

    health_scores = [f["health_score"] for f in frame_results if f["health_score"] is not None]
    stress_scores = [f["stress_ratio_percent"] for f in frame_results]
    agreeing = sum(1 for f in confirmed_frames if f["predicted_class"] == best["class_name"])

    if health_scores:
        mid = max(1, len(health_scores) // 2)
        first_half = float(np.mean(health_scores[:mid]))
        second_half = float(np.mean(health_scores[mid:])) if len(health_scores) > 1 else first_half
        delta = round(second_half - first_half, 1)
        avg_health_out: float | None = round(float(np.mean(health_scores)), 1)
        min_health_out: float | None = round(float(min(health_scores)), 1)
        max_health_out: float | None = round(float(max(health_scores)), 1)
        if abs(delta) < 3.0:
            temporal_trend = "consistent"
        elif delta > 0:
            temporal_trend = "improving_across_clip"
        else:
            temporal_trend = "more_stress_later_in_clip"
    else:
        first_half = 0.0
        second_half = 0.0
        delta = 0.0
        avg_health_out = None
        min_health_out = None
        max_health_out = None
        temporal_trend = "unconfirmed"

    best_frame_idx = int(np.argmax(w_arr))
    best_frame = frame_results[best_frame_idx]

    if len(confirmed_frames) == 0:
        crop_confirmed = False
        display_crop = (crop_hint or "").strip()
        display_condition = "No Confirmed Diagnosis"
        display_healthy = False
        final_class = "unconfirmed"
        final_conf = None
        final_top_preds = []
        final_detections = best_frame["_raw_detections"]
        final_ref_contours = best_frame["_ref_contours"]
        final_detection_msg = best_frame["_detection_message"]
        uncertainty_level = "high"
    elif has_disease_frame and has_healthy_frame:
        # Never hide diseased frames behind "Healthy"!
        crop_confirmed = True
        display_crop = best["crop"]
        display_condition = "Mixed Findings Across Frames"
        display_healthy = False
        final_class = "mixed"
        final_conf = round(float(best["probability"]), 4)
        final_top_preds = top_predictions
        final_detections = best_frame["_raw_detections"]
        final_ref_contours = best_frame["_ref_contours"]
        final_detection_msg = best_frame["_detection_message"]
        uncertainty_level = "moderate"
    else:
        crop_confirmed = True
        display_crop = (crop_hint or "").strip()
        display_condition = best["condition"]
        display_healthy = best["is_healthy"]
        final_class = best["class_name"]
        final_conf = round(float(best["probability"]), 4)
        final_top_preds = []
        final_detections = best_frame["_raw_detections"]
        final_ref_contours = best_frame["_ref_contours"]
        final_detection_msg = best_frame["_detection_message"]
        uncertainty_level = "low" if (agreeing / len(frame_results) >= 0.75 and best["probability"] >= 0.80) else "moderate"

    timeline = [
        {
            "frame_index": f["frame_index"],
            "timestamp_seconds": f["timestamp_seconds"],
            "crop_confirmed": bool(crop_hint and str(crop_hint).strip()),
            "crop_identification": (crop_hint or "").strip(),
            "condition": f["condition"],
            "confidence": f["confidence"],
            "health_score": f["health_score"],
            "stress_ratio_percent": f["stress_ratio_percent"],
            "stress_level": f["stress_level"],
            "stress_assessment": f["_stress"],
            "sharpness": f["sharpness"],
            "detections": f["_raw_detections"],
            "reference_contours": f["_ref_contours"],
            "detections_count": len(f["_raw_detections"]),
            "detection_message": f["_detection_message"],
            "visual_evidence": f["visual_evidence"],
        }
        for f in frame_results
    ]

    limitations = list(best_frame["_limitations"]) + [
        "Video analysis samples up to 8 keyframes; rapid motion blur can reduce frame accuracy."
    ]
    if has_disease_frame and has_healthy_frame:
        limitations.insert(
            0,
            "Some video frames appeared healthy while others showed signs of disease. Review the frame-by-frame timeline below.",
        )

    return {
        "engine": "video_intelligence_v4",
        "filename": filename,
        "video_metadata": {
            "total_frames": total_frames,
            "fps": round(fps, 2),
            "duration_seconds": duration_sec,
            "frames_analyzed": len(frame_results),
            "duplicate_frames_skipped": duplicate_frames_skipped,
            "local_processing_seconds": round(time.perf_counter() - t0, 2),
        },
        "crop_confirmed": crop_confirmed,
        "crop_identification": display_crop,
        "condition": display_condition,
        "is_healthy": display_healthy,
        "predicted_class": final_class,
        "health_score": avg_health_out,
        "confidence": final_conf,
        "temporal_comparison": {
            "trend": temporal_trend,
            "first_half_avg_health": round(first_half, 1) if health_scores else None,
            "second_half_avg_health": round(second_half, 1) if health_scores else None,
            "health_delta": delta,
            "min_health_score": min_health_out,
            "max_health_score": max_health_out,
            "avg_stress_percent": round(float(np.mean(stress_scores)), 2),
            "frame_agreement": f"{agreeing}/{len(frame_results)}",
        },
        "uncertainty": {"level": uncertainty_level},
        "top_predictions": final_top_preds,
        "stress_assessment": best_frame["_stress"],
        "_frame_bytes_by_index": {fidx: fbytes for fidx, _ts, fbytes in extracted},
        "detections": final_detections,
        "reference_contours": final_ref_contours,
        "detection_source": "heuristic_visual_screening",
        "detection_message": final_detection_msg,
        "pest_screening": best_frame["_pest_screening"],
        "visual_evidence": best_frame["visual_evidence"],
        "timeline": timeline,
        "limitations": limitations,
    }
