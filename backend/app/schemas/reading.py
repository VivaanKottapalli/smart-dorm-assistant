from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class SensorData(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    temperature: float = Field(ge=-100, le=200)
    humidity: float = Field(ge=0, le=100)
    light: float = Field(ge=0, le=200_000)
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


class IngestAccepted(BaseModel):
    status: str = "accepted"
    reading_id: int
    device_id: int
    timestamp: datetime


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
