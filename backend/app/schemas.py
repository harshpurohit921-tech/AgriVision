from datetime import date, datetime
from typing import Any, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field as PydanticField

T = TypeVar("T")

LanguageCode = Literal["en", "hi", "mr"]
AreaUnit = Literal["acres", "hectares"]
FieldStatus = Literal["unassessed", "healthy", "attention"]
ScanMethod = Literal["single", "multiple", "live", "video"]
ScanStatus = Literal["pending_backend", "processing", "completed", "failed"]
ReportStatus = Literal["pending_backend", "completed", "failed"]


class APIResponse(BaseModel, Generic[T]):
    success: bool = True
    data: T
    message: str | None = None


class PaginatedResponse(BaseModel, Generic[T]):
    items: list[T]
    total: int
    limit: int
    offset: int


# -----------------------------------------------------------------------------
# Profiles
# -----------------------------------------------------------------------------
class ProfileUpdate(BaseModel):
    full_name: str | None = PydanticField(default=None, max_length=200)
    phone: str | None = PydanticField(default=None, max_length=40)
    region: str | None = PydanticField(default=None, max_length=120)
    preferred_language: LanguageCode | None = None
    area_unit: AreaUnit | None = None
    primary_crops: list[str] | None = None
    default_farm_id: str | None = None
    notifications_enabled: bool | None = None
    notify_crop_alerts: bool | None = None
    notify_scan_updates: bool | None = None
    notify_weekly_summary: bool | None = None


class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    full_name: str
    phone: str | None = None
    region: str | None = None
    preferred_language: LanguageCode
    area_unit: AreaUnit
    primary_crops: list[str]
    default_farm_id: str | None = None
    notifications_enabled: bool
    notify_crop_alerts: bool
    notify_scan_updates: bool
    notify_weekly_summary: bool
    created_at: datetime
    updated_at: datetime


# -----------------------------------------------------------------------------
# Fields
# -----------------------------------------------------------------------------
class FieldCreate(BaseModel):
    id: str | None = None
    farm_id: str
    name: str = PydanticField(min_length=1, max_length=160)
    crop_type: str = PydanticField(default="", max_length=100)
    variety: str = PydanticField(default="", max_length=120)
    growth_stage: str = PydanticField(default="", max_length=100)
    planting_date: date | None = None
    area_acres: float | None = PydanticField(default=None, gt=0)
    status: FieldStatus = "unassessed"
    notes: str = PydanticField(default="", max_length=1000)


class FieldUpdate(BaseModel):
    name: str | None = PydanticField(default=None, min_length=1, max_length=160)
    crop_type: str | None = PydanticField(default=None, max_length=100)
    variety: str | None = PydanticField(default=None, max_length=120)
    growth_stage: str | None = PydanticField(default=None, max_length=100)
    planting_date: date | None = None
    area_acres: float | None = PydanticField(default=None, gt=0)
    status: FieldStatus | None = None
    notes: str | None = PydanticField(default=None, max_length=1000)


class FieldOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    farm_id: str
    name: str
    crop_type: str
    variety: str
    growth_stage: str
    planting_date: date | None = None
    area_acres: float | None = None
    status: FieldStatus
    notes: str
    created_at: datetime
    updated_at: datetime


# -----------------------------------------------------------------------------
# Farms
# -----------------------------------------------------------------------------
class FarmCreate(BaseModel):
    id: str | None = None
    name: str = PydanticField(min_length=1, max_length=160)
    subtitle: str = PydanticField(default="", max_length=240)
    location: str = PydanticField(default="", max_length=200)
    total_area_acres: float | None = PydanticField(default=None, gt=0)
    notes: str = PydanticField(default="", max_length=1000)


class FarmUpdate(BaseModel):
    name: str | None = PydanticField(default=None, min_length=1, max_length=160)
    subtitle: str | None = PydanticField(default=None, max_length=240)
    location: str | None = PydanticField(default=None, max_length=200)
    total_area_acres: float | None = PydanticField(default=None, gt=0)
    notes: str | None = PydanticField(default=None, max_length=1000)


class FarmOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    name: str
    subtitle: str
    location: str
    total_area_acres: float | None = None
    notes: str
    fields: list[FieldOut] = []
    created_at: datetime
    updated_at: datetime


# -----------------------------------------------------------------------------
# Observations
# -----------------------------------------------------------------------------
class ObservationCreate(BaseModel):
    id: str | None = None
    farm_id: str
    field_id: str | None = None
    note: str = PydanticField(min_length=1, max_length=1000)
    status_tag: FieldStatus = "unassessed"


class ObservationUpdate(BaseModel):
    note: str | None = PydanticField(default=None, min_length=1, max_length=1000)
    status_tag: FieldStatus | None = None
    field_id: str | None = None


class ObservationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    farm_id: str
    field_id: str | None = None
    note: str
    status_tag: FieldStatus
    created_at: datetime


# -----------------------------------------------------------------------------
# Scans
# -----------------------------------------------------------------------------
class ScanCreate(BaseModel):
    id: str | None = None
    farm_id: str | None = None
    field_id: str | None = None
    method: ScanMethod = "single"
    file_names: list[str] = []
    storage_paths: list[str] = []
    total_size_bytes: int = PydanticField(default=0, ge=0)
    media_count: int = PydanticField(default=1, ge=1)
    crop_type: str | None = None
    growth_stage: str | None = None
    note: str | None = None


class ScanUpdate(BaseModel):
    farm_id: str | None = None
    field_id: str | None = None
    crop_type: str | None = None
    growth_stage: str | None = None
    note: str | None = None
    status: ScanStatus | None = None


class ScanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    farm_id: str | None = None
    field_id: str | None = None
    method: ScanMethod
    file_names: list[str]
    storage_paths: list[str]
    total_size_bytes: int
    media_count: int
    crop_type: str | None = None
    growth_stage: str | None = None
    note: str | None = None
    status: ScanStatus
    created_at: datetime
    updated_at: datetime


# -----------------------------------------------------------------------------
# Reports
# -----------------------------------------------------------------------------
class ReportCreate(BaseModel):
    id: str | None = None
    scan_id: str
    farm_id: str | None = None
    field_id: str | None = None
    summary: str | None = None


class ReportOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    scan_id: str
    farm_id: str | None = None
    field_id: str | None = None
    status: ReportStatus
    summary: str | None = None
    assessment: dict[str, Any] | None = None
    confidence: float | None = None
    uncertainty: dict[str, Any] | None = None
    recommendations: list[str]
    pdf_storage_path: str | None = None
    created_at: datetime
    updated_at: datetime
