import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import AuthenticatedUser, get_current_user
from ..config import get_settings
from ..database import get_db
from ..models import Farm, Field, Report, Scan
from ..schemas import APIResponse, PaginatedResponse, ScanCreate, ScanOut, ScanUpdate
from ..storage import (
    ALLOWED_IMAGE_TYPES,
    ALLOWED_VIDEO_TYPES,
    CROP_MEDIA_BUCKET,
    create_signed_url,
    delete_objects,
    upload_object,
)

router = APIRouter(prefix="/api/v1/scans", tags=["Scans"])


def _get_owned_scan(db: Session, scan_id: str, user_id: str) -> Scan:
    scan = db.scalar(select(Scan).where(Scan.id == scan_id, Scan.user_id == user_id))
    if scan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scan not found.",
        )
    return scan


@router.get("", response_model=APIResponse[PaginatedResponse[ScanOut]])
def list_scans(
    farm_id: str | None = Query(default=None),
    field_id: str | None = Query(default=None),
    method: str | None = Query(default=None),
    scan_status: str | None = Query(default=None, alias="status"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    base = select(Scan).where(Scan.user_id == user.id)
    if farm_id:
        base = base.where(Scan.farm_id == farm_id)
    if field_id:
        base = base.where(Scan.field_id == field_id)
    if method:
        base = base.where(Scan.method == method)
    if scan_status:
        base = base.where(Scan.status == scan_status)

    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = db.scalars(
        base.order_by(Scan.created_at.desc()).limit(limit).offset(offset)
    ).all()
    return APIResponse(
        data=PaginatedResponse(
            items=[ScanOut.model_validate(s) for s in rows],
            total=total,
            limit=limit,
            offset=offset,
        )
    )


@router.post("", response_model=APIResponse[ScanOut], status_code=status.HTTP_201_CREATED)
def create_scan(
    payload: ScanCreate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.farm_id:
        farm = db.scalar(
            select(Farm).where(Farm.id == payload.farm_id, Farm.user_id == user.id)
        )
        if farm is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm not found.")
    if payload.field_id:
        field = db.scalar(
            select(Field).where(Field.id == payload.field_id, Field.user_id == user.id)
        )
        if field is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Field not found.")

    scan_id = payload.id or f"scan_{uuid.uuid4()}"
    scan = Scan(
        id=scan_id,
        user_id=user.id,
        farm_id=payload.farm_id,
        field_id=payload.field_id,
        method=payload.method,
        file_names=payload.file_names,
        storage_paths=payload.storage_paths,
        total_size_bytes=payload.total_size_bytes,
        media_count=payload.media_count,
        crop_type=payload.crop_type,
        growth_stage=payload.growth_stage,
        note=payload.note,
        status="pending_backend",
    )
    db.add(scan)

    # Create paired pending report shell (never fabricates AI predictions)
    report = Report(
        id=f"report_{scan_id}",
        user_id=user.id,
        scan_id=scan_id,
        farm_id=payload.farm_id,
        field_id=payload.field_id,
        status="pending_backend",
    )
    db.add(report)
    db.commit()
    db.refresh(scan)
    return APIResponse(data=ScanOut.model_validate(scan), message="Scan created.")


@router.get("/{scan_id}", response_model=APIResponse[ScanOut])
def get_scan(
    scan_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return APIResponse(data=ScanOut.model_validate(_get_owned_scan(db, scan_id, user.id)))


@router.patch("/{scan_id}", response_model=APIResponse[ScanOut])
def update_scan(
    scan_id: str,
    payload: ScanUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    scan = _get_owned_scan(db, scan_id, user.id)
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(scan, key, value)
    db.commit()
    db.refresh(scan)
    return APIResponse(data=ScanOut.model_validate(scan), message="Scan updated.")


@router.post("/{scan_id}/media", response_model=APIResponse[dict])
async def upload_scan_media(
    scan_id: str,
    files: list[UploadFile] = File(...),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    scan = _get_owned_scan(db, scan_id, user.id)
    settings = get_settings()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    allowed = ALLOWED_IMAGE_TYPES | ALLOWED_VIDEO_TYPES

    uploaded_paths: list[str] = []
    uploaded_names: list[str] = []
    added_size = 0

    for upload in files:
        content_type = (upload.content_type or "").lower()
        if content_type not in allowed:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"Unsupported file type: {content_type or 'unknown'}",
            )
        data = await upload.read()
        if len(data) == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Uploaded file '{upload.filename}' is empty.",
            )
        if len(data) > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File '{upload.filename}' exceeds {settings.MAX_UPLOAD_SIZE_MB} MB limit.",
            )

        path = await upload_object(
            bucket=CROP_MEDIA_BUCKET,
            user_id=user.id,
            folder_id=scan_id,
            filename=upload.filename or "crop_media",
            content=data,
            content_type=content_type,
            user_token=user.token,
        )
        uploaded_paths.append(path)
        uploaded_names.append(upload.filename or "crop_media")
        added_size += len(data)

    scan.storage_paths = [*(scan.storage_paths or []), *uploaded_paths]
    scan.file_names = [*(scan.file_names or []), *uploaded_names]
    scan.total_size_bytes = int(scan.total_size_bytes or 0) + added_size
    scan.media_count = len(scan.storage_paths)
    db.commit()

    return APIResponse(
        data={"scan_id": scan_id, "storage_paths": uploaded_paths},
        message="Media uploaded.",
    )


@router.get("/{scan_id}/media-urls", response_model=APIResponse[list[str]])
async def get_scan_media_urls(
    scan_id: str,
    expires_in: int = Query(default=3600, ge=60, le=86400),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    scan = _get_owned_scan(db, scan_id, user.id)
    urls: list[str] = []
    for path in scan.storage_paths or []:
        if path.startswith(f"{user.id}/"):
            urls.append(
                await create_signed_url(
                    bucket=CROP_MEDIA_BUCKET,
                    object_path=path,
                    user_token=user.token,
                    expires_in=expires_in,
                )
            )
    return APIResponse(data=urls)


@router.delete("/{scan_id}", response_model=APIResponse[dict])
async def delete_scan(
    scan_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    scan = _get_owned_scan(db, scan_id, user.id)
    paths = list(scan.storage_paths or [])
    if paths:
        await delete_objects(CROP_MEDIA_BUCKET, paths, user.token)
    db.delete(scan)
    db.commit()
    return APIResponse(data={"deleted": True, "id": scan_id}, message="Scan deleted.")
