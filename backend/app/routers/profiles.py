from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..auth import AuthenticatedUser, get_current_user
from ..database import get_db
from ..models import Profile
from ..schemas import APIResponse, ProfileOut, ProfileUpdate

router = APIRouter(prefix="/api/v1/profile", tags=["Profiles"])


def _get_or_create_profile(db: Session, user: AuthenticatedUser) -> Profile:
    profile = db.get(Profile, user.id)
    if profile is None:
        meta_name = (
            user.user_metadata.get("full_name")
            or user.user_metadata.get("name")
            or ""
        )
        profile = Profile(
            id=user.id,
            full_name=str(meta_name),
            phone=user.phone,
        )
        db.add(profile)
        db.commit()
        db.refresh(profile)
    return profile


@router.get("/me", response_model=APIResponse[ProfileOut])
def get_my_profile(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = _get_or_create_profile(db, user)
    return APIResponse(data=ProfileOut.model_validate(profile))


@router.patch("/me", response_model=APIResponse[ProfileOut])
def update_my_profile(
    payload: ProfileUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = _get_or_create_profile(db, user)
    updates = payload.model_dump(exclude_unset=True)
    for key, value in updates.items():
        setattr(profile, key, value)
    db.commit()
    db.refresh(profile)
    return APIResponse(data=ProfileOut.model_validate(profile), message="Profile updated.")
