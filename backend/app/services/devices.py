from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.exceptions import AppError
from app.models import Device, DeviceMembership, User
from app.schemas import DeviceCreate, DeviceUpdate
from app.security import (
    device_api_key_prefix,
    generate_device_api_key,
    hash_device_api_key,
)

ACCESS_ROLES = {"owner", "manager", "viewer"}


def device_access_role(
    db: Session,
    user: User,
    device: Device,
) -> str | None:
    if device.owner_id == user.id:
        return "owner"
    membership = (
        db.query(DeviceMembership)
        .filter(
            DeviceMembership.device_id == device.id,
            DeviceMembership.user_id == user.id,
        )
        .one_or_none()
    )
    return membership.role if membership is not None else None


def accessible_device(
    db: Session,
    user: User,
    device_id: int,
    *,
    roles: set[str] | None = None,
) -> Device:
    device = db.get(Device, device_id)
    if device is None:
        raise AppError(404, "DEVICE_NOT_FOUND", "The requested device could not be found.")
    role = device_access_role(db, user, device)
    if role is None:
        raise AppError(403, "DEVICE_FORBIDDEN", "You do not have access to this device.")
    if roles is not None and role not in roles:
        raise AppError(
            403,
            "DEVICE_ROLE_FORBIDDEN",
            "Your sharing role does not permit this action.",
        )
    return device


def manageable_device(db: Session, user: User, device_id: int) -> Device:
    return accessible_device(db, user, device_id, roles={"owner", "manager"})


def accessible_device_ids(
    db: Session,
    user: User,
    *,
    roles: set[str] | None = None,
):
    membership_query = db.query(DeviceMembership.device_id).filter(
        DeviceMembership.user_id == user.id
    )
    if roles is not None:
        shared_roles = roles - {"owner"}
        if not shared_roles:
            membership_query = membership_query.filter(False)
        else:
            membership_query = membership_query.filter(
                DeviceMembership.role.in_(shared_roles)
            )
    query = db.query(Device.id).filter(
        or_(
            Device.owner_id == user.id
            if roles is None or "owner" in roles
            else False,
            Device.id.in_(membership_query),
        )
    )
    return query


def device_public_payload(db: Session, user: User, device: Device) -> dict:
    return {
        "id": device.id,
        "name": device.name,
        "location": device.location,
        "device_type": device.device_type,
        "firmware_version": device.firmware_version,
        "api_key_prefix": device.api_key_prefix if device.owner_id == user.id else None,
        "description": device.description,
        "hardware_id": device.hardware_id,
        "access_role": device_access_role(db, user, device),
        "is_enabled": device.is_enabled,
        "status": device.status,
        "owner_id": device.owner_id,
        "last_seen": device.last_seen,
        "wifi_rssi": device.wifi_rssi,
        "uptime_seconds": device.uptime_seconds,
        "hardware_model": device.hardware_model,
        "expected_reporting_interval_seconds": (
            device.expected_reporting_interval_seconds
        ),
        "online_threshold_seconds": device.online_threshold_seconds,
        "buffered_reading_count": device.buffered_reading_count,
        "oldest_buffered_at": device.oldest_buffered_at,
        "oldest_buffered_age_seconds": device.oldest_buffered_age_seconds,
        "dropped_reading_count": device.dropped_reading_count,
        "last_upload_success_at": device.last_upload_success_at,
        "retry_state": device.retry_state,
        "created_at": device.created_at,
        "updated_at": device.updated_at,
    }


def owned_device(db: Session, user: User, device_id: int) -> Device:
    return accessible_device(db, user, device_id, roles={"owner"})


def list_owned_devices(db: Session, user: User) -> list[Device]:
    return (
        db.query(Device)
        .filter(Device.owner_id == user.id)
        .order_by(Device.created_at.asc(), Device.id.asc())
        .all()
    )


def list_accessible_devices(db: Session, user: User) -> list[dict]:
    devices = (
        db.query(Device)
        .outerjoin(
            DeviceMembership,
            DeviceMembership.device_id == Device.id,
        )
        .filter(
            or_(
                Device.owner_id == user.id,
                DeviceMembership.user_id == user.id,
            )
        )
        .order_by(Device.created_at.asc(), Device.id.asc())
        .distinct()
        .all()
    )
    return [device_public_payload(db, user, device) for device in devices]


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
        # Keep the one-time key recoverable by committing the device and its
        # default alert rules as one transaction.
        db.flush()
        from app.services.alerts import ensure_alert_preferences

        ensure_alert_preferences(db, device, commit=False)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "DEVICE_CONFLICT", "The device could not be created.")
    except SQLAlchemyError:
        db.rollback()
        raise
    db.refresh(device)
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


def update_manageable_device(
    db: Session,
    user: User,
    device_id: int,
    data: DeviceUpdate,
) -> Device:
    device = manageable_device(db, user, device_id)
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
