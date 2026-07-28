from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.exceptions import AppError
from app.models import Device, User
from app.schemas import DeviceCreate, DeviceUpdate
from app.security import (
    device_api_key_prefix,
    generate_device_api_key,
    hash_device_api_key,
)


def owned_device(db: Session, user: User, device_id: int) -> Device:
    device = db.get(Device, device_id)
    if device is None:
        raise AppError(404, "DEVICE_NOT_FOUND", "The requested device could not be found.")
    if device.owner_id != user.id:
        raise AppError(403, "DEVICE_FORBIDDEN", "You do not have access to this device.")
    return device


def list_owned_devices(db: Session, user: User) -> list[Device]:
    return (
        db.query(Device)
        .filter(Device.owner_id == user.id)
        .order_by(Device.created_at.asc(), Device.id.asc())
        .all()
    )


def create_owned_device(db: Session, user: User, data: DeviceCreate) -> tuple[Device, str]:
    raw_key = generate_device_api_key()
    device = Device(
        name=data.name,
        location=data.location,
        device_type=data.device_type,
        api_key_hash=hash_device_api_key(raw_key),
        api_key_prefix=device_api_key_prefix(raw_key),
        owner_id=user.id,
    )
    db.add(device)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "DEVICE_CONFLICT", "The device could not be created.")
    except SQLAlchemyError:
        db.rollback()
        raise
    db.refresh(device)
    # Imported lazily to avoid coupling the device ownership service to the
    # alert evaluator during module initialization.
    from app.services.alerts import ensure_alert_preferences

    ensure_alert_preferences(db, device)
    return device, raw_key


def update_owned_device(
    db: Session,
    user: User,
    device_id: int,
    data: DeviceUpdate,
) -> Device:
    device = owned_device(db, user, device_id)
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(device, field, value)
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise
    db.refresh(device)
    return device


def delete_owned_device(db: Session, user: User, device_id: int) -> None:
    device = owned_device(db, user, device_id)
    db.delete(device)
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise


def rotate_owned_device_key(
    db: Session,
    user: User,
    device_id: int,
) -> tuple[Device, str]:
    device = owned_device(db, user, device_id)
    raw_key = generate_device_api_key()
    device.api_key_hash = hash_device_api_key(raw_key)
    device.api_key_prefix = device_api_key_prefix(raw_key)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "KEY_ROTATION_CONFLICT", "The device key could not be rotated.")
    except SQLAlchemyError:
        db.rollback()
        raise
    db.refresh(device)
    return device, raw_key


def set_owned_device_enabled(
    db: Session,
    user: User,
    device_id: int,
    enabled: bool,
) -> Device:
    device = owned_device(db, user, device_id)
    device.is_enabled = enabled
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise
    db.refresh(device)
    return device
