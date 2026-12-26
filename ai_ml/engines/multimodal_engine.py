"""
Multimodal Context Engine
Combines genuine Weather, Soil, and Computer Vision data into cautious,
evidence-based environmental risk indicators and contextual insights.
Never fabricates readings or asserts unproven causal claims.
"""

from __future__ import annotations

from typing import Any


def build_multimodal_context(
    weather: dict[str, Any] | None = None,
    soil: dict[str, Any] | None = None,
    cv_summary: dict[str, Any] | None = None,
) -> dict[str, Any]:
    insights: list[str] = []
    missing_sources: list[str] = []
    risk_indicators: dict[str, dict[str, Any]] = {
        "fungal_humidity_risk": {"level": "unavailable", "basis": "Requires live weather humidity & temperature."},
        "heat_moisture_stress": {"level": "unavailable", "basis": "Requires weather and/or soil moisture data."},
        "soil_ph_balance": {"level": "unavailable", "basis": "Requires a recorded soil pH value."},
    }

    w_cur = (weather or {}).get("current") if (weather or {}).get("available") else None
    if not w_cur:
        missing_sources.append("live_weather")
    else:
        temp = w_cur.get("temperature_c")
        hum = w_cur.get("humidity_percent")
        rain = w_cur.get("rainfall_mm")

        if hum is not None and temp is not None:
            if hum >= 80 and 16 <= temp <= 30:
                risk_indicators["fungal_humidity_risk"] = {
                    "level": "elevated",
                    "basis": f"High relative humidity ({hum}%) with mild temperature ({temp}°C) is generally conducive to foliar fungal spread.",
                }
                insights.append(
                    f"Weather context notes elevated humidity ({hum}%) at {temp}°C — monitor foliage closely after dew or rainfall."
                )
            elif hum >= 65:
                risk_indicators["fungal_humidity_risk"] = {
                    "level": "moderate",
                    "basis": f"Moderate humidity ({hum}%) at {temp}°C.",
                }
            else:
                risk_indicators["fungal_humidity_risk"] = {
                    "level": "low",
                    "basis": f"Lower relative humidity ({hum}%) at {temp}°C.",
                }

        if temp is not None and temp >= 36:
            insights.append(f"Current temperature ({temp}°C) is warm; monitor leaf wilting during peak afternoon hours.")
        if rain is not None and rain >= 5:
            insights.append(f"Recent rainfall ({rain} mm) recorded; avoid overhead irrigation until foliage dries.")

    # Soil Intelligence
    if not soil:
        missing_sources.append("soil_data")
    else:
        src = soil.get("source_type", "farmer_entered")
        ph = soil.get("ph")
        moisture = soil.get("moisture_percent")
        if ph is not None:
            if ph < 5.5:
                risk_indicators["soil_ph_balance"] = {
                    "level": "attention",
                    "basis": f"Recorded pH ({ph}, {src}) is acidic; nutrient availability may be reduced for many crops.",
                }
                insights.append(f"Soil pH is acidic ({ph}, source: {src}). Confirm soil recommendations with a lab/agronomist.")
            elif ph > 8.0:
                risk_indicators["soil_ph_balance"] = {
                    "level": "attention",
                    "basis": f"Recorded pH ({ph}, {src}) is alkaline; micronutrient lockup can occur.",
                }
                insights.append(f"Soil pH is alkaline ({ph}, source: {src}). Confirm corrective steps with a lab/agronomist.")
            else:
                risk_indicators["soil_ph_balance"] = {
                    "level": "optimal",
                    "basis": f"Recorded pH ({ph}, {src}) is within a generally balanced range (5.5–8.0).",
                }

        if moisture is not None:
            if moisture < 20:
                risk_indicators["heat_moisture_stress"] = {
                    "level": "elevated",
                    "basis": f"Low recorded soil moisture ({moisture}%, {src}).",
                }
                insights.append(f"Low soil moisture ({moisture}%, source: {src}) may contribute to plant stress.")
            elif moisture > 80:
                risk_indicators["heat_moisture_stress"] = {
                    "level": "elevated",
                    "basis": f"Very high recorded soil moisture ({moisture}%, {src}) — check field drainage.",
                }
            else:
                risk_indicators["heat_moisture_stress"] = {
                    "level": "low",
                    "basis": f"Recorded soil moisture ({moisture}%, {src}) is within a moderate range.",
                }

    if cv_summary and not cv_summary.get("is_healthy", True):
        if risk_indicators["fungal_humidity_risk"]["level"] == "elevated":
            insights.append(
                "Visual scan findings coincide with elevated humidity conditions. This is a contextual correlation, not proof of causation."
            )

    if not insights:
        insights.append("Insufficient combined environmental data to generate additional contextual alerts.")

    return {
        "sources_available": {
            "weather": bool(w_cur),
            "soil": bool(soil),
            "cv": bool(cv_summary),
        },
        "missing_sources": missing_sources,
        "risk_indicators": risk_indicators,
        "contextual_insights": insights,
        "disclaimer": (
            "Environmental risk indicators highlight contextual correlations only — they do not establish causation "
            "or replace field scouting and certified soil lab analysis."
        ),
    }
