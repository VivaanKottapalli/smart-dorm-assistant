from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.device import DevicePublic

OnboardingStatus = Literal[
    "created",
    "waiting_for_connection",
    "wifi_connecting",
    "wifi_connected",
    "exchanging_code",
    "authenticated",
    "waiting_for_first_reading",
    "connected",
    "expired",
    "failed",
    "cancelled",
]

FirmwareProgressStatus = Literal[
    "wifi_connecting",
    "wifi_connected",
    "exchanging_code",
    "authenticated",
    "first_reading_pending",
    "failed",
]


class OnboardingCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    location: str = Field(min_length=1, max_length=200)
    device_type: Literal["ESP32"] = "ESP32"
    reporting_interval_seconds: int = Field(default=5, ge=2, le=3600)
    description: str = Field(default="", max_length=500)

    @field_validator("name", "location", "description")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return value.strip()

    @field_validator("name", "location")
    @classmethod
    def required_text(cls, value: str) -> str:
        if not value:
            raise ValueError("This field is required")
        return value


class OnboardingSessionPublic(BaseModel):
    session_id: str
    device: DevicePublic
    status: OnboardingStatus
    setup_code: str | None = None
    expires_at: datetime
    created_at: datetime
    consumed_at: datetime | None
    first_reading_at: datetime | None
    firmware_version: str | None
    hardware_id: str | None
    failure_code: str | None
    qr_payload: str | None = None
    provisioning_url: str


class ProvisioningExchangeRequest(BaseModel):
    setup_code: str = Field(min_length=8, max_length=32)
    hardware_id: str = Field(min_length=6, max_length=96)
    firmware_version: str | None = Field(default=None, max_length=100)
    session_id: str | None = Field(default=None, min_length=12, max_length=48)
    protocol_version: int = Field(default=1, ge=1, le=1)

    @field_validator("setup_code", "hardware_id", "firmware_version", "session_id")
    @classmethod
    def strip_optional_text(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class ProvisioningExchangeResponse(BaseModel):
    device_id: int
    device_name: str
    device_api_key: str
    telemetry_url: str
    expected_reporting_interval_seconds: int
    protocol_version: int = 1


class ProvisioningProgressRequest(BaseModel):
    status: FirmwareProgressStatus
    setup_code: str | None = Field(default=None, min_length=8, max_length=32)
    session_id: str | None = Field(default=None, min_length=12, max_length=48)
    hardware_id: str = Field(min_length=6, max_length=96)
    firmware_version: str | None = Field(default=None, max_length=100)
    failure_code: str | None = Field(default=None, max_length=64)

    @field_validator(
        "setup_code",
        "session_id",
        "hardware_id",
        "firmware_version",
        "failure_code",
    )
    @classmethod
    def strip_progress_text(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class ProvisioningProgressResponse(BaseModel):
    status: OnboardingStatus
    accepted: bool = True


class OnboardingConnectionTest(BaseModel):
    backend_reachable: bool
    setup_session_active: bool
    monitor_authenticated: bool
    first_reading_received: bool
    status: OnboardingStatus
    last_contact_at: datetime | None
    contact_age_seconds: float | None
