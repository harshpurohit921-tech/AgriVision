import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import AuthenticatedUser, get_current_user
from ..config import PROJECT_ROOT
from ..database import get_db
from ..models import Farm, Field, Report, Scan, SoilRecord
from ..pdf_generator import generate_crop_health_pdf
from ..rate_limit import enforce_user_or_ip_rate_limit
from ..schemas import APIResponse, PaginatedResponse, ReportCreate, ReportOut
from ..storage import REPORTS_BUCKET, create_signed_url

import sys
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))
from ai_ml.engines.weather_engine import fetch_weather  # noqa: E402

router = APIRouter(prefix="/api/v1/reports", tags=["Reports"])


def _get_owned_report(db: Session, report_id: str, user_id: str) -> Report:
    report = db.scalar(
        select(Report).where(
            (Report.id == report_id) | (Report.scan_id == report_id),
            Report.user_id == user_id,
        )
    )
    if report is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Report not found.",
        )
    return report


def _strip_heavy_images(assessment: dict | None) -> dict | None:
    """Strips multi-MB base64 PNG strings from list payloads; full images remain on GET /{id} and /download."""
    if not isinstance(assessment, dict):
        return assessment
    cleaned = {k: v for k, v in assessment.items() if k != "visual_evidence"}
    if isinstance(cleaned.get("viewpoint_results"), list):
        cleaned["viewpoint_results"] = [
            {k: v for k, v in vp.items() if k != "visual_evidence"} if isinstance(vp, dict) else vp
            for vp in cleaned["viewpoint_results"]
        ]
    return cleaned


@router.get("", response_model=APIResponse[PaginatedResponse[ReportOut]])
def list_reports(
    farm_id: str | None = Query(default=None),
    scan_id: str | None = Query(default=None),
    report_status: str | None = Query(default=None, alias="status"),
    include_images: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    base = select(Report).where(Report.user_id == user.id)
    if farm_id:
        base = base.where(Report.farm_id == farm_id)
    if scan_id:
        base = base.where(Report.scan_id == scan_id)
    if report_status:
        base = base.where(Report.status == report_status)

    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    is_pg = db.bind is not None and db.bind.dialect.name == "postgresql"
    if not include_images and is_pg:
        # Project ONLY lightweight JSONB fields inside PostgreSQL (never pull 10+ MB base64 PNGs over the wire!)
        stmt = (
            select(
                Report.id,
                Report.user_id,
                Report.scan_id,
                Report.farm_id,
                Report.field_id,
                Report.status,
                Report.summary,
                Report.confidence,
                Report.uncertainty,
                Report.recommendations,
                Report.pdf_storage_path,
                Report.created_at,
                Report.updated_at,
                Report.assessment["health_score"].as_string().label("health_score"),
                Report.assessment["health_status"].as_string().label("health_status"),
                Report.assessment["condition"].as_string().label("condition"),
                Report.assessment["crop_identification"].as_string().label("crop_identification"),
                Report.assessment["crop_confirmed"].as_string().label("crop_confirmed"),
                Report.assessment["detection_source"].as_string().label("detection_source"),
                Report.assessment["limitations"].label("limitations"),
                Report.assessment["stress_assessment"].label("stress_assessment"),
                Report.assessment["gemini_explanation"]["summary"].as_string().label("ai_summary"),
            )
            .where(Report.user_id == user.id)
        )
        if farm_id:
            stmt = stmt.where(Report.farm_id == farm_id)
        if scan_id:
            stmt = stmt.where(Report.scan_id == scan_id)
        if report_status:
            stmt = stmt.where(Report.status == report_status)
        rows = db.execute(stmt.order_by(Report.created_at.desc()).limit(limit).offset(offset)).all()
        items = []
        for r in rows:
            sc = None
            try:
                sc = float(r.health_score) if r.health_score not in (None, "null", "") else None
            except (TypeError, ValueError):
                sc = None
            items.append(
                ReportOut(
                    id=r.id,
                    user_id=r.user_id,
                    scan_id=r.scan_id,
                    farm_id=r.farm_id,
                    field_id=r.field_id,
                    status=r.status,
                    summary=r.summary,
                    assessment={
                        "health_score": sc,
                        "health_status": r.health_status,
                        "condition": r.condition,
                        "crop_identification": r.crop_identification,
                        "crop_confirmed": str(r.crop_confirmed).lower() == "true",
                        "detection_source": r.detection_source,
                        "limitations": r.limitations if isinstance(r.limitations, list) else [],
                        "stress_assessment": r.stress_assessment if isinstance(r.stress_assessment, dict) else {},
                        "gemini_explanation": {"summary": r.ai_summary} if r.ai_summary else None,
                    },
                    confidence=r.confidence,
                    uncertainty=r.uncertainty,
                    recommendations=list(r.recommendations or []),
                    pdf_storage_path=r.pdf_storage_path,
                    created_at=r.created_at,
                    updated_at=r.updated_at,
                )
            )
    else:
        rows = db.scalars(
            base.order_by(Report.created_at.desc()).limit(limit).offset(offset)
        ).all()
        items = []
        for r in rows:
            out = ReportOut.model_validate(r)
            if not include_images and out.assessment:
                out.assessment = _strip_heavy_images(out.assessment)
            items.append(out)
    return APIResponse(
        data=PaginatedResponse(
            items=items,
            total=total,
            limit=limit,
            offset=offset,
        )
    )


@router.post("", response_model=APIResponse[ReportOut], status_code=status.HTTP_201_CREATED)
def create_report(
    payload: ReportCreate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    scan = db.scalar(
        select(Scan).where(Scan.id == payload.scan_id, Scan.user_id == user.id)
    )
    if scan is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scan not found.")

    report = Report(
        id=payload.id or f"report_{uuid.uuid4()}",
        user_id=user.id,
        scan_id=payload.scan_id,
        farm_id=payload.farm_id or scan.farm_id,
        field_id=payload.field_id or scan.field_id,
        status="pending_backend",
        summary=payload.summary,
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return APIResponse(data=ReportOut.model_validate(report), message="Report created.")


@router.get("/{report_id}", response_model=APIResponse[ReportOut])
def get_report(
    report_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return APIResponse(data=ReportOut.model_validate(_get_owned_report(db, report_id, user.id)))


@router.get("/{report_id}/pdf-url", response_model=APIResponse[dict])
async def get_report_pdf_url(
    report_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    report = _get_owned_report(db, report_id, user.id)
    if not report.pdf_storage_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="PDF report has not been generated yet.",
        )
    signed = await create_signed_url(
        bucket=REPORTS_BUCKET,
        object_path=report.pdf_storage_path,
        user_token=user.token,
    )
    return APIResponse(data={"url": signed})


@router.get("/{report_id}/download")
async def download_report_pdf(
    request: Request,
    report_id: str,
    lang: str = Query(default="en"),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    import asyncio
    enforce_user_or_ip_rate_limit(request, "report_pdf_download", user.id, limit=15, window_seconds=60)

    report = db.scalar(
        select(Report).where(
            (Report.id == report_id) | (Report.scan_id == report_id),
            Report.user_id == user.id,
        )
    )
    scan = None
    if report is not None:
        scan = db.get(Scan, report.scan_id) if report.scan_id else None
        farm = db.get(Farm, report.farm_id) if report.farm_id else None
        field = db.get(Field, report.field_id) if report.field_id else None
        report_dict = ReportOut.model_validate(report).model_dump()
        safe_base_id = report.id
    else:
        # Allow downloading a PDF directly for any owned scan even if report row is missing
        scan = db.scalar(
            select(Scan).where(Scan.id == report_id, Scan.user_id == user.id)
        )
        if scan is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Report not found.",
            )
        farm = db.get(Farm, scan.farm_id) if scan.farm_id else None
        field = db.get(Field, scan.field_id) if scan.field_id else None
        report_dict = {
            "id": f"report_{scan.id}",
            "scan_id": scan.id,
            "status": scan.status,
            "summary": scan.note or None,
            "assessment": {
                "crop_identification": scan.crop_type or "",
                "farmer_selected_crop": scan.crop_type or None,
            },
            "confidence": None,
            "recommendations": [],
        }
        safe_base_id = scan.id

    # Collect ALL linked farm/field names (primary + scan_farm_links junction)
    assoc_labels: list[str] = []
    seen_assoc: set[str] = set()
    if farm:
        lbl = f"{farm.name} • {field.name}" if field else farm.name
        assoc_labels.append(lbl)
        seen_assoc.add(f"{farm.id}::{field.id if field else ''}")
    if scan:
        try:
            from sqlalchemy import text as _text
            link_rows = db.execute(
                _text(
                    "SELECT sfl.farm_id, sfl.field_id, f.name AS farm_name, fl.name AS field_name "
                    "FROM public.scan_farm_links sfl "
                    "JOIN public.farms f ON f.id = sfl.farm_id "
                    "LEFT JOIN public.fields fl ON fl.id = sfl.field_id "
                    "WHERE sfl.scan_id = :sid AND sfl.user_id = :uid"
                ),
                {"sid": scan.id, "uid": user.id},
            ).mappings().all()
            for lr in link_rows:
                key = f"{lr['farm_id']}::{lr['field_id'] or ''}"
                if key not in seen_assoc:
                    seen_assoc.add(key)
                    assoc_labels.append(
                        f"{lr['farm_name']} • {lr['field_name']}" if lr["field_name"] else str(lr["farm_name"])
                    )
        except Exception:
            pass

    weather = None
    if farm and farm.location:
        try:
            weather = await asyncio.wait_for(fetch_weather(location=farm.location), timeout=4.0)
        except Exception:
            weather = None

    soil_row = None
    if farm:
        soil_row = db.scalar(
            select(SoilRecord)
            .where(SoilRecord.user_id == user.id, SoilRecord.farm_id == farm.id)
            .order_by(SoilRecord.created_at.desc())
            .limit(1)
        )
    soil_dict = (
        {
            "source_type": soil_row.source_type,
            "soil_type": soil_row.soil_type,
            "moisture_percent": float(soil_row.moisture_percent) if soil_row.moisture_percent is not None else None,
            "ph": float(soil_row.ph) if soil_row.ph is not None else None,
            "nitrogen_kg_ha": float(soil_row.nitrogen_kg_ha) if soil_row.nitrogen_kg_ha is not None else None,
            "phosphorus_kg_ha": float(soil_row.phosphorus_kg_ha) if soil_row.phosphorus_kg_ha is not None else None,
            "potassium_kg_ha": float(soil_row.potassium_kg_ha) if soil_row.potassium_kg_ha is not None else None,
        }
        if soil_row
        else None
    )

    scan_dict = (
        {"method": scan.method, "crop_type": scan.crop_type, "growth_stage": scan.growth_stage}
        if scan
        else None
    )
    pdf_bytes = generate_crop_health_pdf(
        report=report_dict,
        scan=scan_dict,
        farm_name=", ".join(assoc_labels) if assoc_labels else (farm.name if farm else None),
        field_name=None if assoc_labels else (field.name if field else None),
        weather=weather,
        soil=soil_dict,
        language=lang if lang in ("en", "hi", "mr") else "en",
    )
    safe_id = "".join(c for c in safe_base_id if c.isalnum() or c in ("-", "_"))[:48] or "report"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="AgriVision_{safe_id}.pdf"'},
    )


@router.delete("/{report_id}", response_model=APIResponse[dict])
def delete_report(
    report_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    report = _get_owned_report(db, report_id, user.id)
    db.delete(report)
    db.commit()
    return APIResponse(data={"deleted": True, "id": report.id}, message="Report deleted.")
