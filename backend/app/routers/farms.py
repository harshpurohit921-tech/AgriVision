import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..auth import AuthenticatedUser, get_current_user
from ..database import get_db
from ..models import Farm
from ..schemas import APIResponse, FarmCreate, FarmOut, FarmUpdate, PaginatedResponse

router = APIRouter(prefix="/api/v1/farms", tags=["Farms"])


def _get_owned_farm(db: Session, farm_id: str, user_id: str) -> Farm:
    stmt = (
        select(Farm)
        .options(selectinload(Farm.fields))
        .where(Farm.id == farm_id, Farm.user_id == user_id)
    )
    farm = db.scalar(stmt)
    if farm is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Farm not found.",
        )
    return farm


@router.get("", response_model=APIResponse[PaginatedResponse[FarmOut]])
def list_farms(
    search: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    base = select(Farm).where(Farm.user_id == user.id)
    if search and search.strip():
        like = f"%{search.strip()}%"
        base = base.where(Farm.name.ilike(like) | Farm.location.ilike(like))

    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = db.scalars(
        base.options(selectinload(Farm.fields))
        .order_by(Farm.created_at.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return APIResponse(
        data=PaginatedResponse(
            items=[FarmOut.model_validate(f) for f in rows],
            total=total,
            limit=limit,
            offset=offset,
        )
    )


@router.post("", response_model=APIResponse[FarmOut], status_code=status.HTTP_201_CREATED)
def create_farm(
    payload: FarmCreate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    farm_id = payload.id or f"farm_{uuid.uuid4()}"
    existing = db.get(Farm, farm_id)
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A farm with this ID already exists.",
        )

    farm = Farm(
        id=farm_id,
        user_id=user.id,
        name=payload.name.strip(),
        subtitle=payload.subtitle.strip(),
        location=payload.location.strip(),
        total_area_acres=payload.total_area_acres,
        notes=payload.notes.strip(),
    )
    db.add(farm)
    db.commit()
    return APIResponse(
        data=FarmOut.model_validate(_get_owned_farm(db, farm.id, user.id)),
        message="Farm created.",
    )


@router.get("/{farm_id}", response_model=APIResponse[FarmOut])
def get_farm(
    farm_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return APIResponse(data=FarmOut.model_validate(_get_owned_farm(db, farm_id, user.id)))


@router.patch("/{farm_id}", response_model=APIResponse[FarmOut])
def update_farm(
    farm_id: str,
    payload: FarmUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    farm = _get_owned_farm(db, farm_id, user.id)
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(farm, key, value.strip() if isinstance(value, str) else value)
    db.commit()
    return APIResponse(
        data=FarmOut.model_validate(_get_owned_farm(db, farm_id, user.id)),
        message="Farm updated.",
    )


@router.delete("/{farm_id}", response_model=APIResponse[dict])
def delete_farm(
    farm_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    farm = _get_owned_farm(db, farm_id, user.id)
    db.delete(farm)
    db.commit()
    return APIResponse(data={"deleted": True, "id": farm_id}, message="Farm deleted.")
