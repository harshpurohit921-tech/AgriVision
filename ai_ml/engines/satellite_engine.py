"""
Real Satellite & NDVI Intelligence Engine for AgriVision.

Provider: Sentinel-2 Level-2A Surface Reflectance via Element 84 Earth Search STAC API
          (https://earth-search.aws.element84.com/v1/search)
- Public, verified Copernicus Sentinel-2 L2A Cloud-Optimized GeoTIFFs (COGs).
- Red band:  B04 (665 nm, 10m resolution)
- NIR band:  B08 (842 nm, 10m resolution)
- Formula:   NDVI = (NIR - Red) / (NIR + Red)
- Never uses sample imagery, mock rasters, or invented NDVI values.
"""

from __future__ import annotations

import base64
import io
import math
import re
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import numpy as np
from PIL import Image

STAC_SEARCH_URL = "https://earth-search.aws.element84.com/v1/search"
SOURCE_NAME = "Sentinel-2 L2A (Copernicus / Element 84 Earth Search)"
RESOLUTION_LABEL = "10 m / pixel"

# Agronomic NDVI legend stops (hex colors + plain labels)
NDVI_LEGEND = [
    {"label": "Bare Soil / Water", "range": "< 0.20", "color": "#8B5A2B"},
    {"label": "Sparse / Stressed", "range": "0.20 – 0.40", "color": "#EAB308"},
    {"label": "Moderate Vegetation", "range": "0.40 – 0.60", "color": "#84CC16"},
    {"label": "Healthy / Dense", "range": "> 0.60", "color": "#15803D"},
]

_COORD_RE = re.compile(r"^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$")


def parse_lat_lon(location: str | None) -> tuple[float, float] | None:
    if not location:
        return None
    m = _COORD_RE.match(location)
    if not m:
        return None
    lat, lon = float(m.group(1)), float(m.group(2))
    if -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0:
        return lat, lon
    return None


def _extract_polygon_geometry(boundary_geojson: dict[str, Any] | None) -> dict[str, Any] | None:
    """Normalizes a GeoJSON Feature, FeatureCollection, Polygon, or MultiPolygon into a Geometry dict."""
    if not isinstance(boundary_geojson, dict):
        return None
    gtype = boundary_geojson.get("type")
    if gtype in ("Polygon", "MultiPolygon") and boundary_geojson.get("coordinates"):
        return boundary_geojson
    if gtype == "Feature" and isinstance(boundary_geojson.get("geometry"), dict):
        return _extract_polygon_geometry(boundary_geojson["geometry"])
    if gtype == "FeatureCollection":
        features = boundary_geojson.get("features") or []
        for feat in features:
            geom = _extract_polygon_geometry(feat)
            if geom is not None:
                return geom
    return None


def _point_buffer_polygon(lat: float, lon: float, half_size_m: float = 200.0) -> dict[str, Any]:
    """Creates a small square GeoJSON Polygon centered at (lat, lon) for farm-level context."""
    dlat = half_size_m / 111_320.0
    cos_lat = max(0.1, math.cos(math.radians(lat)))
    dlon = half_size_m / (111_320.0 * cos_lat)
    ring = [
        [lon - dlon, lat - dlat],
        [lon + dlon, lat - dlat],
        [lon + dlon, lat + dlat],
        [lon - dlon, lat + dlat],
        [lon - dlon, lat - dlat],
    ]
    return {"type": "Polygon", "coordinates": [ring]}


def _polygon_bounds_wgs84(geom: dict[str, Any]) -> tuple[float, float, float, float]:
    """Returns (west, south, east, north) in EPSG:4326."""
    coords: list[list[float]] = []

    def _collect(obj: Any) -> None:
        if isinstance(obj, (list, tuple)):
            if len(obj) >= 2 and isinstance(obj[0], (int, float)) and isinstance(obj[1], (int, float)):
                coords.append([float(obj[0]), float(obj[1])])
            else:
                for item in obj:
                    _collect(item)

    _collect(geom.get("coordinates", []))
    lons = [c[0] for c in coords]
    lats = [c[1] for c in coords]
    return min(lons), min(lats), max(lons), max(lats)


def _ndvi_to_rgba(ndvi: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    """Maps NDVI [-1, 1] onto a crisp agronomic RGBA colormap; transparent outside valid_mask."""
    h, w = ndvi.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)

    # Color stops: (ndvi_value, R, G, B)
    stops = np.array([
        [-0.2, 59, 130, 246],   # Water / negative -> Blue
        [0.05, 139, 90, 43],    # Bare soil -> Brown
        [0.20, 217, 119, 6],    # Low / stressed -> Amber-orange
        [0.35, 234, 179, 8],    # Sparse -> Yellow
        [0.50, 132, 204, 22],   # Moderate -> Lime
        [0.70, 22, 163, 74],    # Healthy -> Green
        [0.90, 20, 83, 45],     # Very dense -> Deep green
    ], dtype=np.float32)

    clipped = np.clip(ndvi, stops[0, 0], stops[-1, 0])
    r = np.interp(clipped, stops[:, 0], stops[:, 1]).astype(np.uint8)
    g = np.interp(clipped, stops[:, 0], stops[:, 2]).astype(np.uint8)
    b = np.interp(clipped, stops[:, 0], stops[:, 3]).astype(np.uint8)

    rgba[..., 0] = r
    rgba[..., 1] = g
    rgba[..., 2] = b
    rgba[..., 3] = np.where(valid_mask, 225, 0).astype(np.uint8)
    return rgba


def _png_data_url(img: Image.Image) -> str:
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


async def search_sentinel_scenes(
    geometry: dict[str, Any],
    max_cloud_cover: float = 40.0,
    lookback_days: int = 90,
    limit: int = 8,
) -> list[dict[str, Any]]:
    """Queries Element 84 Earth Search STAC API for Sentinel-2 L2A scenes intersecting geometry."""
    now = datetime.now(timezone.utc)
    start = now - timedelta(days=lookback_days)
    datetime_range = f"{start.strftime('%Y-%m-%dT%H:%M:%SZ')}/{now.strftime('%Y-%m-%dT%H:%M:%SZ')}"

    payload = {
        "collections": ["sentinel-2-l2a"],
        "intersects": geometry,
        "datetime": datetime_range,
        "query": {
            "eo:cloud_cover": {"lte": max_cloud_cover},
        },
        "limit": limit,
        "sortby": [{"field": "properties.datetime", "direction": "desc"}],
    }

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(STAC_SEARCH_URL, json=payload)
        resp.raise_for_status()
        data = resp.json()

    return data.get("features") or []


def _compute_ndvi_from_cogs(
    red_href: str,
    nir_href: str,
    visual_href: str | None,
    geometry_wgs84: dict[str, Any],
) -> dict[str, Any]:
    """Reads exact windowed B04 (Red) and B08 (NIR) COG pixels and clips to geometry_wgs84."""
    import rasterio
    from pyproj import Transformer
    from rasterio.features import geometry_mask
    from rasterio.windows import from_bounds
    from shapely.geometry import shape as _unused_check  # noqa: F401 - guarded below

    env_opts = {
        "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
        "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif,.tiff",
        "AWS_NO_SIGN_REQUEST": "YES",
        "GDAL_HTTP_TIMEOUT": "18",
        "GDAL_HTTP_MAX_RETRY": "2",
    }

    west, south, east, north = _polygon_bounds_wgs84(geometry_wgs84)

    with rasterio.Env(**env_opts):
        with rasterio.open(red_href) as red_ds:
            to_src = Transformer.from_crs("EPSG:4326", red_ds.crs, always_xy=True)
            x1, y1 = to_src.transform(west, south)
            x2, y2 = to_src.transform(east, north)
            minx, maxx = min(x1, x2), max(x1, x2)
            miny, maxy = min(y1, y2), max(y1, y2)

            win = from_bounds(minx, miny, maxx, maxy, transform=red_ds.transform)
            win = win.round_offsets().round_lengths()
            # Ensure at least 1x1 pixel window inside dataset bounds
            win = win.intersection(rasterio.windows.Window(0, 0, red_ds.width, red_ds.height))
            if win.width < 1 or win.height < 1:
                raise ValueError("Field boundary lies outside the satellite scene extent.")

            # Cap extreme bounding boxes to 512x512 by resampling cleanly
            out_h = min(512, max(16, int(win.height)))
            out_w = min(512, max(16, int(win.width)))
            red_arr = red_ds.read(1, window=win, out_shape=(out_h, out_w)).astype(np.float32)
            win_transform = red_ds.window_transform(win)
            if out_h != int(win.height) or out_w != int(win.width):
                scale_x = float(win.width) / float(out_w)
                scale_y = float(win.height) / float(out_h)
                win_transform = win_transform * rasterio.Affine.scale(scale_x, scale_y)

            # Transform polygon coordinates into scene CRS for accurate masking
            def _transform_coords(obj: Any) -> Any:
                if isinstance(obj, (list, tuple)):
                    if len(obj) >= 2 and isinstance(obj[0], (int, float)) and isinstance(obj[1], (int, float)):
                        tx, ty = to_src.transform(float(obj[0]), float(obj[1]))
                        return [tx, ty]
                    return [_transform_coords(x) for x in obj]
                return obj

            geom_proj = {
                "type": geometry_wgs84["type"],
                "coordinates": _transform_coords(geometry_wgs84["coordinates"]),
            }

            # geometry_mask returns True for pixels OUTSIDE the geometry
            outside_mask = geometry_mask(
                [geom_proj],
                out_shape=(out_h, out_w),
                transform=win_transform,
                invert=False,
                all_touched=True,
            )
            inside_mask = ~outside_mask

        with rasterio.open(nir_href) as nir_ds:
            nir_arr = nir_ds.read(1, window=win, out_shape=(out_h, out_w)).astype(np.float32)

        # Sentinel-2 L2A COGs store surface reflectance scaled by 10000; 0 is nodata
        valid_pixels = inside_mask & (red_arr > 0) & (nir_arr > 0)
        valid_count = int(valid_pixels.sum())
        if valid_count == 0:
            raise ValueError("No valid Red/NIR reflectance pixels were found inside the selected boundary.")

        # Compute exact NDVI = (NIR - Red) / (NIR + Red)
        denom = nir_arr + red_arr
        safe_denom = np.where(denom > 0, denom, 1.0)
        ndvi = np.where(valid_pixels & (denom > 0), (nir_arr - red_arr) / safe_denom, np.nan)
        vals = ndvi[np.isfinite(ndvi)]
        if vals.size == 0:
            raise ValueError("NDVI calculation produced no finite pixel values.")

        # Re-render NDVI overlay to a clean display size while preserving aspect ratio
        rgba = _ndvi_to_rgba(np.nan_to_num(ndvi, nan=0.0), np.isfinite(ndvi))
        ndvi_img = Image.fromarray(rgba, mode="RGBA")
        # Nearest-neighbor upscale so real 10m Sentinel-2 pixels remain honest & crisp
        max_disp = 320
        scale = min(max_disp / max(1, out_w), max_disp / max(1, out_h))
        if scale > 1.0:
            ndvi_img = ndvi_img.resize(
                (max(1, int(round(out_w * scale))), max(1, int(round(out_h * scale)))),
                Image.Resampling.NEAREST,
            )
        ndvi_png = _png_data_url(ndvi_img)

        # Optional real True-Color RGB preview from TCI.tif
        true_color_png: str | None = None
        if visual_href:
            try:
                with rasterio.open(visual_href) as vis_ds:
                    rgb = vis_ds.read([1, 2, 3], window=win, out_shape=(out_h, out_w))
                    rgb_img = Image.fromarray(np.transpose(rgb, (1, 2, 0)).astype(np.uint8), mode="RGB")
                    if scale > 1.0:
                        rgb_img = rgb_img.resize(ndvi_img.size, Image.Resampling.NEAREST)
                    true_color_png = _png_data_url(rgb_img)
            except Exception:
                true_color_png = None

    total = float(vals.size)
    dist = {
        "bare_or_water_pct": round(float((vals < 0.20).sum()) / total * 100.0, 1),
        "sparse_pct": round(float(((vals >= 0.20) & (vals < 0.40)).sum()) / total * 100.0, 1),
        "moderate_pct": round(float(((vals >= 0.40) & (vals < 0.60)).sum()) / total * 100.0, 1),
        "healthy_pct": round(float((vals >= 0.60).sum()) / total * 100.0, 1),
    }

    mean_ndvi = float(np.mean(vals))
    if mean_ndvi >= 0.60:
        health_label = "Healthy / Dense"
    elif mean_ndvi >= 0.40:
        health_label = "Moderate Vegetation"
    elif mean_ndvi >= 0.20:
        health_label = "Sparse / Stressed"
    else:
        health_label = "Bare Soil / Very Low"

    return {
        "mean_ndvi": round(mean_ndvi, 3),
        "min_ndvi": round(float(np.min(vals)), 3),
        "max_ndvi": round(float(np.max(vals)), 3),
        "std_ndvi": round(float(np.std(vals)), 3),
        "valid_pixel_count": int(vals.size),
        "health_label": health_label,
        "distribution": dist,
        "ndvi_overlay_png": ndvi_png,
        "true_color_png": true_color_png,
        "bounds": [[south, west], [north, east]],
        "pixel_grid": [out_h, out_w],
    }


def _compute_ndvi_from_cogs_no_shapely(
    red_href: str,
    nir_href: str,
    visual_href: str | None,
    geometry_wgs84: dict[str, Any],
) -> dict[str, Any]:
    """Same exact COG NDVI calculation without requiring shapely."""
    import rasterio
    from pyproj import Transformer
    from rasterio.features import geometry_mask
    from rasterio.windows import from_bounds

    env_opts = {
        "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
        "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif,.tiff",
        "AWS_NO_SIGN_REQUEST": "YES",
        "GDAL_HTTP_TIMEOUT": "18",
        "GDAL_HTTP_MAX_RETRY": "2",
    }

    west, south, east, north = _polygon_bounds_wgs84(geometry_wgs84)

    with rasterio.Env(**env_opts):
        with rasterio.open(red_href) as red_ds:
            to_src = Transformer.from_crs("EPSG:4326", red_ds.crs, always_xy=True)
            x1, y1 = to_src.transform(west, south)
            x2, y2 = to_src.transform(east, north)
            minx, maxx = min(x1, x2), max(x1, x2)
            miny, maxy = min(y1, y2), max(y1, y2)

            win = from_bounds(minx, miny, maxx, maxy, transform=red_ds.transform)
            win = win.round_offsets().round_lengths()
            win = win.intersection(rasterio.windows.Window(0, 0, red_ds.width, red_ds.height))
            if win.width < 1 or win.height < 1:
                raise ValueError("Field boundary lies outside the satellite scene extent.")

            out_h = min(512, max(16, int(win.height)))
            out_w = min(512, max(16, int(win.width)))
            red_arr = red_ds.read(1, window=win, out_shape=(out_h, out_w)).astype(np.float32)
            win_transform = red_ds.window_transform(win)
            if out_h != int(win.height) or out_w != int(win.width):
                scale_x = float(win.width) / float(out_w)
                scale_y = float(win.height) / float(out_h)
                win_transform = win_transform * rasterio.Affine.scale(scale_x, scale_y)

            def _transform_coords(obj: Any) -> Any:
                if isinstance(obj, (list, tuple)):
                    if len(obj) >= 2 and isinstance(obj[0], (int, float)) and isinstance(obj[1], (int, float)):
                        tx, ty = to_src.transform(float(obj[0]), float(obj[1]))
                        return [tx, ty]
                    return [_transform_coords(x) for x in obj]
                return obj

            geom_proj = {
                "type": geometry_wgs84["type"],
                "coordinates": _transform_coords(geometry_wgs84["coordinates"]),
            }

            outside_mask = geometry_mask(
                [geom_proj],
                out_shape=(out_h, out_w),
                transform=win_transform,
                invert=False,
                all_touched=True,
            )
            inside_mask = ~outside_mask

        with rasterio.open(nir_href) as nir_ds:
            nir_arr = nir_ds.read(1, window=win, out_shape=(out_h, out_w)).astype(np.float32)

        valid_pixels = inside_mask & (red_arr > 0) & (nir_arr > 0)
        if int(valid_pixels.sum()) == 0:
            raise ValueError("No valid Red/NIR reflectance pixels were found inside the selected boundary.")

        denom = nir_arr + red_arr
        safe_denom = np.where(denom > 0, denom, 1.0)
        ndvi = np.where(valid_pixels & (denom > 0), (nir_arr - red_arr) / safe_denom, np.nan)
        vals = ndvi[np.isfinite(ndvi)]
        if vals.size == 0:
            raise ValueError("NDVI calculation produced no finite pixel values.")

        rgba = _ndvi_to_rgba(np.nan_to_num(ndvi, nan=0.0), np.isfinite(ndvi))
        ndvi_img = Image.fromarray(rgba, mode="RGBA")
        max_disp = 320
        scale = min(max_disp / max(1, out_w), max_disp / max(1, out_h))
        if scale > 1.0:
            ndvi_img = ndvi_img.resize(
                (max(1, int(round(out_w * scale))), max(1, int(round(out_h * scale)))),
                Image.Resampling.NEAREST,
            )
        ndvi_png = _png_data_url(ndvi_img)

        true_color_png: str | None = None
        if visual_href:
            try:
                with rasterio.open(visual_href) as vis_ds:
                    rgb = vis_ds.read([1, 2, 3], window=win, out_shape=(out_h, out_w))
                    rgb_img = Image.fromarray(np.transpose(rgb, (1, 2, 0)).astype(np.uint8), mode="RGB")
                    if scale > 1.0:
                        rgb_img = rgb_img.resize(ndvi_img.size, Image.Resampling.NEAREST)
                    true_color_png = _png_data_url(rgb_img)
            except Exception:
                true_color_png = None

    total = float(vals.size)
    dist = {
        "bare_or_water_pct": round(float((vals < 0.20).sum()) / total * 100.0, 1),
        "sparse_pct": round(float(((vals >= 0.20) & (vals < 0.40)).sum()) / total * 100.0, 1),
        "moderate_pct": round(float(((vals >= 0.40) & (vals < 0.60)).sum()) / total * 100.0, 1),
        "healthy_pct": round(float((vals >= 0.60).sum()) / total * 100.0, 1),
    }

    mean_ndvi = float(np.mean(vals))
    if mean_ndvi >= 0.60:
        health_label = "Healthy / Dense"
    elif mean_ndvi >= 0.40:
        health_label = "Moderate Vegetation"
    elif mean_ndvi >= 0.20:
        health_label = "Sparse / Stressed"
    else:
        health_label = "Bare Soil / Very Low"

    return {
        "mean_ndvi": round(mean_ndvi, 3),
        "min_ndvi": round(float(np.min(vals)), 3),
        "max_ndvi": round(float(np.max(vals)), 3),
        "std_ndvi": round(float(np.std(vals)), 3),
        "valid_pixel_count": int(vals.size),
        "health_label": health_label,
        "distribution": dist,
        "ndvi_overlay_png": ndvi_png,
        "true_color_png": true_color_png,
        "bounds": [[south, west], [north, east]],
        "pixel_grid": [out_h, out_w],
    }


async def fetch_satellite_ndvi(
    *,
    boundary_geojson: dict[str, Any] | None = None,
    location: str | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    scene_id: str | None = None,
    max_cloud_cover: float = 40.0,
    lookback_days: int = 90,
) -> dict[str, Any]:
    """
    Fetches real Sentinel-2 L2A satellite imagery & calculates exact NDVI
    from verified Red (B04) and NIR (B08) bands.
    """
    geom = _extract_polygon_geometry(boundary_geojson)
    geometry_source = "field_boundary_geojson"

    if geom is None:
        lat_lon = None
        if latitude is not None and longitude is not None:
            lat_lon = (float(latitude), float(longitude))
        else:
            lat_lon = parse_lat_lon(location)

        if lat_lon is None:
            return {
                "available": False,
                "reason": "no_location",
                "source": SOURCE_NAME,
                "resolution": RESOLUTION_LABEL,
                "message": "Add a GPS location to your farm or draw a field boundary polygon in My Farm to load real Sentinel-2 NDVI imagery.",
                "scenes": [],
                "legend": NDVI_LEGEND,
            }
        geom = _point_buffer_polygon(lat_lon[0], lat_lon[1], half_size_m=200.0)
        geometry_source = "farm_gps_point"

    try:
        features = await search_sentinel_scenes(
            geom, max_cloud_cover=max_cloud_cover, lookback_days=lookback_days, limit=8
        )
    except Exception as exc:
        return {
            "available": False,
            "reason": "provider_error",
            "source": SOURCE_NAME,
            "resolution": RESOLUTION_LABEL,
            "message": f"Could not reach the Sentinel-2 STAC imagery service: {exc}",
            "scenes": [],
            "legend": NDVI_LEGEND,
        }

    # Build clean historical scene list for comparison selector
    scenes: list[dict[str, Any]] = []
    for f in features:
        props = f.get("properties") or {}
        assets = f.get("assets") or {}
        has_bands = bool(assets.get("red", {}).get("href") and assets.get("nir", {}).get("href"))
        scenes.append({
            "id": f.get("id"),
            "datetime": props.get("datetime"),
            "cloud_cover": round(float(props.get("eo:cloud_cover", 0.0)), 1),
            "platform": props.get("platform") or "sentinel-2",
            "has_ndvi_bands": has_bands,
        })

    if not features:
        # Check if cloudy scenes exist so we report cloud cover honestly
        cloudy_note = ""
        try:
            any_features = await search_sentinel_scenes(
                geom, max_cloud_cover=100.0, lookback_days=lookback_days, limit=3
            )
            if any_features:
                cc_min = min(float((x.get("properties") or {}).get("eo:cloud_cover", 100.0)) for x in any_features)
                cloudy_note = f" Nearest available scenes had at least {cc_min:.0f}% cloud cover."
        except Exception:
            pass
        return {
            "available": False,
            "reason": "no_clear_imagery",
            "source": SOURCE_NAME,
            "resolution": RESOLUTION_LABEL,
            "geometry_source": geometry_source,
            "message": f"No Sentinel-2 scenes with ≤ {int(max_cloud_cover)}% cloud cover were found in the last {lookback_days} days.{cloudy_note}",
            "scenes": scenes,
            "legend": NDVI_LEGEND,
        }

    chosen = features[0]
    if scene_id:
        for f in features:
            if f.get("id") == scene_id:
                chosen = f
                break

    assets = chosen.get("assets") or {}
    props = chosen.get("properties") or {}
    red_href = (assets.get("red") or {}).get("href")
    nir_href = (assets.get("nir") or {}).get("href")
    visual_href = (assets.get("visual") or {}).get("href")

    if not red_href or not nir_href:
        return {
            "available": False,
            "reason": "missing_bands",
            "source": SOURCE_NAME,
            "resolution": RESOLUTION_LABEL,
            "geometry_source": geometry_source,
            "message": "Selected Sentinel-2 scene does not provide verified Red (B04) and NIR (B08) bands.",
            "scenes": scenes,
            "legend": NDVI_LEGEND,
        }

    import asyncio

    try:
        stats = await asyncio.to_thread(
            _compute_ndvi_from_cogs_no_shapely, red_href, nir_href, visual_href, geom
        )
    except ModuleNotFoundError as exc:
        return {
            "available": False,
            "reason": "missing_dependency",
            "source": SOURCE_NAME,
            "resolution": RESOLUTION_LABEL,
            "geometry_source": geometry_source,
            "message": f"Server geospatial library missing ({exc.name}). Install rasterio and pyproj in backend venv.",
            "scenes": scenes,
            "legend": NDVI_LEGEND,
        }
    except Exception as exc:
        return {
            "available": False,
            "reason": "raster_read_error",
            "source": SOURCE_NAME,
            "resolution": RESOLUTION_LABEL,
            "geometry_source": geometry_source,
            "scene_id": chosen.get("id"),
            "acquired_at": props.get("datetime"),
            "cloud_cover": round(float(props.get("eo:cloud_cover", 0.0)), 1),
            "message": f"Failed to read Sentinel-2 Red/NIR GeoTIFF bands: {exc}",
            "scenes": scenes,
            "legend": NDVI_LEGEND,
        }

    return {
        "available": True,
        "source": SOURCE_NAME,
        "resolution": RESOLUTION_LABEL,
        "geometry_source": geometry_source,
        "geometry_geojson": geom,
        "scene_id": chosen.get("id"),
        "acquired_at": props.get("datetime"),
        "cloud_cover": round(float(props.get("eo:cloud_cover", 0.0)), 1),
        "platform": props.get("platform") or "sentinel-2",
        "bands_used": {"red": "B04 (665 nm, 10 m)", "nir": "B08 (842 nm, 10 m)"},
        "scenes": scenes,
        "legend": NDVI_LEGEND,
        **stats,
    }
