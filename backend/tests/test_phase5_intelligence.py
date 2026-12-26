import asyncio

from ai_ml.engines.multimodal_engine import build_multimodal_context
from ai_ml.engines.weather_engine import fetch_weather
from app.pdf_generator import generate_crop_health_pdf


def test_weather_handles_missing_location_honestly():
    res = asyncio.run(fetch_weather(location=None))
    assert res["available"] is False
    assert res["current"] is None
    assert "location" in (res["error"] or "").lower()


def test_weather_live_open_meteo_fetch():
    res = asyncio.run(fetch_weather(location="Pune"))
    assert res["available"] is True
    assert res["current"]["temperature_c"] is not None
    assert len(res["forecast"]) == 5


def test_multimodal_context_correlation_and_missing_data():
    empty_ctx = build_multimodal_context()
    assert "live_weather" in empty_ctx["missing_sources"]
    assert "soil_data" in empty_ctx["missing_sources"]

    ctx = build_multimodal_context(
        weather={"available": True, "current": {"temperature_c": 24, "humidity_percent": 86, "rainfall_mm": 6}},
        soil={"source_type": "lab_report", "ph": 5.1, "moisture_percent": 18},
        cv_summary={"is_healthy": False},
    )
    assert ctx["risk_indicators"]["fungal_humidity_risk"]["level"] == "elevated"
    assert ctx["risk_indicators"]["soil_ph_balance"]["level"] == "attention"
    assert ctx["risk_indicators"]["heat_moisture_stress"]["level"] == "elevated"
    assert any("not proof of causation" in s.lower() for s in ctx["contextual_insights"])


def test_server_side_pdf_generation():
    pdf = generate_crop_health_pdf(
        report={
            "id": "report_test_123",
            "status": "completed",
            "summary": "Tomato crop shows healthy foliage with no visible stress.",
            "confidence": 0.96,
            "recommendations": ["Continue routine monitoring."],
            "assessment": {
                "crop_identification": "Tomato",
                "condition": "Healthy",
                "health_score": 96.0,
                "stress_assessment": {"stress_ratio_percent": 0.0},
                "quality": {"quality_score": 100},
            },
        },
        scan={"method": "single", "crop_type": "Tomato"},
        farm_name="Test Farm",
        field_name="Field A",
        weather={"available": True, "source": "Open-Meteo", "location": "Pune", "current": {"temperature_c": 27, "humidity_percent": 55, "rainfall_mm": 0, "wind_speed_kmh": 10, "condition": "Clear sky"}},
        soil={"source_type": "farmer_entered", "soil_type": "Loamy", "ph": 6.8, "moisture_percent": 42},
    )
    assert pdf.startswith(b"%PDF-")
    assert len(pdf) > 2000
