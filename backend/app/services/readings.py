import logging
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Literal

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Query, Session

from app.exceptions import AppError
from app.models import Device, SensorReading, User
from app.schemas import SensorData
from app.security import hash_device_api_key
from app.services.devices import accessible_device
from app.utils.datetime import utc_now

logger = logging.getLogger("smart_dorm.ingestion")
HISTORY_RANGES = {
    "1h": timedelta(hours=1),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
    "30d": timedelta(days=30),
}
EARLIEST_TRUSTED_CAPTURE = datetime(2020, 1, 1, tzinfo=timezone.utc)
MAX_CAPTURE_CLOCK_SKEW = timedelta(minutes=5)
MODERN_DEVICE_KEY_PATTERN = re.compile(r"^sda_[A-Za-z0-9_-]{12,92}$")
# Devices provisioned before the one-time ``sda_`` key rollout used a
# token_urlsafe value without a prefix. Keep those already-hashed credentials
# usable during the v1 transition; newly issued and rotated keys remain modern.
LEGACY_DEVICE_KEY_PATTERN = re.compile(r"^[A-Za-z0-9_-]{32,128}$")


@dataclass(frozen=True)
class IngestionResult:
    reading: SensorReading
    created: bool
    onboarding_connected: bool = False


def authenticate_device(db: Session, supplied_key: str | None) -> Device:
    if not supplied_key:
        logger.warning("invalid_device_ingestion reason=missing_key")
        raise AppError(401, "INVALID_DEVICE_CREDENTIALS", "Invalid device credentials.")
    key_pattern = (
        MODERN_DEVICE_KEY_PATTERN
        if supplied_key.startswith("sda_")
        else LEGACY_DEVICE_KEY_PATTERN
    )
    if not key_pattern.fullmatch(supplied_key):
        logger.warning("invalid_device_ingestion reason=invalid_key_format")
        raise AppError(401, "INVALID_DEVICE_CREDENTIALS", "Invalid device credentials.")
    key_hash = hash_device_api_key(supplied_key)
    device = db.query(Device).filter(Device.api_key_hash == key_hash).one_or_none()
    if device is None:
        logger.warning("invalid_device_ingestion reason=invalid_key")
        raise AppError(401, "INVALID_DEVICE_CREDENTIALS", "Invalid device credentials.")
    if not device.is_enabled:
        raise AppError(403, "DEVICE_DISABLED", "Device ingestion is disabled.")
    return device


def _utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _reading_timestamp(data: SensorData, now: datetime) -> datetime:
    if not data.time_trusted:
        return now
    captured_at = _utc(data.captured_at)
    if captured_at < EARLIEST_TRUSTED_CAPTURE:
        raise AppError(
            422,
            "INVALID_CAPTURE_TIMESTAMP",
            "Trusted capture timestamps must be from 2020 or later.",
        )
    if captured_at > now + MAX_CAPTURE_CLOCK_SKEW:
        raise AppError(
            422,
            "INVALID_CAPTURE_TIMESTAMP",
            "Capture timestamps cannot be in the future.",
        )
    return captured_at


def _update_device_telemetry(device: Device, data: SensorData, now: datetime) -> None:
    device.last_seen = now
    device.last_upload_success_at = now
    device.wifi_rssi = data.wifi_rssi
    device.uptime_seconds = data.uptime_seconds
    if data.firmware_version is not None:
        device.firmware_version = data.firmware_version
    if data.buffered_reading_count is not None:
        device.buffered_reading_count = data.buffered_reading_count
        if data.oldest_buffered_at is None:
            device.oldest_buffered_at = None
    if data.oldest_buffered_at is not None:
        oldest = _utc(data.oldest_buffered_at)
        device.oldest_buffered_at = oldest if oldest <= now else None
    elif data.buffered_reading_count == 0:
        device.oldest_buffered_at = None
    if data.oldest_buffered_age_seconds is not None:
        device.oldest_buffered_age_seconds = data.oldest_buffered_age_seconds
    elif data.buffered_reading_count == 0:
        device.oldest_buffered_age_seconds = None
    if data.dropped_reading_count is not None:
        device.dropped_reading_count = data.dropped_reading_count
    if data.retry_state is not None:
        device.retry_state = data.retry_state


def ingest_reading(db: Session, device: Device, data: SensorData) -> IngestionResult:
    now = utc_now()
    if data.event_id is not None:
        existing = (
            db.query(SensorReading)
            .filter(
                SensorReading.device_id == device.id,
                SensorReading.event_id == data.event_id,
            )
            .one_or_none()
        )
        if existing is not None:
            _update_device_telemetry(device, data, now)
            db.commit()
            return IngestionResult(existing, False)

    reading = SensorReading(
        **data.model_dump(
            include={
                "temperature",
                "humidity",
                "light",
                "noise",
                "wifi_rssi",
                "uptime_seconds",
                "event_id",
                "device_sequence",
                "captured_at",
                "time_trusted",
                "schema_version",
                "retry_count",
            }
        ),
        device_id=device.id,
        timestamp=_reading_timestamp(data, now),
    )
    _update_device_telemetry(device, data, now)
    db.add(reading)
    from app.services.onboarding import mark_first_reading_connected

    onboarding_connected = mark_first_reading_connected(
        db,
        device,
        received_at=now,
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if data.event_id is not None:
            existing = (
                db.query(SensorReading)
                .filter(
                    SensorReading.device_id == device.id,
                    SensorReading.event_id == data.event_id,
                )
                .one_or_none()
            )
            if existing is not None:
                return IngestionResult(existing, False)
        raise
    except SQLAlchemyError:
        db.rollback()
        raise
    db.refresh(reading)
    logger.debug("device_ingestion_succeeded device_id=%s", device.id)
    return IngestionResult(reading, True, onboarding_connected)


def _validate_range(from_time: datetime | None, to_time: datetime | None) -> None:
    if from_time is not None and to_time is not None and from_time > to_time:
        raise AppError(
            400,
            "INVALID_TIME_RANGE",
            "The 'from' timestamp must be before the 'to' timestamp.",
        )


def readings_query(
    db: Session,
    device_id: int,
    from_time: datetime | None = None,
    to_time: datetime | None = None,
) -> Query:
    _validate_range(from_time, to_time)
    query = db.query(SensorReading).filter(SensorReading.device_id == device_id)
    if from_time is not None:
        query = query.filter(SensorReading.timestamp >= from_time)
    if to_time is not None:
        query = query.filter(SensorReading.timestamp <= to_time)
    return query


def list_readings(
    db: Session,
    user: User,
    device_id: int,
    *,
    limit: int,
    offset: int,
    from_time: datetime | None,
    to_time: datetime | None,
    order: Literal["asc", "desc"],
) -> list[SensorReading]:
    accessible_device(db, user, device_id)
    query = readings_query(db, device_id, from_time, to_time)
    ordering = (
        SensorReading.timestamp.asc()
        if order == "asc"
        else SensorReading.timestamp.desc()
    )
    tie_breaker = SensorReading.id.asc() if order == "asc" else SensorReading.id.desc()
    return query.order_by(ordering, tie_breaker).offset(offset).limit(limit).all()


def latest_reading(
    db: Session,
    user: User,
    device_id: int,
    from_time: datetime | None = None,
    to_time: datetime | None = None,
) -> SensorReading | None:
    accessible_device(db, user, device_id)
    return (
        readings_query(db, device_id, from_time, to_time)
        .order_by(SensorReading.timestamp.desc(), SensorReading.id.desc())
        .first()
    )


def reading_summary(
    db: Session,
    user: User,
    device_id: int,
    from_time: datetime | None,
    to_time: datetime | None,
) -> dict:
    accessible_device(db, user, device_id)
    query = readings_query(db, device_id, from_time, to_time)
    row = query.with_entities(
        func.count(SensorReading.id),
        func.avg(SensorReading.temperature),
        func.min(SensorReading.temperature),
        func.max(SensorReading.temperature),
        func.avg(SensorReading.humidity),
        func.min(SensorReading.humidity),
        func.max(SensorReading.humidity),
        func.avg(SensorReading.light),
        func.min(SensorReading.light),
        func.max(SensorReading.light),
        func.avg(SensorReading.noise),
        func.min(SensorReading.noise),
        func.max(SensorReading.noise),
    ).one()

    def metric(offset: int) -> dict:
        return {
            "average": row[offset],
            "minimum": row[offset + 1],
            "maximum": row[offset + 2],
        }

    latest = (
        query.order_by(SensorReading.timestamp.desc(), SensorReading.id.desc()).first()
    )
    return {
        "latest": latest,
        "temperature": metric(1),
        "humidity": metric(4),
        "light": metric(7),
        "noise": metric(10),
        "count": row[0],
        "requested_from": from_time,
        "requested_to": to_time,
    }
