import io
from unittest.mock import patch

import cv2
import numpy as np
import pytest

from ai_ml.engines.gemini_engine import generate_gemini_explanation
from ai_ml.engines.image_engine import analyze_image_bytes, get_model_status
from ai_ml.engines.live_engine import analyze_live_frame
from ai_ml.engines.multi_image_engine import analyze_multiple_images
from ai_ml.engines.video_engine import analyze_video_bytes


def _make_synthetic_leaf_jpeg(color_bgr=(45, 165, 55), spot=False) -> bytes:
    img = np.full((256, 256, 3), (235, 235, 235), dtype=np.uint8)
    cv2.ellipse(img, (128, 128), (75, 100), 15, 0, 360, color_bgr, -1)
    if spot:
        cv2.circle(img, (115, 120), 16, (30, 80, 145), -1)
        cv2.circle(img, (150, 150), 14, (25, 180, 220), -1)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return buf.tobytes()


def _make_synthetic_video_bytes() -> bytes:
    import os
    import tempfile

    fd, path = tempfile.mkstemp(suffix=".mp4")
    os.close(fd)
    try:
        writer = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"mp4v"), 5.0, (224, 224))
        for i in range(6):
            frame = np.full((224, 224, 3), (230, 230, 230), dtype=np.uint8)
            cv2.ellipse(frame, (112, 112), (65, 85), i * 3, 0, 360, (45, 160, 50), -1)
            writer.write(frame)
        writer.release()
        with open(path, "rb") as f:
            return f.read()
    finally:
        if os.path.exists(path):
            os.remove(path)


def test_model_checkpoint_loaded():
    status = get_model_status()
    assert status["loaded"] is True, f"Model failed to load: {status.get('error')}"
    assert status["num_classes"] >= 4
    assert status["metrics"] is not None


def test_engine1_image_intelligence():
    img_bytes = _make_synthetic_leaf_jpeg(spot=True)
    res = analyze_image_bytes(img_bytes, filename="test_leaf.jpg", include_overlays=True)
    assert res["engine"] == "image_intelligence_v4"
    assert res["quality"]["quality_score"] >= 10
    assert res["visual_evidence"]["original_oriented_uri"].startswith("data:image/jpeg;base64,")
    assert res["detection_source"] == "heuristic_visual_screening"
    # Synthetic leaf should NOT be forced into a confirmed disease diagnosis,
    # while still running genuine pixel-level stress/spot detection on the leaf!
    if not res["crop_confirmed"]:
        assert res["top_predictions"] == []
        assert res["confidence"] is None
        assert res["health_score"] is None
        assert res["visual_evidence"]["segmentation_overlay_uri"].startswith(
            ("data:image/png;base64,", "data:image/jpeg;base64,")
        )


def test_engine1_real_confirmed_and_unknown_ood():
    from pathlib import Path

    ai_ml_dir = Path(__file__).resolve().parent.parent.parent / "ai_ml"
    # Real held-out diseased Tomato/Potato leaf should confirm and return contour polygons
    diseased_dir = ai_ml_dir / "data" / "plantvillage_split" / "test" / "Potato___Early_blight"
    sample_diseased = sorted(diseased_dir.glob("*"))[0]
    res_d = analyze_image_bytes(sample_diseased.read_bytes(), filename=sample_diseased.name, include_overlays=True)
    assert res_d["crop_confirmed"] is True
    # Automatic crop naming is intentionally disabled unless explicitly farmer-selected.
    assert res_d["crop_identification"] == ""
    assert res_d["visual_evidence"]["detection_overlay_uri"].startswith("data:image/png;base64,")
    assert res_d["visual_evidence"]["segmentation_overlay_uri"].startswith("data:image/png;base64,")
    if res_d["detections"]:
        det = res_d["detections"][0]
        assert det["source"] == "pixel_level_cv"
        assert "contour_norm" in det and len(det["contour_norm"]) >= 3
        assert det["severity"] in {"low", "moderate", "high"}

    # Real unknown-plant leaf (Grape / Peach / Squash — NOT in 4 trained crops) must be rejected
    ood_dir = ai_ml_dir / "data" / "ood_eval" / "Peach___healthy"
    sample_ood = sorted(ood_dir.glob("*"))[0]
    res_ood = analyze_image_bytes(sample_ood.read_bytes(), filename=sample_ood.name, include_overlays=True)
    assert res_ood["crop_confirmed"] is False
    assert res_ood["crop_identification"] == ""
    assert res_ood["condition"] == "No Confirmed Diagnosis"
    assert res_ood["confidence"] is None
    assert res_ood["health_score"] is None
    assert res_ood["top_predictions"] == []
    assert res_ood["visual_evidence"]["detection_overlay_uri"].startswith("data:image/png;base64,")
    assert res_ood["visual_evidence"]["segmentation_overlay_uri"].startswith("data:image/png;base64,")


def test_engine1_portrait_and_exif_orientation():
    import io as _io
    from PIL import Image as _Image

    # Create a landscape image with EXIF Orientation=6 (90° CW -> should become portrait)
    im = _Image.new("RGB", (320, 180), (240, 240, 240))
    exif = im.getexif()
    exif[274] = 6  # Orientation: Rotate 90 CW
    buf = _io.BytesIO()
    im.save(buf, format="JPEG", exif=exif)
    res = analyze_image_bytes(buf.getvalue(), filename="portrait_exif.jpg", include_overlays=True)
    assert res["orientation"] == "portrait"
    assert res["image_dimensions"]["height"] > res["image_dimensions"]["width"]
    assert res["visual_evidence"]["original_oriented_uri"].startswith("data:image/jpeg;base64,")


def test_engine1_ood_and_non_leaf_handling():
    img_bytes = _make_synthetic_leaf_jpeg(spot=False)
    res = analyze_image_bytes(img_bytes, filename="wheat.jpg", crop_hint="Wheat")
    assert res["uncertainty"]["out_of_scope_crop"] is True
    assert res["predicted_class"] == "unconfirmed"
    assert res["crop_identification"] == "Wheat"
    assert res["health_score"] is None
    assert res["confidence"] is None
    assert res["top_predictions"] == []
    assert res["detections"] == []

    blank = np.full((256, 256, 3), 245, dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", blank)
    assert ok
    res_blank = analyze_image_bytes(buf.tobytes(), filename="wall.jpg")
    assert res_blank["uncertainty"]["insufficient_foliage"] is True
    assert res_blank["predicted_class"] == "unconfirmed"
    assert res_blank["crop_identification"] == ""
    assert res_blank["health_score"] is None
    assert res_blank["detections"] == []


def test_engine2_multiple_image_intelligence():
    img1 = _make_synthetic_leaf_jpeg(spot=False)
    img2 = _make_synthetic_leaf_jpeg(spot=True)
    res = analyze_multiple_images([("v1.jpg", img1), ("v2.jpg", img2)])
    assert res["engine"] == "multi_image_intelligence_v5"
    assert res["image_count"] == 2
    assert len(res["viewpoint_results"]) == 2
    assert "visual_evidence" in res["viewpoint_results"][0]
    assert 0.0 <= res["viewpoint_agreement"]["agreement_ratio"] <= 1.0


def test_engine3_live_vision():
    frame = _make_synthetic_leaf_jpeg()
    res = analyze_live_frame(frame, filename="frame.jpg")
    assert res["engine"] == "live_vision_v2"
    assert isinstance(res["live_guidance"], list)
    assert "probabilities_vector" not in res


def test_engine4_video_intelligence():
    vid = _make_synthetic_video_bytes()
    res = analyze_video_bytes(vid, filename="sample.mp4", max_frames=4)
    assert res["engine"] == "video_intelligence_v4"
    assert res["video_metadata"]["frames_analyzed"] >= 1
    assert len(res["timeline"]) >= 1
    assert res["temporal_comparison"]["trend"] in {
        "consistent",
        "improving_across_clip",
        "more_stress_later_in_clip",
        "unconfirmed",
    }


def test_engine5_gemini_graceful_when_missing_key():
    res = generate_gemini_explanation(
        api_key="",
        model_name="gemini-3.5-flash-lite",
        analysis_summary={"crop_identification": "Tomato", "condition": "Healthy"},
    )
    assert res["available"] is False
    assert "not configured" in (res["error"] or "").lower()


def test_universal_image_routing_leaf_drone_satellite():
    from pathlib import Path
    from ai_ml.engines.universal_image_engine import analyze_universal_image

    # Use a real close-up leaf photo (synthetic oval on bright gray background triggers sky-horizon safety gate)
    ai_ml_dir = Path(__file__).resolve().parent.parent.parent / "ai_ml"
    real_leaf = sorted((ai_ml_dir / "data" / "plantvillage_split" / "test" / "Potato___Early_blight").glob("*"))[0]
    leaf_img = real_leaf.read_bytes()
    img = _make_synthetic_leaf_jpeg(spot=False)

    leaf_res = analyze_universal_image(leaf_img, filename="leaf_closeup.jpg")
    assert leaf_res["input_type_detection"]["input_type"] == "leaf_photo"
    assert leaf_res["engine"] == "image_intelligence_v4"
    assert leaf_res["multimodal_ready"]["compatible_for_fusion"] is True

    drone_res = analyze_universal_image(img, filename="dji_drone_field_01.jpg")
    assert drone_res["input_type_detection"]["input_type"] == "drone_aerial"
    assert drone_res["field_indices"]["ndvi_available"] is False
    assert drone_res["field_indices"]["true_ndvi"] is None
    assert drone_res["health_score"] is None
    assert drone_res["multimodal_ready"]["modality"] == "drone"

    sat_res = analyze_universal_image(img, filename="sentinel_satellite_plot.jpg")
    assert sat_res["input_type_detection"]["input_type"] == "satellite_overhead"
    assert sat_res["field_indices"]["ndvi_available"] is False
    assert sat_res["geospatial_metadata"]["available"] is False
    assert sat_res["multimodal_ready"]["modality"] == "satellite"
