import time

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.dependencies import get_current_user, get_db
from app.exceptions import AppError
from app.firmware_types import FirmwareChannel, TERMINAL_UPDATE_STATES
from app.models import User
from app.schemas import (
    DeviceFirmwareReport,
    FirmwareReleasePublic,
    FirmwareStatusPublic,
    FirmwareUpdatePublic,
    FirmwareUpdateRequest,
    PendingFirmwareResponse,
)
from app.services.firmware import (
    compatible_releases,
    firmware_file_path,
    firmware_status,
    owned_device_update,
    pending_device_update,
    release_is_newer,
    release_payload,
    report_device_update,
    request_firmware_update,
    update_payload,
)
from app.services.devices import owned_device
from app.services.readings import authenticate_device
from app.services.websockets import connection_manager
from app.config import settings


router = APIRouter(tags=["Firmware"])
_last_device_check: dict[int, float] = {}


def _device_key(
    db: Session,
    x_device_api_key: str | None,
    x_device_key: str | None,
):
    return authenticate_device(db, x_device_api_key or x_device_key)


async def _broadcast_update(update) -> None:
    await connection_manager.broadcast_firmware_update(
        update.device_id,
        {
            "type": "firmware_update",
            "update": FirmwareUpdatePublic.model_validate(
                update_payload(update)
            ).model_dump(mode="json"),
        },
    )


@router.get(
    "/api/firmware/releases",
    response_model=list[FirmwareReleasePublic],
)
def list_firmware_releases(
    device_id: int = Query(...),
    channel: FirmwareChannel | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    device = owned_device(db, user, device_id)
    return [
        release_payload(release)
        for release in compatible_releases(db, device, channel=channel)
    ]


@router.get(
    "/api/devices/{device_id}/firmware-status",
    response_model=FirmwareStatusPublic,
)
def get_firmware_status(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return firmware_status(db, user, device_id)


@router.post(
    "/api/devices/{device_id}/firmware-update",
    response_model=FirmwareUpdatePublic,
)
async def initiate_firmware_update(
    device_id: int,
    data: FirmwareUpdateRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    update = request_firmware_update(db, user, device_id, data.release_id)
    await _broadcast_update(update)
    return update_payload(update)


@router.get(
    "/api/device/firmware/pending",
    response_model=PendingFirmwareResponse,
)
def get_pending_firmware(
    request: Request,
    x_device_api_key: str | None = Header(default=None, alias="X-Device-API-Key"),
    x_device_key: str | None = Header(default=None, alias="X-Device-Key"),
    db: Session = Depends(get_db),
):
    device = _device_key(db, x_device_api_key, x_device_key)
    if settings.environment != "test":
        now = time.monotonic()
        previous = _last_device_check.get(device.id)
        if (
            previous is not None
            and now - previous < settings.firmware_check_interval_seconds
        ):
            raise AppError(
                429,
                "FIRMWARE_CHECK_RATE_LIMITED",
                "Wait before checking for firmware again.",
                headers={
                    "Retry-After": str(settings.firmware_check_interval_seconds)
                },
            )
        _last_device_check[device.id] = now
    update = pending_device_update(db, device)
    if update is None:
        return {"update": None}
    if update.release.hardware_model != device.hardware_model:
        raise AppError(
            409,
            "FIRMWARE_INCOMPATIBLE",
            "The approved release is incompatible with this hardware.",
        )
    if not release_is_newer(update.release, device.firmware_version):
        raise AppError(
            409,
            "FIRMWARE_DOWNGRADE_BLOCKED",
            "The approved release is no longer newer than the installed version.",
        )
    download_url = str(
        request.url_for("download_firmware", update_id=update.id)
    )
    return {
        "update": {
            "update_id": update.id,
            "version": update.release.version,
            "release_notes": update.release.release_notes,
            "sha256": update.release.sha256,
            "file_size": update.release.file_size,
            "hardware_model": update.release.hardware_model,
            "minimum_current_version": update.release.minimum_current_version,
            "download_url": download_url,
        }
    }


@router.get(
    "/api/device/firmware/{update_id}/download",
    name="download_firmware",
)
def download_firmware(
    update_id: int,
    x_device_api_key: str | None = Header(default=None, alias="X-Device-API-Key"),
    x_device_key: str | None = Header(default=None, alias="X-Device-Key"),
    db: Session = Depends(get_db),
):
    device = _device_key(db, x_device_api_key, x_device_key)
    update = owned_device_update(db, device, update_id)
    if update.state in {state.value for state in TERMINAL_UPDATE_STATES}:
        raise AppError(
            409,
            "FIRMWARE_UPDATE_COMPLETE",
            "This firmware workflow is already complete.",
        )
    if update.release.hardware_model != device.hardware_model:
        raise AppError(
            409,
            "FIRMWARE_INCOMPATIBLE",
            "The release does not support this hardware.",
        )
    path = firmware_file_path(update.release)
    if update.release.file_size > settings.firmware_max_bytes:
        raise AppError(
            413,
            "FIRMWARE_TOO_LARGE",
            "The firmware file exceeds the configured limit.",
        )
    return FileResponse(
        path,
        media_type="application/octet-stream",
        filename=f"smart-dorm-{update.release.version}.bin",
        headers={
            "Cache-Control": "private, no-store",
            "X-Firmware-SHA256": update.release.sha256,
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post(
    "/api/device/firmware/{update_id}/status",
    response_model=FirmwareUpdatePublic,
)
async def update_firmware_status(
    update_id: int,
    report: DeviceFirmwareReport,
    x_device_api_key: str | None = Header(default=None, alias="X-Device-API-Key"),
    x_device_key: str | None = Header(default=None, alias="X-Device-Key"),
    db: Session = Depends(get_db),
):
    device = _device_key(db, x_device_api_key, x_device_key)
    update = report_device_update(db, device, update_id, report)
    await _broadcast_update(update)
    return update_payload(update)
