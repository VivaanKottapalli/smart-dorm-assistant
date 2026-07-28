from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

class UserCreate(BaseModel):
    username: str = Field(min_length=2, max_length=50)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class UserPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    email: EmailStr
    created_at: datetime

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserPublic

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
    is_enabled: bool
    owner_id: int
    last_seen: datetime | None
    wifi_rssi: int | None
    uptime_seconds: int | None
    created_at: datetime
    updated_at: datetime

class DeviceCreated(DevicePublic):
    api_key: str

class DeviceKeyRotated(BaseModel):
    id: int
    name: str
    api_key: str
    api_key_prefix: str

class SensorData(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    temperature: float = Field(ge=-100, le=200)
    humidity: float = Field(ge=0, le=100)
    light: float = Field(ge=0, le=200000)
    noise: float = Field(ge=0, le=200)
    wifi_rssi: int | None = Field(default=None, ge=-150, le=0)
    uptime_seconds: int | None = Field(default=None, ge=0)
    firmware_version: str | None = Field(default=None, min_length=1, max_length=100)

class SensorReadingPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    temperature: float
    humidity: float
    light: float
    noise: float
    wifi_rssi: int | None
    uptime_seconds: int | None
    timestamp: datetime
    device_id: int

class ReadingStats(BaseModel):
    count: int
    temperature: dict
    humidity: dict
    light: dict
    noise: dict
