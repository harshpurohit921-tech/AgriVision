import sys
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field as PydanticField
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import AuthenticatedUser, get_current_user
from ..config import PROJECT_ROOT
from ..database import get_db
from ..models import Farm, Field, Observation, Report, Scan, SoilRecord
from ..schemas import APIResponse

if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from ai_ml.engines.multimodal_engine import build_multimodal_context  # noqa: E402
from ai_ml.engines.satellite_engine import fetch_satellite_ndvi  # noqa: E402
from ai_ml.engines.weather_engine import fetch_weather  # noqa: E402

router = APIRouter(prefix="/api/v1/intelligence", tags=["Environmental Intelligence"])

SoilSourceType = Literal["measured", "farmer_entered", "lab_report", "estimated"]


class SoilRecordCreate(BaseModel):
    farm_id: str
    field_id: str | None = None
    source_type: SoilSourceType = "farmer_entered"
    soil_type: str | None = PydanticField(default=None, max_length=100)
    moisture_percent: float | None = PydanticField(default=None, ge=0, le=100)
    ph: float | None = PydanticField(default=None, ge=0, le=14)
    nitrogen_kg_ha: float | None = PydanticField(default=None, ge=0)
    phosphorus_kg_ha: float | None = PydanticField(default=None, ge=0)
    potassium_kg_ha: float | None = PydanticField(default=None, ge=0)
    organic_matter_percent: float | None = PydanticField(default=None, ge=0, le=100)
    notes: str = PydanticField(default="", max_length=1000)
    sampled_at: date | None = None


class SoilRecordOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    farm_id: str
    field_id: str | None = None
    source_type: SoilSourceType
    soil_type: str | None = None
    moisture_percent: float | None = None
    ph: float | None = None
    nitrogen_kg_ha: float | None = None
    phosphorus_kg_ha: float | None = None
    potassium_kg_ha: float | None = None
    organic_matter_percent: float | None = None
    lab_report_file_name: str | None = None
    notes: str
    sampled_at: date | None = None


@router.get("/weather", response_model=APIResponse[dict])
async def get_weather(
    farm_id: str | None = Query(default=None),
    location: str | None = Query(default=None),
    latitude: float | None = Query(default=None, ge=-90, le=90),
    longitude: float | None = Query(default=None, ge=-180, le=180),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resolved_location = location
    if farm_id and not resolved_location and latitude is None:
        farm = db.scalar(select(Farm).where(Farm.id == farm_id, Farm.user_id == user.id))
        if farm is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm not found.")
        resolved_location = farm.location or None

    data = await fetch_weather(location=resolved_location, latitude=latitude, longitude=longitude)
    return APIResponse(data=data)


def _light_report_rows(db: Session, stmt):
    """Fetches report rows WITHOUT transferring multi-megabyte base64 JSONB visual_evidence blobs."""
    is_pg = db.bind is not None and db.bind.dialect.name == "postgresql"
    if is_pg:
        return db.execute(stmt).all()
    return None


@router.get("/dashboard", response_model=APIResponse[dict])
def get_dashboard_summary(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Single authoritative Home Dashboard summary for the authenticated user.
    Projects ONLY tiny JSONB scalar keys in SQL to avoid downloading 10+ MB of
    base64 images stored inside reports.assessment.
    """
    farms = db.scalars(select(Farm).where(Farm.user_id == user.id)).all()
    farm_ids = {f.id for f in farms}
    farm_map = {f.id: f for f in farms}

    fields = (
        db.scalars(
            select(Field).where(Field.user_id == user.id, Field.farm_id.in_(farm_ids))
        ).all()
        if farm_ids
        else []
    )
    field_ids = {fl.id for fl in fields}
    field_map = {fl.id: fl for fl in fields}

    # Fetch ONLY lightweight scalar metadata (never pull multi-MB base64 PNGs!)
    is_pg = db.bind is not None and db.bind.dialect.name == "postgresql"
    latest_by_field: dict[str, dict] = {}
    if field_ids:
        if is_pg:
            rows = db.execute(
                select(
                    Report.id,
                    Report.scan_id,
                    Report.farm_id,
                    Report.field_id,
                    Report.summary,
                    Report.assessment["health_score"].as_string().label("health_score"),
                    Report.assessment["health_status"].as_string().label("health_status"),
                    Report.assessment["condition"].as_string().label("condition"),
                    Report.assessment["gemini_explanation"]["summary"].as_string().label("ai_summary"),
                )
                .where(
                    Report.user_id == user.id,
                    Report.status == "completed",
                    Report.field_id.in_(field_ids),
                )
                .order_by(Report.created_at.desc())
            ).all()
            for row in rows:
                if row.field_id and row.field_id not in latest_by_field:
                    sc = None
                    try:
                        sc = float(row.health_score) if row.health_score not in (None, "null", "") else None
                    except (TypeError, ValueError):
                        sc = None
                    latest_by_field[row.field_id] = {
                        "id": row.id,
                        "scan_id": row.scan_id,
                        "summary": row.summary,
                        "health_score": sc,
                        "health_status": row.health_status,
                        "condition": row.condition,
                        "ai_summary": row.ai_summary,
                    }
        else:
            completed_reports = db.scalars(
                select(Report)
                .where(
                    Report.user_id == user.id,
                    Report.status == "completed",
                    Report.field_id.in_(field_ids),
                )
                .order_by(Report.created_at.desc())
            ).all()
            for rep in completed_reports:
                if rep.field_id and rep.field_id not in latest_by_field:
                    a = rep.assessment or {}
                    latest_by_field[rep.field_id] = {
                        "id": rep.id,
                        "scan_id": rep.scan_id,
                        "summary": rep.summary,
                        "health_score": a.get("health_score"),
                        "health_status": a.get("health_status"),
                        "condition": a.get("condition"),
                        "ai_summary": (a.get("gemini_explanation") or {}).get("summary"),
                    }

    numeric_scores: list[float] = []
    healthy_fields = 0
    moderate_fields = 0
    unhealthy_fields = 0
    for rep in latest_by_field.values():
        score = rep["health_score"]
        if isinstance(score, (int, float)) and not isinstance(score, bool):
            numeric_scores.append(float(score))
        st = str(rep["health_status"] or "").strip().lower()
        if st == "healthy":
            healthy_fields += 1
        elif st in ("moderate stress", "moderate_stress"):
            moderate_fields += 1
        elif st == "unhealthy":
            unhealthy_fields += 1

    assessed_count = len(latest_by_field)
    unassessed_count = max(0, len(fields) - assessed_count)
    avg_score = round(sum(numeric_scores) / len(numeric_scores)) if numeric_scores else None

    if assessed_count == 0:
        health_summary = {
            "status": "not_assessed",
            "display_value": "Not assessed",
            "hint": "No crop assessments yet" if not fields else f"{unassessed_count} field{'s' if unassessed_count != 1 else ''} not assessed",
            "avg_score": None,
            "assessed_fields": 0,
            "unassessed_fields": unassessed_count,
            "healthy_fields": 0,
            "moderate_fields": 0,
            "unhealthy_fields": 0,
        }
    elif avg_score is not None:
        health_summary = {
            "status": "assessed_numeric",
            "display_value": f"{avg_score}%",
            "hint": f"{assessed_count} of {len(fields)} field{'s' if len(fields) != 1 else ''} assessed",
            "avg_score": avg_score,
            "assessed_fields": assessed_count,
            "unassessed_fields": unassessed_count,
            "healthy_fields": healthy_fields,
            "moderate_fields": moderate_fields,
            "unhealthy_fields": unhealthy_fields,
        }
    else:
        parts = []
        if healthy_fields:
            parts.append(f"{healthy_fields} healthy")
        if moderate_fields:
            parts.append(f"{moderate_fields} stressed")
        if unhealthy_fields:
            parts.append(f"{unhealthy_fields} unhealthy")
        health_summary = {
            "status": "assessed_qualitative",
            "display_value": f"{healthy_fields}/{assessed_count}",
            "hint": " • ".join(parts) if parts else f"{assessed_count} assessed",
            "avg_score": None,
            "assessed_fields": assessed_count,
            "unassessed_fields": unassessed_count,
            "healthy_fields": healthy_fields,
            "moderate_fields": moderate_fields,
            "unhealthy_fields": unhealthy_fields,
        }

    # Build authoritative active alert from latest unhealthy/moderate field report OR attention field
    alert = None
    for fid, rep in latest_by_field.items():
        st = str(rep["health_status"] or "").strip().lower()
        score = rep["health_score"]
        if st in ("unhealthy", "moderate stress", "moderate_stress") or (
            isinstance(score, (int, float)) and score < 70
        ):
            fl = field_map.get(fid)
            fm = farm_map.get(fl.farm_id) if fl else None
            alert = {
                "id": rep["id"],
                "field_label": " — ".join(x for x in [fm.name if fm else None, fl.name if fl else None] if x) or "Assessed Field",
                "summary": rep["condition"] or rep["summary"] or "Field assessment flagged potential stress or damage.",
                "details": rep["ai_summary"] or rep["summary"] or "Open the Crop Health Report for details.",
                "link": f"/reports/{rep['scan_id']}",
            }
            break

    if alert is None:
        for fl in fields:
            if fl.status == "attention":
                fm = farm_map.get(fl.farm_id)
                alert = {
                    "id": fl.id,
                    "field_label": " — ".join(x for x in [fm.name if fm else None, fl.name] if x),
                    "summary": f"{fl.name} is marked as needing attention.",
                    "details": fl.notes or "Review field observations or complete a new crop scan.",
                    "link": "/my-farm",
                }
                break

    # Recent activity from actual scans & observations
    recent_scans = db.scalars(
        select(Scan).where(Scan.user_id == user.id).order_by(Scan.created_at.desc()).limit(5)
    ).all()
    recent_obs = db.scalars(
        select(Observation).where(Observation.user_id == user.id).order_by(Observation.created_at.desc()).limit(5)
    ).all()

    # Batch-check which recent scans have completed reports (eliminates N+1 remote DB round-trips)
    scan_ids = [s.id for s in recent_scans]
    completed_scan_ids: set[str] = set()
    if scan_ids:
        rep_rows = db.scalars(
            select(Report.scan_id).where(
                Report.scan_id.in_(scan_ids),
                Report.user_id == user.id,
                Report.status == "completed",
            )
        ).all()
        completed_scan_ids = set(rep_rows)

    activity = []
    for s in recent_scans:
        fm = farm_map.get(s.farm_id) if s.farm_id else None
        fl = field_map.get(s.field_id) if s.field_id else None
        has_rep = s.id in completed_scan_ids
        activity.append({
            "id": f"scan-{s.id}",
            "kind": "scan",
            "title": f"{s.crop_type} • {'Analyzed' if has_rep else 'Scan Saved'}" if s.crop_type else ("Crop Image Analyzed" if has_rep else "Crop Scan Saved"),
            "subtitle": " — ".join(x for x in [fm.name if fm else None, fl.name if fl else None] if x) or (s.note[:48] if s.note else "Unlinked Scan"),
            "created_at": s.created_at.isoformat(),
            "link": f"/reports/{s.id}" if has_rep else f"/analysis/{s.id}",
        })
    for o in recent_obs:
        fm = farm_map.get(o.farm_id) if o.farm_id else None
        activity.append({
            "id": f"obs-{o.id}",
            "kind": "observation",
            "title": "Field Observation Saved",
            "subtitle": f"{fm.name} — {o.note[:42]}" if fm else o.note[:48],
            "created_at": o.created_at.isoformat(),
            "link": "/my-farm",
        })
    activity.sort(key=lambda x: x["created_at"], reverse=True)

    return APIResponse(
        data={
            "farms_count": len(farms),
            "fields_count": len(fields),
            "overall_crop_health": health_summary,
            "alert": alert,
            "recent_activity": activity[:5],
        }
    )


@router.get("/notifications", response_model=APIResponse[list[dict]])
def list_notifications(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Returns real, user-isolated notification events derived strictly from
    persisted database rows (scans, reports, farms, fields). Never fabricates alerts.
    """
    items: list[dict] = []

    farms = db.scalars(select(Farm).where(Farm.user_id == user.id).order_by(Farm.updated_at.desc()).limit(5)).all()
    farm_map = {f.id: f for f in farms}
    fields = db.scalars(select(Field).where(Field.user_id == user.id).order_by(Field.updated_at.desc()).limit(10)).all()
    field_map = {fl.id: fl for fl in fields}

    # 1. Completed & failed AI crop reports (SQL scalar projection — zero base64 image transfer!)
    is_pg = db.bind is not None and db.bind.dialect.name == "postgresql"
    if is_pg:
        rep_rows = db.execute(
            select(
                Report.id,
                Report.scan_id,
                Report.farm_id,
                Report.field_id,
                Report.status,
                Report.summary,
                Report.created_at,
                Report.assessment["health_status"].as_string().label("health_status"),
                Report.assessment["condition"].as_string().label("condition"),
            )
            .where(Report.user_id == user.id)
            .order_by(Report.created_at.desc())
            .limit(12)
        ).all()
        rep_iter = [
            {
                "id": r.id,
                "scan_id": r.scan_id,
                "farm_id": r.farm_id,
                "field_id": r.field_id,
                "status": r.status,
                "summary": r.summary,
                "created_at": r.created_at,
                "health_status": r.health_status,
                "condition": r.condition,
            }
            for r in rep_rows
        ]
    else:
        reports = db.scalars(
            select(Report).where(Report.user_id == user.id).order_by(Report.created_at.desc()).limit(12)
        ).all()
        rep_iter = [
            {
                "id": r.id,
                "scan_id": r.scan_id,
                "farm_id": r.farm_id,
                "field_id": r.field_id,
                "status": r.status,
                "summary": r.summary,
                "created_at": r.created_at,
                "health_status": (r.assessment or {}).get("health_status"),
                "condition": (r.assessment or {}).get("condition"),
            }
            for r in reports
        ]

    for rep in rep_iter:
        st = str(rep["health_status"] or "").strip().lower()
        fm = farm_map.get(rep["farm_id"]) if rep["farm_id"] else None
        fl = field_map.get(rep["field_id"]) if rep["field_id"] else None
        ctx = " — ".join(x for x in [fm.name if fm else None, fl.name if fl else None] if x)
        if rep["status"] == "failed":
            items.append({
                "id": f"rep-fail-{rep['id']}",
                "kind": "scan_failed",
                "severity": "warning",
                "title": "Crop Analysis Failed",
                "body": f"{ctx + ': ' if ctx else ''}Analysis could not complete. Open scan to retry.",
                "created_at": rep["created_at"].isoformat(),
                "link": f"/analysis/{rep['scan_id']}",
            })
        elif rep["status"] == "completed":
            is_alert = st in ("unhealthy", "moderate stress", "moderate_stress")
            items.append({
                "id": f"rep-{rep['id']}",
                "kind": "crop_alert" if is_alert else "report_ready",
                "severity": "warning" if is_alert else "info",
                "title": f"Crop Alert: {rep['health_status']}" if is_alert else "Crop Health Report Ready",
                "body": f"{ctx + ' • ' if ctx else ''}{rep['condition'] or rep['summary'] or 'PDF report is ready to view and download.'}",
                "created_at": rep["created_at"].isoformat(),
                "link": f"/reports/{rep['scan_id']}",
            })

    # 2. Fields manually marked as needing attention
    for fl in fields:
        if fl.status == "attention":
            fm = farm_map.get(fl.farm_id)
            items.append({
                "id": f"field-attn-{fl.id}",
                "kind": "field_alert",
                "severity": "warning",
                "title": "Field Needs Attention",
                "body": f"{fm.name + ' — ' if fm else ''}{fl.name} is flagged for monitoring.",
                "created_at": fl.updated_at.isoformat(),
                "link": "/my-farm",
            })

    # 3. Recent farm updates
    for fm in farms[:3]:
        items.append({
            "id": f"farm-upd-{fm.id}-{int(fm.updated_at.timestamp())}",
            "kind": "farm_update",
            "severity": "info",
            "title": "Farm Saved",
            "body": f"{fm.name} is active in My Farm.",
            "created_at": fm.updated_at.isoformat(),
            "link": "/my-farm",
        })

    items.sort(key=lambda x: x["created_at"], reverse=True)
    return APIResponse(data=items[:20])


@router.get("/satellite", response_model=APIResponse[dict])
async def get_satellite_ndvi(
    farm_id: str | None = Query(default=None),
    field_id: str | None = Query(default=None),
    scene_id: str | None = Query(default=None),
    max_cloud_cover: float = Query(default=40.0, ge=0, le=100),
    lookback_days: int = Query(default=90, ge=7, le=365),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Fetches real Sentinel-2 L2A imagery & calculates NDVI from verified Red (B04) and NIR (B08) bands."""
    boundary_geojson = None
    location = None
    resolved_farm_id = farm_id
    resolved_field_name = None
    resolved_farm_name = None

    if field_id:
        field = db.scalar(select(Field).where(Field.id == field_id, Field.user_id == user.id))
        if field is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Field not found.")
        boundary_geojson = field.boundary_geojson
        resolved_farm_id = field.farm_id
        resolved_field_name = field.name

    if resolved_farm_id:
        farm = db.scalar(select(Farm).where(Farm.id == resolved_farm_id, Farm.user_id == user.id))
        if farm is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm not found.")
        location = farm.location or None
        resolved_farm_name = farm.name
        # If no specific field selected, prefer the first field with a saved GeoJSON boundary
        if boundary_geojson is None and not field_id:
            first_poly_field = db.scalar(
                select(Field).where(
                    Field.farm_id == farm.id,
                    Field.user_id == user.id,
                    Field.boundary_geojson.is_not(None),
                )
            )
            if first_poly_field is not None:
                boundary_geojson = first_poly_field.boundary_geojson
                resolved_field_name = first_poly_field.name

    data = await fetch_satellite_ndvi(
        boundary_geojson=boundary_geojson,
        location=location,
        scene_id=scene_id,
        max_cloud_cover=max_cloud_cover,
        lookback_days=lookback_days,
    )
    data["farm_name"] = resolved_farm_name
    data["field_name"] = resolved_field_name
    return APIResponse(data=data)


@router.get("/soil", response_model=APIResponse[list[SoilRecordOut]])
def list_soil_records(
    farm_id: str | None = Query(default=None),
    field_id: str | None = Query(default=None),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(SoilRecord).where(SoilRecord.user_id == user.id)
    if farm_id:
        stmt = stmt.where(SoilRecord.farm_id == farm_id)
    if field_id:
        stmt = stmt.where(SoilRecord.field_id == field_id)
    rows = db.scalars(stmt.order_by(SoilRecord.created_at.desc()).limit(50)).all()
    return APIResponse(data=[SoilRecordOut.model_validate(r) for r in rows])


@router.post("/soil", response_model=APIResponse[SoilRecordOut], status_code=status.HTTP_201_CREATED)
def create_soil_record(
    payload: SoilRecordCreate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    farm = db.scalar(select(Farm).where(Farm.id == payload.farm_id, Farm.user_id == user.id))
    if farm is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm not found.")
    if payload.field_id:
        field = db.scalar(
            select(Field).where(
                Field.id == payload.field_id,
                Field.farm_id == payload.farm_id,
                Field.user_id == user.id,
            )
        )
        if field is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Field not found for this farm.")

    rec = SoilRecord(
        id=f"soil_{uuid.uuid4()}",
        user_id=user.id,
        farm_id=payload.farm_id,
        field_id=payload.field_id,
        source_type=payload.source_type,
        soil_type=(payload.soil_type or "").strip() or None,
        moisture_percent=payload.moisture_percent,
        ph=payload.ph,
        nitrogen_kg_ha=payload.nitrogen_kg_ha,
        phosphorus_kg_ha=payload.phosphorus_kg_ha,
        potassium_kg_ha=payload.potassium_kg_ha,
        organic_matter_percent=payload.organic_matter_percent,
        notes=payload.notes.strip(),
        sampled_at=payload.sampled_at,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return APIResponse(data=SoilRecordOut.model_validate(rec), message="Soil record saved.")


@router.delete("/soil/{soil_id}", response_model=APIResponse[dict])
def delete_soil_record(
    soil_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = db.scalar(select(SoilRecord).where(SoilRecord.id == soil_id, SoilRecord.user_id == user.id))
    if rec is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Soil record not found.")
    db.delete(rec)
    db.commit()
    return APIResponse(data={"deleted": True, "id": soil_id}, message="Soil record deleted.")


@router.get("/context", response_model=APIResponse[dict])
async def get_multimodal_context(
    farm_id: str | None = Query(default=None),
    scan_id: str | None = Query(default=None),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    farm = None
    if farm_id:
        farm = db.scalar(select(Farm).where(Farm.id == farm_id, Farm.user_id == user.id))
    elif scan_id:
        scan = db.scalar(select(Scan).where(Scan.id == scan_id, Scan.user_id == user.id))
        if scan and scan.farm_id:
            farm = db.scalar(select(Farm).where(Farm.id == scan.farm_id, Farm.user_id == user.id))

    weather = await fetch_weather(location=farm.location if farm else None)
    soil_stmt = select(SoilRecord).where(SoilRecord.user_id == user.id)
    if farm:
        soil_stmt = soil_stmt.where(SoilRecord.farm_id == farm.id)
    latest_soil = db.scalar(soil_stmt.order_by(SoilRecord.created_at.desc()).limit(1))
    soil_dict = SoilRecordOut.model_validate(latest_soil).model_dump() if latest_soil else None

    ctx = build_multimodal_context(weather=weather, soil=soil_dict)
    return APIResponse(
        data={
            "farm_id": farm.id if farm else None,
            "farm_name": farm.name if farm else None,
            "weather": weather,
            "soil": soil_dict,
            "multimodal": ctx,
        }
    )
