import re
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.exceptions import AppError
from app.firmware_types import (
    ALLOWED_UPDATE_TRANSITIONS,
    TERMINAL_UPDATE_STATES,
    FirmwareChannel,
    FirmwareUpdateState,
)
from app.models import Device, FirmwareRelease, FirmwareUpdate, User
from app.schemas import DeviceFirmwareReport
from app.services.devices import owned_device
from app.utils.datetime import utc_now

SEMVER_PATTERN = re.compile(
    r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)"
    r"(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$"
)
SAFE_HARDWARE_PATTERN = re.compile(r"^[a-z0-9][a-z0-9._-]{1,63}$")
SAFE_FILE_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{1,179}\.bin$")


@dataclass(frozen=True, order=True)
class SemanticVersion:
    major: int
    minor: int
    patch: int
    # Stable releases sort after pre-releases of the same numeric version.
    stable: int
    prerelease: tuple[tuple[int, int | str], ...]


def parse_semver(value: str) -> SemanticVersion:
    match = SEMVER_PATTERN.fullmatch(value.strip())
    if not match:
        raise ValueError("Version must use semantic versioning such as 1.2.0.")
    prerelease_parts = (
        tuple((match.group(4) or "").split(".")) if match.group(4) else ()
    )
    if any(
        part.isdigit() and len(part) > 1 and part.startswith("0")
        for part in prerelease_parts
    ):
        raise ValueError("Numeric pre-release identifiers cannot have leading zeros.")
    prerelease = tuple(
        (0, int(part)) if part.isdigit() else (1, part)
        for part in prerelease_parts
    )
    return SemanticVersion(
        int(match.group(1)),
        int(match.group(2)),
        int(match.group(3)),
        1 if not prerelease else 0,
        prerelease,
    )


def _compatible_with_current(
    release: FirmwareRelease,
    current_version: str | None,
) -> bool:
    if release.minimum_current_version is None:
        return True
    if current_version is None:
        return False
    try:
        return parse_semver(current_version) >= parse_semver(
            release.minimum_current_version
        )
    except ValueError:
        return False


def release_is_newer(release: FirmwareRelease, current_version: str | None) -> bool:
    if current_version is None:
        return True
    try:
        return parse_semver(release.version) > parse_semver(current_version)
    except ValueError:
        return False


def compatible_releases(
    db: Session,
    device: Device,
    *,
    channel: FirmwareChannel | None = None,
) -> list[FirmwareRelease]:
    query = db.query(FirmwareRelease).filter(
        FirmwareRelease.enabled.is_(True),
        FirmwareRelease.hardware_model == device.hardware_model,
    )
    if channel is not None:
        query = query.filter(FirmwareRelease.channel == channel.value)
    releases = [
        release
        for release in query.all()
        if _compatible_with_current(release, device.firmware_version)
    ]
    return sorted(releases, key=lambda item: parse_semver(item.version), reverse=True)


def latest_compatible_release(
    db: Session,
    device: Device,
) -> FirmwareRelease | None:
    releases = compatible_releases(db, device, channel=FirmwareChannel.STABLE)
    if not releases:
        releases = compatible_releases(db, device)
    return releases[0] if releases else None


def compatible_update_available(db: Session, device: Device) -> bool:
    release = latest_compatible_release(db, device)
    return bool(release and release_is_newer(release, device.firmware_version))


def release_payload(release: FirmwareRelease | None) -> dict | None:
    if release is None:
        return None
    return {
        "id": release.id,
        "version": release.version,
        "release_notes": release.release_notes,
        "sha256": release.sha256,
        "file_size": release.file_size,
        "hardware_model": release.hardware_model,
        "minimum_current_version": release.minimum_current_version,
        "channel": release.channel,
        "enabled": release.enabled,
        "created_at": release.created_at,
    }


def update_payload(update: FirmwareUpdate | None) -> dict | None:
    if update is None:
        return None
    return {
        "id": update.id,
        "device_id": update.device_id,
        "release": release_payload(update.release),
        "state": update.state,
        "progress_percent": update.progress_percent,
        "failure_code": update.failure_code,
        "status_message": update.status_message,
        "installed_version": update.installed_version,
        "requested_at": update.requested_at,
        "started_at": update.started_at,
        "completed_at": update.completed_at,
        "last_reported_at": update.last_reported_at,
    }


def active_or_latest_update(
    db: Session,
    device_id: int,
) -> FirmwareUpdate | None:
    return (
        db.query(FirmwareUpdate)
        .filter(FirmwareUpdate.device_id == device_id)
        .order_by(FirmwareUpdate.created_at.desc(), FirmwareUpdate.id.desc())
        .first()
    )


def firmware_status(db: Session, user: User, device_id: int) -> dict:
    device = owned_device(db, user, device_id)
    latest = latest_compatible_release(db, device)
    update = active_or_latest_update(db, device.id)
    return {
        "device_id": device.id,
        "hardware_model": device.hardware_model,
        "installed_version": device.firmware_version,
        "latest_release": release_payload(latest),
        "update_available": bool(
            latest and release_is_newer(latest, device.firmware_version)
        ),
        "update": update_payload(update),
    }


def request_firmware_update(
    db: Session,
    user: User,
    device_id: int,
    release_id: int,
) -> FirmwareUpdate:
    device = owned_device(db, user, device_id)
    if not device.is_enabled:
        raise AppError(403, "DEVICE_DISABLED", "This device is disabled.")
    release = db.get(FirmwareRelease, release_id)
    if release is None or not release.enabled:
        raise AppError(404, "FIRMWARE_RELEASE_NOT_FOUND", "The release is unavailable.")
    if release.hardware_model != device.hardware_model:
        raise AppError(
            409,
            "FIRMWARE_INCOMPATIBLE",
            "The release does not support this device hardware.",
        )
    if not _compatible_with_current(release, device.firmware_version):
        raise AppError(
            409,
            "FIRMWARE_MINIMUM_VERSION",
            "The installed version does not meet this release's minimum.",
        )
    if not release_is_newer(release, device.firmware_version):
        raise AppError(
            409,
            "FIRMWARE_DOWNGRADE_BLOCKED",
            "Firmware downgrades and same-version installs are blocked.",
        )
    active = (
        db.query(FirmwareUpdate)
        .filter(
            FirmwareUpdate.device_id == device.id,
            FirmwareUpdate.active_key == "active",
        )
        .one_or_none()
    )
    if active is not None:
        raise AppError(
            409,
            "FIRMWARE_UPDATE_ACTIVE",
            "This device already has a pending firmware update.",
        )
    now = utc_now()
    update = FirmwareUpdate(
        device_id=device.id,
        release_id=release.id,
        requested_by_user_id=user.id,
        state=FirmwareUpdateState.REQUESTED.value,
        active_key="active",
        requested_at=now,
        status_message="Waiting for the device to download the approved release.",
    )
    db.add(update)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            409,
            "FIRMWARE_UPDATE_ACTIVE",
            "This device already has a pending firmware update.",
        )
    db.refresh(update)
    return update


def pending_device_update(db: Session, device: Device) -> FirmwareUpdate | None:
    return (
        db.query(FirmwareUpdate)
        .filter(
            FirmwareUpdate.device_id == device.id,
            FirmwareUpdate.active_key == "active",
            FirmwareUpdate.state.not_in(
                [state.value for state in TERMINAL_UPDATE_STATES]
            ),
        )
        .order_by(FirmwareUpdate.created_at.asc())
        .first()
    )


def owned_device_update(
    db: Session,
    device: Device,
    update_id: int,
) -> FirmwareUpdate:
    update = db.get(FirmwareUpdate, update_id)
    if update is None or update.device_id != device.id:
        raise AppError(
            404,
            "FIRMWARE_UPDATE_NOT_FOUND",
            "The approved firmware update could not be found.",
        )
    return update


def report_device_update(
    db: Session,
    device: Device,
    update_id: int,
    report: DeviceFirmwareReport,
) -> FirmwareUpdate:
    update = owned_device_update(db, device, update_id)
    current = FirmwareUpdateState(update.state)
    requested = report.state
    if requested == current:
        allowed = True
    else:
        allowed = requested in ALLOWED_UPDATE_TRANSITIONS.get(current, set())
    if not allowed:
        raise AppError(
            409,
            "INVALID_FIRMWARE_TRANSITION",
            f"Cannot move a firmware update from {current.value} to {requested.value}.",
        )
    if requested == FirmwareUpdateState.FAILED and not report.failure_code:
        raise AppError(
            422,
            "FIRMWARE_FAILURE_CODE_REQUIRED",
            "A failure_code is required when an update fails.",
        )
    if (
        requested == FirmwareUpdateState.SUCCESS
        and report.installed_version != update.release.version
    ):
        raise AppError(
            422,
            "FIRMWARE_VERSION_MISMATCH",
            "The reported installed version does not match the approved release.",
        )

    now = utc_now()
    update.state = requested.value
    if report.progress_percent is not None:
        update.progress_percent = max(
            report.progress_percent,
            update.progress_percent or 0,
        )
    update.status_message = report.message
    update.failure_code = report.failure_code
    update.last_reported_at = now
    if update.started_at is None and requested != FirmwareUpdateState.REQUESTED:
        update.started_at = now
    if requested in TERMINAL_UPDATE_STATES:
        update.completed_at = now
        update.active_key = None
    if requested == FirmwareUpdateState.SUCCESS:
        update.installed_version = report.installed_version
        update.progress_percent = 100
        device.firmware_version = report.installed_version
    db.commit()
    db.refresh(update)
    return update


def firmware_file_path(release: FirmwareRelease) -> Path:
    if not SAFE_FILE_PATTERN.fullmatch(release.file_name):
        raise AppError(500, "FIRMWARE_FILE_INVALID", "The release file is invalid.")
    root = settings.firmware_storage_dir.resolve()
    path = (root / release.file_name).resolve()
    if path.parent != root:
        raise AppError(500, "FIRMWARE_FILE_INVALID", "The release file is invalid.")
    if not path.is_file() or path.stat().st_size != release.file_size:
        raise AppError(503, "FIRMWARE_FILE_UNAVAILABLE", "The firmware file is unavailable.")
    return path
