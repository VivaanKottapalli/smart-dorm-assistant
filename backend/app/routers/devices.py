from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.config import settings
from app.dependencies import get_current_user, get_db
from app.exceptions import AppError
from app.models import User
from app.schemas import (
    DeviceCreate,
    DeviceCreated,
    DeviceKeyRotated,
    DevicePublic,
    DeviceUpdate,
    WebSocketTicket,
)
from app.security import create_websocket_ticket
from app.services.devices import (
    accessible_device,
    create_owned_device,
    delete_owned_device,
    device_public_payload,
    list_accessible_devices,
    rotate_owned_device_key,
    set_owned_device_enabled,
    update_manageable_device,
)
from app.services.websockets import connection_manager

router = APIRouter(prefix="/devices", tags=["Devices"])


@router.post(
    "",
    response_model=DeviceCreated,
    status_code=status.HTTP_201_CREATED,
    deprecated=True,
)
def create_device(
    data: DeviceCreate,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    device, raw_key = create_owned_device(db, user, data)
    response.headers["Cache-Control"] = "no-store"
    return {**DevicePublic.model_validate(device).model_dump(), "api_key": raw_key}


@router.get("", response_model=list[DevicePublic])
def list_devices(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return list_accessible_devices(db, user)


@router.get("/{device_id}", response_model=DevicePublic)
def get_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    device = accessible_device(db, user, device_id)
    return device_public_payload(db, user, device)


@router.post("/{device_id}/ws-ticket", response_model=WebSocketTicket)
def create_device_websocket_ticket(
    device_id: int,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    device = accessible_device(db, user, device_id)
    if not device.is_enabled:
        raise AppError(403, "DEVICE_DISABLED", "This device is disabled.")
    response.headers["Cache-Control"] = "no-store"
    return {
        "ticket": create_websocket_ticket(user.id, device.id),
        "expires_in_seconds": settings.websocket_ticket_seconds,
    }


@router.patch("/{device_id}", response_model=DevicePublic)
def update_device(
    device_id: int,
    data: DeviceUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    device = update_manageable_device(db, user, device_id, data)
    return device_public_payload(db, user, device)


@router.delete("/{device_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    delete_owned_device(db, user, device_id)
    await connection_manager.close_device(
        device_id,
        code=4404,
        reason="Device deleted",
        status="deleted",
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{device_id}/rotate-key",
    response_model=DeviceKeyRotated,
    deprecated=True,
)
def rotate_device_key(
    device_id: int,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    device, raw_key = rotate_owned_device_key(db, user, device_id)
    response.headers["Cache-Control"] = "no-store"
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
async def disable_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    device = set_owned_device_enabled(db, user, device_id, False)
    await connection_manager.close_device(
        device_id,
        code=4403,
        reason="Device disabled",
        status="disabled",
    )
    return device
