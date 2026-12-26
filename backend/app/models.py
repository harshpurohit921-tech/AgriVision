from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import TypeDecorator

from .database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class StringListType(TypeDecorator):
    """Uses Postgres ARRAY(Text) in production and JSON list in SQLite tests."""

    impl = JSON
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            return dialect.type_descriptor(ARRAY(Text))
        return dialect.type_descriptor(JSON())


class JSONDictType(TypeDecorator):
    """Uses Postgres JSONB in production and JSON in SQLite tests."""

    impl = JSON
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            return dialect.type_descriptor(JSONB())
        return dialect.type_descriptor(JSON())


class GUID(TypeDecorator):
    """Uses native Postgres UUID(as_uuid=False) in production and String(36) in SQLite tests."""

    impl = String(36)
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            return dialect.type_descriptor(UUID(as_uuid=False))
        return dialect.type_descriptor(String(36))

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        return str(value)

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return str(value)


class Profile(Base):
    __tablename__ = "profiles"

    id: Mapped[str] = mapped_column(GUID, primary_key=True)
    full_name: Mapped[str] = mapped_column(Text, nullable=False, default="")
    phone: Mapped[str | None] = mapped_column(Text, nullable=True)
    region: Mapped[str | None] = mapped_column(Text, nullable=True)
    preferred_language: Mapped[str] = mapped_column(String(5), nullable=False, default="en")
    area_unit: Mapped[str] = mapped_column(String(16), nullable=False, default="acres")
    primary_crops: Mapped[list[str]] = mapped_column(StringListType, nullable=False, default=list)
    default_farm_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    notifications_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notify_crop_alerts: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notify_scan_updates: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notify_weekly_summary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)


class Farm(Base):
    __tablename__ = "farms"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    user_id: Mapped[str] = mapped_column(GUID, nullable=False, index=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    subtitle: Mapped[str] = mapped_column(Text, nullable=False, default="")
    location: Mapped[str] = mapped_column(Text, nullable=False, default="")
    total_area_acres: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)

    fields: Mapped[list["Field"]] = relationship("Field", back_populates="farm", cascade="all, delete-orphan")


class Field(Base):
    __tablename__ = "fields"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    user_id: Mapped[str] = mapped_column(GUID, nullable=False, index=True)
    farm_id: Mapped[str] = mapped_column(Text, ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    crop_type: Mapped[str] = mapped_column(Text, nullable=False, default="")
    variety: Mapped[str] = mapped_column(Text, nullable=False, default="")
    growth_stage: Mapped[str] = mapped_column(Text, nullable=False, default="")
    planting_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    area_acres: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    boundary_geojson: Mapped[dict[str, Any] | None] = mapped_column(JSONDictType, nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="unassessed")
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)

    farm: Mapped["Farm"] = relationship("Farm", back_populates="fields")


class Observation(Base):
    __tablename__ = "observations"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    user_id: Mapped[str] = mapped_column(GUID, nullable=False, index=True)
    farm_id: Mapped[str] = mapped_column(Text, ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True)
    field_id: Mapped[str | None] = mapped_column(Text, ForeignKey("fields.id", ondelete="SET NULL"), nullable=True, index=True)
    note: Mapped[str] = mapped_column(Text, nullable=False)
    status_tag: Mapped[str] = mapped_column(String(24), nullable=False, default="unassessed")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


class Scan(Base):
    __tablename__ = "scans"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    user_id: Mapped[str] = mapped_column(GUID, nullable=False, index=True)
    farm_id: Mapped[str | None] = mapped_column(Text, ForeignKey("farms.id", ondelete="SET NULL"), nullable=True, index=True)
    field_id: Mapped[str | None] = mapped_column(Text, ForeignKey("fields.id", ondelete="SET NULL"), nullable=True, index=True)
    method: Mapped[str] = mapped_column(String(20), nullable=False, default="single")
    file_names: Mapped[list[str]] = mapped_column(StringListType, nullable=False, default=list)
    storage_paths: Mapped[list[str]] = mapped_column(StringListType, nullable=False, default=list)
    total_size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    media_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    crop_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    growth_stage: Mapped[str | None] = mapped_column(Text, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending_backend")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)


class Report(Base):
    __tablename__ = "reports"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    user_id: Mapped[str] = mapped_column(GUID, nullable=False, index=True)
    scan_id: Mapped[str] = mapped_column(Text, ForeignKey("scans.id", ondelete="CASCADE"), nullable=False, index=True)
    farm_id: Mapped[str | None] = mapped_column(Text, ForeignKey("farms.id", ondelete="SET NULL"), nullable=True)
    field_id: Mapped[str | None] = mapped_column(Text, ForeignKey("fields.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending_backend")
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    assessment: Mapped[dict[str, Any] | None] = mapped_column(JSONDictType, nullable=True)
    confidence: Mapped[Decimal | None] = mapped_column(Numeric(5, 4), nullable=True)
    uncertainty: Mapped[dict[str, Any] | None] = mapped_column(JSONDictType, nullable=True)
    recommendations: Mapped[list[str]] = mapped_column(StringListType, nullable=False, default=list)
    pdf_storage_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)


class SoilRecord(Base):
    __tablename__ = "soil_records"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    user_id: Mapped[str] = mapped_column(GUID, nullable=False, index=True)
    farm_id: Mapped[str] = mapped_column(Text, ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True)
    field_id: Mapped[str | None] = mapped_column(Text, ForeignKey("fields.id", ondelete="SET NULL"), nullable=True, index=True)
    source_type: Mapped[str] = mapped_column(String(24), nullable=False, default="farmer_entered")
    soil_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    moisture_percent: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    ph: Mapped[Decimal | None] = mapped_column(Numeric(4, 2), nullable=True)
    nitrogen_kg_ha: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    phosphorus_kg_ha: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    potassium_kg_ha: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    organic_matter_percent: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    lab_report_file_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    lab_report_storage_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    sampled_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


# Suppress unused import warning for UUID (kept for schema documentation clarity)
_ = UUID
