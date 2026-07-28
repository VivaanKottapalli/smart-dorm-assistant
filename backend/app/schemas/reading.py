from datetime import datetime

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class SensorData(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    temperature: float = Field(ge=-100, le=200)
    humidity: float = Field(ge=0, le=100)
    light: float = Field(ge=0, le=200_000)
    noise: float = Field(ge=0, le=200)
    wifi_rssi: int | None = Field(default=None, ge=-150, le=0)
    uptime_seconds: int | None = Field(default=None, ge=0)
    firmware_version: str | None = Field(default=None, min_length=1, max_length=100)
    event_id: str | None = Field(
        default=None,
        min_length=8,
        max_length=80,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]+$",
    )
    device_sequence: int | None = Field(default=None, ge=0)
    captured_at: datetime | None = None
    time_trusted: bool = False
    schema_version: int = Field(default=1, ge=1, le=16)
    retry_count: int = Field(default=0, ge=0, le=65535)
    buffered_reading_count: int | None = Field(default=None, ge=0, le=100_000)
    oldest_buffered_at: datetime | None = None
    oldest_buffered_age_seconds: int | None = Field(default=None, ge=0)
    dropped_reading_count: int | None = Field(default=None, ge=0)
    last_upload_success_at: datetime | None = None
    retry_state: Literal[
        "idle",
        "backoff",
        "draining",
        "authentication_paused",
        "offline",
    ] | None = None

    @model_validator(mode="after")
    def validate_capture_identity(self):
        if (self.event_id is None) != (self.device_sequence is None):
            raise ValueError("event_id and device_sequence must be supplied together")
        if self.time_trusted and self.captured_at is None:
            raise ValueError("captured_at is required when time_trusted is true")
        return self


class SensorReadingPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    temperature: float
    humidity: float
    light: float
    noise: float
    wifi_rssi: int | None
    uptime_seconds: int | None
    event_id: str | None
    device_sequence: int | None
    captured_at: datetime | None
    time_trusted: bool
    schema_version: int
    retry_count: int
    timestamp: datetime
    device_id: int


class IngestAccepted(BaseModel):
    status: Literal["accepted", "duplicate"] = "accepted"
    reading_id: int
    device_id: int
    timestamp: datetime


class TelemetryBatchRequest(BaseModel):
    readings: list[dict[str, Any]] = Field(min_length=1, max_length=25)


class TelemetryBatchItemResult(BaseModel):
    index: int
    event_id: str | None = None
    status: Literal["accepted", "duplicate", "rejected"]
    reading_id: int | None = None
    error: str | None = None


class TelemetryBatchResponse(BaseModel):
    results: list[TelemetryBatchItemResult]
    accepted: int
    duplicates: int
    rejected: int


class MetricSummary(BaseModel):
    average: float | None
    minimum: float | None
    maximum: float | None


class ReadingSummary(BaseModel):
    latest: SensorReadingPublic | None
    temperature: MetricSummary
    humidity: MetricSummary
    light: MetricSummary
    noise: MetricSummary
    count: int
    requested_from: datetime | None
    requested_to: datetime | None


class LegacyMetricSummary(BaseModel):
    avg: float | None
    min: float | None
    max: float | None


class ReadingStats(BaseModel):
    count: int
    temperature: LegacyMetricSummary
    humidity: LegacyMetricSummary
    light: LegacyMetricSummary
    noise: LegacyMetricSummary
