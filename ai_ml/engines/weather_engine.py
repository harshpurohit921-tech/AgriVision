"""
Weather Intelligence Engine — Live Open-Meteo integration (no API key required).
Uses a farm's saved location name (geocoded via Open-Meteo Geocoding API) or
explicit latitude/longitude coordinates. Never fabricates weather readings when
location is missing or the external API is unreachable.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import httpx

WMO_CODES: dict[int, str] = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Depositing rime fog",
    51: "Light drizzle",
    53: "Moderate drizzle",
    55: "Dense drizzle",
    61: "Slight rain",
    63: "Moderate rain",
    65: "Heavy rain",
    71: "Slight snow",
    80: "Rain showers",
    81: "Moderate rain showers",
    82: "Heavy rain showers",
    95: "Thunderstorm",
}


async def geocode_location(location_name: str) -> dict[str, Any] | None:
    query = (location_name or "").strip()
    if not query:
        return None
    # Try progressively simpler parts if farm location has "Village, District"
    candidates = [query]
    if "," in query:
        candidates.extend([p.strip() for p in query.split(",") if p.strip()])

    async with httpx.AsyncClient(timeout=8.0) as client:
        for candidate in candidates:
            try:
                resp = await client.get(
                    "https://geocoding-api.open-meteo.com/v1/search",
                    params={"name": candidate, "count": 1, "format": "json"},
                )
                if resp.status_code != 200:
                    continue
                results = resp.json().get("results") or []
                if results:
                    top = results[0]
                    return {
                        "name": top.get("name"),
                        "admin1": top.get("admin1"),
                        "country": top.get("country"),
                        "latitude": float(top["latitude"]),
                        "longitude": float(top["longitude"]),
                    }
            except httpx.RequestError:
                return None
    return None


async def fetch_weather(
    location: str | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
) -> dict[str, Any]:
    """
    Fetches genuine current weather and 5-day forecast from Open-Meteo.
    Returns `available: False` with an honest message on missing location or error.
    """
    resolved_label = (location or "").strip() or None
    lat = latitude
    lon = longitude

    if lat is None or lon is None:
        if not resolved_label:
            return {
                "available": False,
                "source": "Open-Meteo",
                "location": None,
                "last_updated": None,
                "error": "Add a location to your farm in My Farm (or supply coordinates) to fetch live weather.",
                "current": None,
                "forecast": [],
            }
        # Support direct GPS coordinate strings like "19.9975, 73.7898"
        import re as _re
        coord_match = _re.match(r"^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$", resolved_label)
        if coord_match:
            lat_c, lon_c = float(coord_match.group(1)), float(coord_match.group(2))
            if -90.0 <= lat_c <= 90.0 and -180.0 <= lon_c <= 180.0:
                lat, lon = lat_c, lon_c
                resolved_label = f"{lat:.4f}, {lon:.4f}"
        if lat is None or lon is None:
            geo = await geocode_location(resolved_label)
            if not geo:
                return {
                    "available": False,
                    "source": "Open-Meteo",
                    "location": resolved_label,
                    "last_updated": None,
                    "error": f"Could not resolve coordinates for '{resolved_label}'. Try a nearby city or district name.",
                    "current": None,
                    "forecast": [],
                }
            lat = geo["latitude"]
            lon = geo["longitude"]
            parts = [p for p in (geo.get("name"), geo.get("admin1"), geo.get("country")) if p]
            resolved_label = ", ".join(parts)

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                "https://api.open-meteo.com/v1/forecast",
                params={
                    "latitude": lat,
                    "longitude": lon,
                    "current": "temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m",
                    "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max",
                    "forecast_days": 5,
                    "timezone": "auto",
                },
            )
        if resp.status_code != 200:
            return {
                "available": False,
                "source": "Open-Meteo",
                "location": resolved_label,
                "last_updated": None,
                "error": f"Weather provider returned HTTP {resp.status_code}.",
                "current": None,
                "forecast": [],
            }
        data = resp.json()
    except httpx.RequestError as exc:
        return {
            "available": False,
            "source": "Open-Meteo",
            "location": resolved_label,
            "last_updated": None,
            "error": f"Unable to reach weather provider ({type(exc).__name__}).",
            "current": None,
            "forecast": [],
        }

    cur = data.get("current") or {}
    daily = data.get("daily") or {}
    dates = daily.get("time") or []
    t_max = daily.get("temperature_2m_max") or []
    t_min = daily.get("temperature_2m_min") or []
    precip = daily.get("precipitation_sum") or []
    precip_prob = daily.get("precipitation_probability_max") or []
    d_codes = daily.get("weather_code") or []

    forecast: list[dict[str, Any]] = []
    for i in range(len(dates)):
        code = int(d_codes[i]) if i < len(d_codes) and d_codes[i] is not None else 0
        forecast.append(
            {
                "date": dates[i],
                "condition": WMO_CODES.get(code, "Variable"),
                "temp_max_c": t_max[i] if i < len(t_max) else None,
                "temp_min_c": t_min[i] if i < len(t_min) else None,
                "rainfall_mm": precip[i] if i < len(precip) else None,
                "rain_probability_percent": precip_prob[i] if i < len(precip_prob) else None,
            }
        )

    cur_code = int(cur.get("weather_code") or 0)
    return {
        "available": True,
        "source": "Open-Meteo Weather API",
        "location": resolved_label or f"{lat:.3f}, {lon:.3f}",
        "coordinates": {"latitude": round(lat, 4), "longitude": round(lon, 4)},
        "last_updated": datetime.now(timezone.utc).isoformat(),
        "error": None,
        "current": {
            "temperature_c": cur.get("temperature_2m"),
            "humidity_percent": cur.get("relative_humidity_2m"),
            "rainfall_mm": cur.get("rain") if cur.get("rain") is not None else cur.get("precipitation"),
            "wind_speed_kmh": cur.get("wind_speed_10m"),
            "condition": WMO_CODES.get(cur_code, "Variable"),
            "weather_code": cur_code,
        },
        "forecast": forecast,
    }
