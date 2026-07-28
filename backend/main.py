from datetime import datetime, timedelta, timezone
import os

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Response, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

import auth, models, schemas
from auth import get_current_user, get_db
from database import engine
from security import generate_device_api_key, hash_device_api_key


app = FastAPI(title="Smart Dorm Assistant API")

environment = os.getenv("ENVIRONMENT", "development").lower()
configured_origins = [
    origin.strip()
    for origin in os.getenv("FRONTEND_ORIGINS", "").split(",")
    if origin.strip()
]
development_origins = [
    "http://localhost:5173", "http://localhost:5174",
    "http://127.0.0.1:5173", "http://127.0.0.1:5174",
]
allowed_origins = configured_origins or (
    development_origins if environment == "development" else []
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth.router)


@app.on_event("startup")
def startup() -> None:
    # Alembic is preferable in production. This keeps a new local/test DB usable.
    models.Base.metadata.create_all(bind=engine)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/")
def home():
    return {"message": "Smart Dorm Assistant backend is running"}


def owned_device(db: Session, user: models.User, device_id: int) -> models.Device:
    device = db.get(models.Device, device_id)
    if device is None:
        raise HTTPException(404, "Device not found")
    if device.owner_id != user.id:
        raise HTTPException(403, "You do not have access to this device")
    return device


@app.post("/devices", response_model=schemas.DeviceCreated, status_code=201)
def create_device(data: schemas.DeviceCreate, db: Session = Depends(get_db),
                  user: models.User = Depends(get_current_user)):
    raw_key = generate_device_api_key()
    device = models.Device(
        name=data.name, location=data.location, device_type=data.device_type,
        api_key_hash=hash_device_api_key(raw_key),
        api_key_prefix=raw_key[:12],
        owner_id=user.id,
    )
    db.add(device)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Device could not be created due to a conflict")
    db.refresh(device)
    return {**schemas.DevicePublic.model_validate(device).model_dump(), "api_key": raw_key}


@app.get("/devices", response_model=list[schemas.DevicePublic])
def list_devices(db: Session = Depends(get_db),
                 user: models.User = Depends(get_current_user)):
    return db.query(models.Device).filter(
        models.Device.owner_id == user.id
    ).order_by(models.Device.created_at.asc()).all()


@app.get("/devices/{device_id}", response_model=schemas.DevicePublic)
def get_device(device_id: int, db: Session = Depends(get_db),
               user: models.User = Depends(get_current_user)):
    return owned_device(db, user, device_id)


@app.patch("/devices/{device_id}", response_model=schemas.DevicePublic)
def update_device(device_id: int, data: schemas.DeviceUpdate,
                  db: Session = Depends(get_db),
                  user: models.User = Depends(get_current_user)):
    device = owned_device(db, user, device_id)
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(device, field, value)
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(500, "The device could not be updated")
    db.refresh(device)
    return device


@app.post("/devices/{device_id}/rotate-key", response_model=schemas.DeviceKeyRotated)
def rotate_device_key(device_id: int, db: Session = Depends(get_db),
                      user: models.User = Depends(get_current_user)):
    device = owned_device(db, user, device_id)
    raw_key = generate_device_api_key()
    device.api_key_hash = hash_device_api_key(raw_key)
    device.api_key_prefix = raw_key[:12]
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(500, "The device key could not be rotated")
    return {
        "id": device.id,
        "name": device.name,
        "api_key": raw_key,
        "api_key_prefix": device.api_key_prefix,
    }


def set_device_enabled(device_id: int, enabled: bool, db: Session,
                       user: models.User) -> models.Device:
    device = owned_device(db, user, device_id)
    device.is_enabled = enabled
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(500, "The device state could not be updated")
    db.refresh(device)
    return device


@app.post("/devices/{device_id}/enable", response_model=schemas.DevicePublic)
def enable_device(device_id: int, db: Session = Depends(get_db),
                  user: models.User = Depends(get_current_user)):
    return set_device_enabled(device_id, True, db, user)


@app.post("/devices/{device_id}/disable", response_model=schemas.DevicePublic)
def disable_device(device_id: int, db: Session = Depends(get_db),
                   user: models.User = Depends(get_current_user)):
    return set_device_enabled(device_id, False, db, user)


@app.delete("/devices/{device_id}", status_code=204)
def delete_device(device_id: int, db: Session = Depends(get_db),
    user: models.User = Depends(get_current_user)):
    device = owned_device(db, user, device_id)
    db.delete(device)
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(500, "The device could not be deleted")
    return Response(status_code=204)


@app.post("/ingest", response_model=schemas.SensorReadingPublic, status_code=201)
@app.post("/devices/readings", response_model=schemas.SensorReadingPublic, status_code=201)
@app.post("/api/device/readings", response_model=schemas.SensorReadingPublic, status_code=201)
@app.post("/sensor-data", response_model=schemas.SensorReadingPublic, status_code=201,
          include_in_schema=False)
def ingest(data: schemas.SensorData,
           x_device_api_key: str | None = Header(default=None, alias="X-Device-API-Key"),
           x_device_key: str | None = Header(default=None, alias="X-Device-Key"),
           db: Session = Depends(get_db)):
    supplied_key = x_device_api_key or x_device_key
    if not supplied_key:
        raise HTTPException(401, "Missing X-Device-API-Key header")
    key_hash = hash_device_api_key(supplied_key)
    devices = db.query(models.Device).filter(models.Device.api_key_hash == key_hash).limit(2).all()
    if len(devices) != 1:
        raise HTTPException(401, "Invalid device API key")
    device = devices[0]
    if not device.is_enabled:
        raise HTTPException(403, "Device ingestion is disabled")
    now = datetime.now(timezone.utc)
    reading = models.SensorReading(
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
        raise HTTPException(500, "The reading could not be stored")
    db.refresh(reading)
    return reading


def readings_query(db: Session, device_id: int):
    return db.query(models.SensorReading).filter(
        models.SensorReading.device_id == device_id
    )


@app.get("/devices/{device_id}/readings/latest", response_model=schemas.SensorReadingPublic | None)
@app.get("/devices/{device_id}/latest", response_model=schemas.SensorReadingPublic | None)
def latest(device_id: int, db: Session = Depends(get_db),
           user: models.User = Depends(get_current_user)):
    owned_device(db, user, device_id)
    return readings_query(db, device_id).order_by(
        models.SensorReading.timestamp.desc()
    ).first()


@app.get("/devices/{device_id}/readings", response_model=list[schemas.SensorReadingPublic])
def readings(device_id: int, limit: int = Query(100, ge=1, le=500),
             db: Session = Depends(get_db),
             user: models.User = Depends(get_current_user)):
    owned_device(db, user, device_id)
    return readings_query(db, device_id).order_by(
        models.SensorReading.timestamp.desc()
    ).limit(limit).all()


def stats_payload(db: Session, device_id: int):
    row = db.query(
        func.count(models.SensorReading.id),
        func.avg(models.SensorReading.temperature), func.min(models.SensorReading.temperature), func.max(models.SensorReading.temperature),
        func.avg(models.SensorReading.humidity), func.min(models.SensorReading.humidity), func.max(models.SensorReading.humidity),
        func.avg(models.SensorReading.light), func.min(models.SensorReading.light), func.max(models.SensorReading.light),
        func.avg(models.SensorReading.noise), func.min(models.SensorReading.noise), func.max(models.SensorReading.noise),
    ).filter(models.SensorReading.device_id == device_id).one()
    def metric(offset):
        return {"avg": row[offset], "min": row[offset + 1], "max": row[offset + 2]}
    return {"count": row[0], "temperature": metric(1), "humidity": metric(4),
            "light": metric(7), "noise": metric(10)}


@app.get("/devices/{device_id}/stats", response_model=schemas.ReadingStats)
def stats(device_id: int, db: Session = Depends(get_db),
          user: models.User = Depends(get_current_user)):
    owned_device(db, user, device_id)
    return stats_payload(db, device_id)


RANGES = {"1h": timedelta(hours=1), "24h": timedelta(hours=24),
          "7d": timedelta(days=7), "30d": timedelta(days=30)}


@app.get("/devices/{device_id}/history", response_model=list[schemas.SensorReadingPublic])
def history(device_id: int, range: str = Query("24h"),
            limit: int = Query(500, ge=1, le=1000),
            db: Session = Depends(get_db),
            user: models.User = Depends(get_current_user)):
    owned_device(db, user, device_id)
    if range not in RANGES:
        raise HTTPException(422, f"range must be one of: {', '.join(RANGES)}")
    since = datetime.now(timezone.utc) - RANGES[range]
    rows = readings_query(db, device_id).filter(
        models.SensorReading.timestamp >= since
    ).order_by(models.SensorReading.timestamp.desc()).limit(limit).all()
    return list(reversed(rows))
