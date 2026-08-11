from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class DeviceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    location: str = Field(min_length=1, max_length=200)
    device_type: Literal["ESP32"]

    @field_validator("name", "location")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field is required")
        return value


class DeviceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    location: str | None = Field(default=None, min_length=1, max_length=200)
    device_type: Literal["ESP32"] | None = None

    @field_validator("name", "location")
    @classmethod
    def strip_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return value
        value = value.strip()
        if not value:
            raise ValueError("This field is required")
        return value


class DevicePublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    location: str
    device_type: str
    firmware_version: str | None
    api_key_prefix: str | None
    description: str
    hardware_id: str | None
    access_role: Literal["owner", "manager", "viewer"] = "owner"
    is_enabled: bool
    status: Literal["online", "offline", "never_connected", "disabled"]
    owner_id: int
    last_seen: datetime | None
    wifi_rssi: int | None
    uptime_seconds: int | None
    hardware_model: str
    expected_reporting_interval_seconds: int
    online_threshold_seconds: int
    buffered_reading_count: int
    oldest_buffered_at: datetime | None
    oldest_buffered_age_seconds: int | None
    dropped_reading_count: int
    last_upload_success_at: datetime | None
    retry_state: str
    created_at: datetime
    updated_at: datetime


class DeviceCreated(DevicePublic):
    api_key: str


class DeviceKeyRotated(BaseModel):
    id: int
    name: str
    api_key: str
    api_key_prefix: str


class WebSocketTicket(BaseModel):
    ticket: str
    expires_in_seconds: int


class DeviceConfigurationStatus(BaseModel):
    device_id: int
    device_name: str
    hardware_model: str
    expected_reporting_interval_seconds: int
