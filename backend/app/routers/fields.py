import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import AuthenticatedUser, get_current_user
from ..database import get_db
from ..models import Farm, Field
from ..schemas import APIResponse, FieldCreate, FieldOut, FieldUpdate, PaginatedResponse

router = APIRouter(prefix="/api/v1/fields", tags=["Fields"])


def _get_owned_field(db: Session, field_id: str, user_id: str) -> Field:
    field = db.scalar(
        select(Field).where(Field.id == field_id, Field.user_id == user_id)
    )
    if field is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Field not found.",
        )
    return field


@router.get("", response_model=APIResponse[PaginatedResponse[FieldOut]])
def list_fields(
    farm_id: str | None = Query(default=None),
    crop_type: str | None = Query(default=None),
    field_status: str | None = Query(default=None, alias="status"),
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    base = select(Field).where(Field.user_id == user.id)
    if farm_id:
        base = base.where(Field.farm_id == farm_id)
    if crop_type:
        base = base.where(Field.crop_type.ilike(crop_type.strip()))
    if field_status:
        base = base.where(Field.status == field_status)

    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = db.scalars(
        base.order_by(Field.updated_at.desc()).limit(limit).offset(offset)
    ).all()
    return APIResponse(
        data=PaginatedResponse(
            items=[FieldOut.model_validate(f) for f in rows],
            total=total,
            limit=limit,
            offset=offset,
        )
    )


@router.post("", response_model=APIResponse[FieldOut], status_code=status.HTTP_201_CREATED)
def create_field(
    payload: FieldCreate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    parent = db.scalar(
        select(Farm).where(Farm.id == payload.farm_id, Farm.user_id == user.id)
    )
    if parent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Parent farm not found.",
        )

    field = Field(
        id=payload.id or f"field_{uuid.uuid4()}",
        user_id=user.id,
        farm_id=payload.farm_id,
        name=payload.name.strip(),
        crop_type=payload.crop_type.strip(),
        variety=payload.variety.strip(),
        growth_stage=payload.growth_stage.strip(),
        planting_date=payload.planting_date,
        area_acres=payload.area_acres,
        status=payload.status,
        notes=payload.notes.strip(),
    )
    db.add(field)
    db.commit()
    db.refresh(field)
    return APIResponse(data=FieldOut.model_validate(field), message="Field created.")


@router.get("/{field_id}", response_model=APIResponse[FieldOut])
def get_field(
    field_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return APIResponse(data=FieldOut.model_validate(_get_owned_field(db, field_id, user.id)))


@router.patch("/{field_id}", response_model=APIResponse[FieldOut])
def update_field(
    field_id: str,
    payload: FieldUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    field = _get_owned_field(db, field_id, user.id)
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(field, key, value.strip() if isinstance(value, str) else value)
    db.commit()
    db.refresh(field)
    return APIResponse(data=FieldOut.model_validate(field), message="Field updated.")


@router.delete("/{field_id}", response_model=APIResponse[dict])
def delete_field(
    field_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    field = _get_owned_field(db, field_id, user.id)
    db.delete(field)
    db.commit()
    return APIResponse(data={"deleted": True, "id": field_id}, message="Field deleted.")
