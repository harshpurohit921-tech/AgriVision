"""
Engine 5 — Independent Crop Health Vision Intelligence (internal Gemini service)
Analyzes the ACTUAL uploaded crop image bytes strictly for HEALTH, DAMAGE, SYMPTOMS,
and SAFE NEXT STEPS — automatic crop/plant species naming is COMPLETELY DISABLED.
  1. Never asks Gemini to identify or guess crop/plant species names.
  2. Never biased by unverified heuristic OpenCV counts or OOD-rejected predictions.
  3. Never fabricates diagnoses, percentages, detections, or fake fallback steps on
     API errors or rate limits.
  4. Handles transient ServerError / 429 / timeout with short exponential backoff.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from typing import Any

import cv2
import numpy as np

logger = logging.getLogger("agrivision.gemini")

_CLIENT_LOCK = threading.Lock()
_CLIENT_CACHE: dict[str, Any] = {}


def _get_genai_client(api_key: str) -> Any:
    """Reuse a persistent google.genai.Client per API key to avoid repeated TLS handshakes."""
    key = (api_key or "").strip()
    with _CLIENT_LOCK:
        client = _CLIENT_CACHE.get(key)
        if client is None:
            from google import genai
            client = genai.Client(api_key=key)
            _CLIENT_CACHE[key] = client
        return client


def _prepare_gemini_image_bytes(
    image_bytes: bytes,
    mime_type: str = "image/jpeg",
    max_side: int = 1024,
    quality: int = 82,
) -> tuple[bytes, str]:
    """
    Compress oversized images strictly for Gemini API upload while keeping the
    original full-resolution bytes untouched for Stage 3 pixel-level segmentation.
    Small JPEGs already <= max_side and <= 150 KB are returned verbatim.
    """
    actual_mime = _detect_mime_type(image_bytes, fallback=mime_type)
    if actual_mime == "image/jpeg" and len(image_bytes) <= 150_000:
        return image_bytes, actual_mime
    try:
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if img is None:
            return image_bytes, actual_mime
        h, w = img.shape[:2]
        longest = max(h, w)
        if longest > max_side:
            scale = max_side / float(longest)
            img = cv2.resize(img, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_AREA)
        elif actual_mime == "image/jpeg" and len(image_bytes) <= 220_000:
            return image_bytes, actual_mime
        ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
        if ok and len(buf) < len(image_bytes):
            return buf.tobytes(), "image/jpeg"
    except Exception:
        pass
    return image_bytes, actual_mime

LANGUAGE_NAMES = {
    "en": "English",
    "hi": "Hindi (Devanagari script)",
    "mr": "Marathi (Devanagari script)",
}

VALID_HEALTH_STATUSES = {
    "Healthy",
    "Possible Stress",
    "Possible Damage",
    "Unhealthy",
    "Inconclusive",
}

VALID_DAMAGE_TYPES = {
    "none",
    "insect_chewing_holes",
    "disease_lesion",
    "nutrient_or_water_stress",
    "physical_tear",
    "mixed",
    "inconclusive",
}

VALID_SEVERITIES = {"none", "mild", "moderate", "severe"}
VALID_CONF_LEVELS = {"high", "medium", "low"}


def get_safe_fallback_recommendations(condition: str | None, crop_confirmed: bool) -> list[str]:
    return []


def _safe_parse_json_object(raw_text: str) -> dict[str, Any]:
    text = (raw_text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    parsed = json.loads(text)
    if isinstance(parsed, list):
        first = parsed[0] if parsed else {}
        return first if isinstance(first, dict) else {}
    return parsed if isinstance(parsed, dict) else {}


def _detect_mime_type(image_bytes: bytes, fallback: str = "image/jpeg") -> str:
    if image_bytes.startswith(b"\x89PNG"):
        return "image/png"
    if image_bytes.startswith(b"RIFF") and b"WEBP" in image_bytes[:16]:
        return "image/webp"
    if image_bytes.startswith(b"\xff\xd8"):
        return "image/jpeg"
    return fallback


def _empty_unavailable_response(
    model_name: str,
    has_image: bool,
    language: str,
    attempts: int,
    error_message: str,
) -> dict[str, Any]:
    return {
        "available": False,
        "model": model_name,
        "used_image_vision": has_image,
        "language": language,
        "attempts": attempts,
        "is_suitable_leaf_image": None,
        "health_status": None,
        "damage_type": "inconclusive",
        "disease_or_issue": None,
        "possible_diagnosis": None,
        "severity": None,
        "confidence_level": "low",
        "uncertainty": "Independent AI visual assessment was unavailable for this request.",
        "visible_symptoms": [],
        "summary": None,
        "reasoning": None,
        "recommendations": [],
        "recommendations_source": "none",
        "when_to_consult_expert": None,
        "error": error_message,
    }


def generate_gemini_explanation(
    api_key: str,
    model_name: str,
    analysis_summary: dict[str, Any] | None = None,
    context: dict[str, Any] | None = None,
    language: str = "en",
    image_bytes: bytes | None = None,
    mime_type: str = "image/jpeg",
    max_retries: int = 2,
) -> dict[str, Any]:
    key = (api_key or "").strip()
    summary_in = analysis_summary or {}

    if not key:
        return _empty_unavailable_response(
            model_name=model_name,
            has_image=bool(image_bytes),
            language=language,
            attempts=0,
            error_message="AI vision assessment service is not configured.",
        )

    lang_label = LANGUAGE_NAMES.get(language, "English")
    safe_ctx = {
        k: v
        for k, v in (context or {}).items()
        if k != "crop_type" and v is not None and str(v).strip() != ""
    }
    has_image = bool(image_bytes)

    if has_image:
        meta_block = {
            k: summary_in[k]
            for k in ("image_dimensions", "orientation", "scene_type", "viewpoint_count", "temporal_comparison")
            if k in summary_in and summary_in[k] is not None
        }
        evidence_section = (
            f"Inspect the attached image directly and independently.\n"
            f"Neutral image metadata (JSON):\n{json.dumps(meta_block, default=str)[:600]}\n\n"
            f"Optional field note (JSON):\n{json.dumps(safe_ctx, default=str)[:600]}\n\n"
        )
    else:
        evidence_section = (
            f"Use only the structured findings below (no raw image attached):\n"
            f"{json.dumps(summary_in, default=str)[:2000]}\n\n"
            f"Optional field note (JSON):\n{json.dumps(safe_ctx, default=str)[:600]}\n\n"
        )

    prompt = (
        f"You are AgriVision AI, a conservative, evidence-based crop health specialist. "
        f"Respond strictly in {lang_label}.\n"
        f"{evidence_section}"
        f"STRICT ACCURACY RULES:\n"
        f"1. NO CROP OR PLANT NAMING: Do NOT identify, guess, or mention any crop or plant species name anywhere in your response "
        f"(never write Tomato, Potato, Corn, Wheat, Apple, Peach, Grape, Banana, etc., and never write 'crop identification inconclusive' or 'unknown crop'). "
        f"Use neutral terms such as 'the leaves', 'the foliage', or 'the plant' only.\n"
        f"2. SUITABILITY: If the image is a wide outdoor landscape, sky/horizon scene, or not a clear close-up/medium crop or leaf photo, set is_suitable_leaf_image=false and health_status='Inconclusive'.\n"
        f"3. HEALTHY VS DAMAGED: Water droplets, dew, glossy reflections, natural leaf veins, sunlight glare, shadows, dust, and white/dark collage borders are NOT damage or disease. "
        f"Healthy green wet leaves MUST be classified as health_status='Healthy', damage_type='none', severity='none'.\n"
        f"4. REAL DAMAGE: Distinguish physical insect chewing holes (perforations/shot-holes/skeletonized tissue) from fungal/bacterial disease lesions and from natural leaf features. "
        f"If there are numerous clearly visible insect-chewed holes across leaves, set health_status='Unhealthy', damage_type='insect_chewing_holes', and severity='moderate' or 'severe'.\n"
        f"5. NO FABRICATION: Never invent numeric percentages, pixel counts, bounding boxes, pesticide dosages, or internal model names. If visual evidence is unclear or lighting is too poor, return health_status='Inconclusive' and damage_type='inconclusive'.\n\n"
        f"Return ONE JSON object with EXACTLY these keys:\n"
        f'{{"is_suitable_leaf_image": true | false,'
        f' "health_status": "Healthy" | "Possible Stress" | "Possible Damage" | "Unhealthy" | "Inconclusive",'
        f' "damage_type": "none" | "insect_chewing_holes" | "disease_lesion" | "nutrient_or_water_stress" | "physical_tear" | "mixed" | "inconclusive",'
        f' "possible_diagnosis": "Concise issue name without species name, or null if healthy/inconclusive",'
        f' "severity": "none" | "mild" | "moderate" | "severe",'
        f' "confidence_level": "high" | "medium" | "low",'
        f' "uncertainty": "1 short honest sentence stating any ambiguity or visual limits (no crop name)",'
        f' "visible_symptoms": ["only genuinely visible symptoms (no crop name)"],'
        f' "summary": "2-3 clear, concise farmer-friendly sentences about leaf health only (no crop name)",'
        f' "reasoning": "1-2 short sentences citing only visible evidence (no crop name)",'
        f' "recommendations": ["2 to 4 practical, safe next steps (no crop name)"],'
        f' "when_to_consult_expert": "1 short sentence on when to contact a local agronomist"}}'
    )

    last_err_type = ""
    attempts = 0
    prepared_bytes: bytes | None = None
    prepared_mime = mime_type
    if has_image and image_bytes:
        prepared_bytes, prepared_mime = _prepare_gemini_image_bytes(image_bytes, mime_type=mime_type)

    for attempt in range(max_retries + 1):
        attempts = attempt + 1
        try:
            from google.genai import types

            client = _get_genai_client(key)
            if has_image and prepared_bytes:
                contents: Any = [
                    types.Part.from_bytes(data=prepared_bytes, mime_type=prepared_mime),
                    prompt,
                ]
            else:
                contents = prompt

            response = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=types.GenerateContentConfig(
                    temperature=0.0,
                    response_mime_type="application/json",
                ),
            )
            raw_text = (response.text or "").strip()
            if not raw_text:
                raise ValueError("Empty response from vision service.")

            parsed = _safe_parse_json_object(raw_text)
            if not isinstance(parsed, dict) or not parsed:
                raise ValueError("Invalid JSON object from vision service.")

            raw_suitable = parsed.get("is_suitable_leaf_image")
            is_suitable = bool(raw_suitable) if isinstance(raw_suitable, bool) else True

            h_status = str(parsed.get("health_status", "")).strip()
            if h_status not in VALID_HEALTH_STATUSES:
                h_status = "Inconclusive"
            if not is_suitable:
                h_status = "Inconclusive"

            damage_type = str(parsed.get("damage_type", "inconclusive")).strip().lower()
            if damage_type not in VALID_DAMAGE_TYPES:
                damage_type = "inconclusive"
            if h_status == "Healthy":
                damage_type = "none"

            severity = str(parsed.get("severity", "none")).strip().lower()
            if severity not in VALID_SEVERITIES:
                severity = "none" if h_status == "Healthy" else "mild"
            if h_status == "Healthy":
                severity = "none"

            conf_level = str(parsed.get("confidence_level", "low")).strip().lower()
            if conf_level not in VALID_CONF_LEVELS:
                conf_level = "low"

            raw_diag = parsed.get("possible_diagnosis")
            diag_str = str(raw_diag).strip() if raw_diag is not None else ""
            if diag_str.lower() in ("", "none", "null", "n/a", "no disease signs visible") or h_status == "Healthy":
                possible_diag = None
            else:
                possible_diag = diag_str

            syms = parsed.get("visible_symptoms")
            clean_syms = [str(s).strip() for s in syms if str(s).strip()][:8] if isinstance(syms, list) else []

            recs = parsed.get("recommendations")
            clean_recs = [str(r).strip() for r in recs if str(r).strip()][:5] if isinstance(recs, list) else []

            uncertainty_text = str(parsed.get("uncertainty", "")).strip() or (
                "Visual assessment is based only on the submitted image."
            )

            return {
                "available": True,
                "model": model_name,
                "used_image_vision": has_image,
                "language": language,
                "attempts": attempts,
                "is_suitable_leaf_image": is_suitable,
                "health_status": h_status,
                "damage_type": damage_type,
                "disease_or_issue": possible_diag or ("No Disease Signs Visible" if h_status == "Healthy" else None),
                "possible_diagnosis": possible_diag,
                "severity": severity,
                "confidence_level": conf_level,
                "uncertainty": uncertainty_text,
                "visible_symptoms": clean_syms,
                "summary": str(parsed.get("summary", "")).strip(),
                "reasoning": str(parsed.get("reasoning", "")).strip(),
                "recommendations": clean_recs,
                "recommendations_source": "vision_assessment" if clean_recs else "none",
                "when_to_consult_expert": str(parsed.get("when_to_consult_expert", "")).strip(),
                "error": None,
            }
        except Exception as exc:
            last_err_type = type(exc).__name__
            err_msg = str(exc)
            is_transient = any(
                tok in last_err_type or tok in err_msg
                for tok in ("ServerError", "503", "500", "502", "504", "429", "UNAVAILABLE", "DEADLINE", "Timeout")
            )
            if is_transient and attempt < max_retries:
                backoff = 0.4 * (2 ** attempt)
                logger.warning("Transient vision error (%s) on attempt %d — retrying in %.1fs", last_err_type, attempts, backoff)
                time.sleep(backoff)
                continue
            break

    logger.warning("Vision assessment failed after %d attempt(s): %s", attempts, last_err_type)
    return _empty_unavailable_response(
        model_name=model_name,
        has_image=has_image,
        language=language,
        attempts=attempts,
        error_message="Detailed AI assessment is temporarily unavailable. Please try again shortly.",
    )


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


def ground_damage_boxes(
    api_key: str,
    model_name: str,
    image_bytes: bytes,
    mime_type: str = "image/jpeg",
    *,
    retry_on_empty: bool = True,
) -> list[dict[str, Any]]:
    """
    Stage 2 spatial grounding: returns validated normalized [ymin, xmin, ymax, xmax]
    damage boxes on 0..1000 scale. Retries once on empty result when Stage 1 already
    confirmed Unhealthy damage.
    """
    key = (api_key or "").strip()
    if not key or not image_bytes:
        return []

    from google.genai import types

    prepared_bytes, actual_mime = _prepare_gemini_image_bytes(image_bytes, mime_type=mime_type)
    client = _get_genai_client(key)
    max_attempts = 2 if retry_on_empty else 1

    for attempt in range(max_attempts):
        try:
            resp = client.models.generate_content(
                model=model_name,
                contents=[
                    types.Part.from_bytes(data=prepared_bytes, mime_type=actual_mime),
                    GROUNDING_PROMPT,
                ],
                config=types.GenerateContentConfig(
                    temperature=0.0,
                    response_mime_type="application/json",
                ),
            )
            parsed = json.loads((resp.text or "[]").strip())
            if not isinstance(parsed, list):
                parsed = []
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
            if clean:
                return clean
            if attempt + 1 < max_attempts:
                logger.info("Stage 2 returned 0 boxes for Unhealthy image — retrying once.")
                time.sleep(0.3)
        except Exception as exc:
            logger.warning("Stage 2 grounding attempt %d failed: %s", attempt + 1, type(exc).__name__)
            if attempt + 1 < max_attempts:
                time.sleep(0.4)
    return []
