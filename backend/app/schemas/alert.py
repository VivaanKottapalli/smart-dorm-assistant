from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.alert_types import AlertStatus, AlertType


class AlertPreferencePublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    device_id: int
    alert_type: AlertType
    enabled: bool
    threshold_min: float | None
    threshold_max: float | None
    minimum_violation_seconds: int
    cooldown_seconds: int
    hysteresis: float
    browser_notification_enabled: bool
    in_app_notification_enabled: bool
    created_at: datetime
    updated_at: datetime


class AlertPreferenceUpdate(BaseModel):
    enabled: bool | None = None
    threshold_min: float | None = Field(default=None, ge=-100, le=200_000)
    threshold_max: float | None = Field(default=None, ge=-100, le=200_000)
    minimum_violation_seconds: int | None = Field(
        default=None,
        ge=0,
        le=86_400,
    )
    cooldown_seconds: int | None = Field(
        default=None,
        ge=0,
        le=604_800,
    )
    hysteresis: float | None = Field(default=None, ge=0, le=10_000)
    browser_notification_enabled: bool | None = None
    in_app_notification_enabled: bool | None = None

    @model_validator(mode="after")
    def validate_threshold_order(self):
        if (
            self.threshold_min is not None
            and self.threshold_max is not None
            and self.threshold_min >= self.threshold_max
        ):
            raise ValueError("threshold_min must be less than threshold_max")
        return self


class AlertPublic(BaseModel):
    id: int
    device_id: int
    device_name: str
    alert_type: AlertType
    status: AlertStatus
    started_at: datetime
    last_triggered_at: datetime
    resolved_at: datetime | None
    acknowledged_at: datetime | None
    read_at: datetime | None
    trigger_value: float | None
    threshold: float | None
    message: str


class UnreadAlertCount(BaseModel):
    unread_count: int
