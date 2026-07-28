from datetime import datetime, timedelta
import logging
from typing import Literal

from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Query, Session

from app.exceptions import AppError
from app.models import Device, SensorReading, User
from app.schemas import SensorData
from app.security import hash_device_api_key
from app.services.devices import owned_device
from app.utils.datetime import utc_now


logger = logging.getLogger("smart_dorm.ingestion")
HISTORY_RANGES = {
    "1h": timedelta(hours=1),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
    "30d": timedelta(days=30),
}


def authenticate_device(db: Session, supplied_key: str | None) -> Device:
    if not supplied_key:
        logger.warning("invalid_device_ingestion reason=missing_key")
        raise AppError(401, "INVALID_DEVICE_CREDENTIALS", "Invalid device credentials.")
    key_hash = hash_device_api_key(supplied_key)
    device = db.query(Device).filter(Device.api_key_hash == key_hash).one_or_none()
    if device is None:
        logger.warning("invalid_device_ingestion reason=invalid_key")
        raise AppError(401, "INVALID_DEVICE_CREDENTIALS", "Invalid device credentials.")
    if not device.is_enabled:
        raise AppError(403, "DEVICE_DISABLED", "Device ingestion is disabled.")
    return device


def ingest_reading(db: Session, device: Device, data: SensorData) -> SensorReading:
    now = utc_now()
    reading = SensorReading(
        **data.model_dump(exclude={"firmware_version"}),
        device_id=device.id,
        timestamp=now,
    )
    device.last_seen = now
    device.wifi_rssi = data.wifi_rssi
    device.uptime_seconds = data.uptime_seconds
    if data.firmware_version is not None:
        device.firmware_version = data.firmware_version
    db.add(reading)
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise
    db.refresh(reading)
    logger.debug("device_ingestion_succeeded device_id=%s", device.id)
    return reading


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
    owned_device(db, user, device_id)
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
    owned_device(db, user, device_id)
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
    owned_device(db, user, device_id)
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
