from datetime import datetime
import logging
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, status
from sqlalchemy.orm import Session

from app.dependencies import get_current_user, get_db
from app.exceptions import AppError
from app.models import User
from app.schemas import (
    IngestAccepted,
    ReadingStats,
    ReadingSummary,
    SensorData,
    SensorReadingPublic,
)
from app.services.readings import (
    HISTORY_RANGES,
    authenticate_device,
    ingest_reading,
    latest_reading,
    list_readings,
    reading_summary,
)
from app.services.websockets import (
    connection_manager,
    online_status_message,
    sensor_reading_message,
)
from app.utils.datetime import utc_now


router = APIRouter(tags=["Readings"])
logger = logging.getLogger("smart_dorm.ingestion")


@router.post("/ingest", response_model=IngestAccepted, status_code=status.HTTP_201_CREATED)
@router.post("/devices/readings", response_model=IngestAccepted, status_code=status.HTTP_201_CREATED)
@router.post("/api/device/readings", response_model=IngestAccepted, status_code=status.HTTP_201_CREATED)
@router.post(
    "/sensor-data",
    response_model=IngestAccepted,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
async def ingest(
    data: SensorData,
    x_device_api_key: str | None = Header(default=None, alias="X-Device-API-Key"),
    x_device_key: str | None = Header(default=None, alias="X-Device-Key"),
    db: Session = Depends(get_db),
):
    device = authenticate_device(db, x_device_api_key or x_device_key)
    reading = ingest_reading(db, device, data)
    try:
        await connection_manager.broadcast_reading(
            device.id,
            sensor_reading_message(reading, device),
        )
        await connection_manager.broadcast_device_status(
            device.id,
            online_status_message(device),
        )
    except Exception:
        logger.exception(
            "reading_broadcast_failed device_id=%s reading_id=%s",
            device.id,
            reading.id,
        )
    return {
        "status": "accepted",
        "reading_id": reading.id,
        "device_id": reading.device_id,
        "timestamp": reading.timestamp,
    }


@router.get(
    "/devices/{device_id}/readings",
    response_model=list[SensorReadingPublic],
)
def readings(
    device_id: int,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    from_time: datetime | None = Query(default=None, alias="from"),
    to_time: datetime | None = Query(default=None, alias="to"),
    order: Literal["asc", "desc"] = Query("desc"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return list_readings(
        db,
        user,
        device_id,
        limit=limit,
        offset=offset,
        from_time=from_time,
        to_time=to_time,
        order=order,
    )


@router.get(
    "/devices/{device_id}/readings/latest",
    response_model=SensorReadingPublic | None,
)
@router.get(
    "/devices/{device_id}/latest",
    response_model=SensorReadingPublic | None,
)
def latest(
    device_id: int,
    from_time: datetime | None = Query(default=None, alias="from"),
    to_time: datetime | None = Query(default=None, alias="to"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return latest_reading(db, user, device_id, from_time, to_time)


@router.get(
    "/devices/{device_id}/readings/summary",
    response_model=ReadingSummary,
)
def summary(
    device_id: int,
    from_time: datetime | None = Query(default=None, alias="from"),
    to_time: datetime | None = Query(default=None, alias="to"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return reading_summary(db, user, device_id, from_time, to_time)


@router.get("/devices/{device_id}/stats", response_model=ReadingStats)
def stats(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    result = reading_summary(db, user, device_id, None, None)

    def legacy(metric: dict) -> dict:
        return {
            "avg": metric["average"],
            "min": metric["minimum"],
            "max": metric["maximum"],
        }

    return {
        "count": result["count"],
        "temperature": legacy(result["temperature"]),
        "humidity": legacy(result["humidity"]),
        "light": legacy(result["light"]),
        "noise": legacy(result["noise"]),
    }


@router.get(
    "/devices/{device_id}/history",
    response_model=list[SensorReadingPublic],
)
def history(
    device_id: int,
    range: str = Query("24h"),
    limit: int = Query(500, ge=1, le=1000),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if range not in HISTORY_RANGES:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            f"range must be one of: {', '.join(HISTORY_RANGES)}",
        )
    return list_readings(
        db,
        user,
        device_id,
        limit=limit,
        offset=0,
        from_time=utc_now() - HISTORY_RANGES[range],
        to_time=None,
        order="asc",
    )
