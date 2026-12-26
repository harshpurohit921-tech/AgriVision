import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import AuthenticatedUser, get_current_user
from ..database import get_db
from ..models import Farm, Field, Observation
from ..schemas import (
    APIResponse,
    ObservationCreate,
    ObservationOut,
    ObservationUpdate,
    PaginatedResponse,
)

router = APIRouter(prefix="/api/v1/observations", tags=["Observations"])


def _get_owned_observation(db: Session, obs_id: str, user_id: str) -> Observation:
    obs = db.scalar(
        select(Observation).where(Observation.id == obs_id, Observation.user_id == user_id)
    )
    if obs is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Observation not found.",
        )
    return obs


@router.get("", response_model=APIResponse[PaginatedResponse[ObservationOut]])
def list_observations(
    farm_id: str | None = Query(default=None),
    field_id: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    base = select(Observation).where(Observation.user_id == user.id)
    if farm_id:
        base = base.where(Observation.farm_id == farm_id)
    if field_id:
        base = base.where(Observation.field_id == field_id)

    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = db.scalars(
        base.order_by(Observation.created_at.desc()).limit(limit).offset(offset)
    ).all()
    return APIResponse(
        data=PaginatedResponse(
            items=[ObservationOut.model_validate(o) for o in rows],
            total=total,
            limit=limit,
            offset=offset,
        )
    )


@router.post("", response_model=APIResponse[ObservationOut], status_code=status.HTTP_201_CREATED)
def create_observation(
    payload: ObservationCreate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    farm = db.scalar(
        select(Farm).where(Farm.id == payload.farm_id, Farm.user_id == user.id)
    )
    if farm is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Farm not found.",
        )
    if payload.field_id:
        field = db.scalar(
            select(Field).where(
                Field.id == payload.field_id,
                Field.farm_id == payload.farm_id,
                Field.user_id == user.id,
            )
        )
        if field is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Field not found for this farm.",
            )

    obs = Observation(
        id=payload.id or f"obs_{uuid.uuid4()}",
        user_id=user.id,
        farm_id=payload.farm_id,
        field_id=payload.field_id,
        note=payload.note.strip(),
        status_tag=payload.status_tag,
    )
    db.add(obs)
    db.commit()
    db.refresh(obs)
    return APIResponse(
        data=ObservationOut.model_validate(obs),
        message="Observation created.",
    )


@router.patch("/{obs_id}", response_model=APIResponse[ObservationOut])
def update_observation(
    obs_id: str,
    payload: ObservationUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    obs = _get_owned_observation(db, obs_id, user.id)
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(obs, key, value.strip() if isinstance(value, str) else value)
    db.commit()
    db.refresh(obs)
    return APIResponse(
        data=ObservationOut.model_validate(obs),
        message="Observation updated.",
    )


@router.delete("/{obs_id}", response_model=APIResponse[dict])
def delete_observation(
    obs_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    obs = _get_owned_observation(db, obs_id, user.id)
    db.delete(obs)
    db.commit()
    return APIResponse(data={"deleted": True, "id": obs_id}, message="Observation deleted.")
