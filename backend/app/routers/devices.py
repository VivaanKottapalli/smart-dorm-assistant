from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.dependencies import get_current_user, get_db
from app.models import User
from app.schemas import (
    DeviceCreate,
    DeviceCreated,
    DeviceKeyRotated,
    DevicePublic,
    DeviceUpdate,
)
from app.services.devices import (
    create_owned_device,
    delete_owned_device,
    list_owned_devices,
    owned_device,
    rotate_owned_device_key,
    set_owned_device_enabled,
    update_owned_device,
)


router = APIRouter(prefix="/devices", tags=["Devices"])


@router.post("", response_model=DeviceCreated, status_code=status.HTTP_201_CREATED)
def create_device(
    data: DeviceCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    device, raw_key = create_owned_device(db, user, data)
    return {**DevicePublic.model_validate(device).model_dump(), "api_key": raw_key}


@router.get("", response_model=list[DevicePublic])
def list_devices(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return list_owned_devices(db, user)


@router.get("/{device_id}", response_model=DevicePublic)
def get_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return owned_device(db, user, device_id)


@router.patch("/{device_id}", response_model=DevicePublic)
def update_device(
    device_id: int,
    data: DeviceUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return update_owned_device(db, user, device_id, data)


@router.delete("/{device_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    delete_owned_device(db, user, device_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{device_id}/rotate-key", response_model=DeviceKeyRotated)
def rotate_device_key(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    device, raw_key = rotate_owned_device_key(db, user, device_id)
    return {
        "id": device.id,
        "name": device.name,
        "api_key": raw_key,
        "api_key_prefix": device.api_key_prefix,
    }


@router.post("/{device_id}/enable", response_model=DevicePublic)
def enable_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return set_owned_device_enabled(db, user, device_id, True)


@router.post("/{device_id}/disable", response_model=DevicePublic)
def disable_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return set_owned_device_enabled(db, user, device_id, False)
