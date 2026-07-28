from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base
from app.utils.datetime import utc_now


class AlertPreference(Base):
    __tablename__ = "alert_preferences"
    __table_args__ = (
        UniqueConstraint(
            "device_id",
            "alert_type",
            name="uq_alert_preferences_device_type",
        ),
    )

    id = Column(Integer, primary_key=True)
    device_id = Column(
        Integer,
        ForeignKey("devices.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    alert_type = Column(String(48), nullable=False)
    enabled = Column(Boolean, nullable=False, default=True)
    threshold_min = Column(Float, nullable=True)
    threshold_max = Column(Float, nullable=True)
    minimum_violation_seconds = Column(Integer, nullable=False, default=60)
    cooldown_seconds = Column(Integer, nullable=False, default=900)
    hysteresis = Column(Float, nullable=False, default=0.0)
    browser_notification_enabled = Column(Boolean, nullable=False, default=False)
    in_app_notification_enabled = Column(Boolean, nullable=False, default=True)
    violation_started_at = Column(DateTime(timezone=True), nullable=True)
    last_resolved_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
    )

    device = relationship("Device", back_populates="alert_preferences")


class Alert(Base):
    __tablename__ = "alerts"
    __table_args__ = (
        UniqueConstraint(
            "device_id",
            "alert_type",
            "active_key",
            name="uq_alerts_device_type_active_key",
        ),
    )

    id = Column(Integer, primary_key=True)
    device_id = Column(
        Integer,
        ForeignKey("devices.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    alert_type = Column(String(48), nullable=False, index=True)
    status = Column(String(20), nullable=False, default="ACTIVE", index=True)
    active_key = Column(String(12), nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    last_triggered_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    read_at = Column(DateTime(timezone=True), nullable=True)
    trigger_value = Column(Float, nullable=True)
    threshold = Column(Float, nullable=True)
    message = Column(String(240), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
    )

    device = relationship("Device", back_populates="alerts")
