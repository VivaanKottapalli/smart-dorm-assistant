from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.firmware_types import FirmwareChannel, FirmwareUpdateState


class FirmwareReleasePublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    version: str
    release_notes: str
    sha256: str
    file_size: int
    hardware_model: str
    minimum_current_version: str | None
    channel: FirmwareChannel
    enabled: bool
    created_at: datetime


class FirmwareUpdatePublic(BaseModel):
    id: int
    device_id: int
    release: FirmwareReleasePublic
    state: FirmwareUpdateState
    progress_percent: float | None
    failure_code: str | None
    status_message: str | None
    installed_version: str | None
    requested_at: datetime
    started_at: datetime | None
    completed_at: datetime | None
    last_reported_at: datetime | None


class FirmwareStatusPublic(BaseModel):
    device_id: int
    hardware_model: str
    installed_version: str | None
    latest_release: FirmwareReleasePublic | None
    update_available: bool
    update: FirmwareUpdatePublic | None


class FirmwareUpdateRequest(BaseModel):
    release_id: int


class DeviceFirmwareReport(BaseModel):
    state: FirmwareUpdateState
    progress_percent: float | None = Field(default=None, ge=0, le=100)
    failure_code: str | None = Field(
        default=None,
        min_length=2,
        max_length=64,
        pattern=r"^[A-Z0-9_]+$",
    )
    message: str | None = Field(default=None, max_length=240)
    installed_version: str | None = Field(default=None, min_length=5, max_length=32)


class PendingFirmwareUpdate(BaseModel):
    update_id: int
    version: str
    release_notes: str
    sha256: str
    file_size: int
    hardware_model: str
    minimum_current_version: str | None
    download_url: str


class PendingFirmwareResponse(BaseModel):
    update: PendingFirmwareUpdate | None
