from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
)
from sqlalchemy.orm import relationship

from app.config import settings
from app.database import Base
from app.utils.datetime import utc_now


class Device(Base):
    __tablename__ = "devices"

    id = Column(Integer, primary_key=True)
    name = Column(String(100), nullable=False)
    location = Column(String(200), nullable=False, default="")
    device_type = Column(String(50), nullable=False, default="ESP32")
    firmware_version = Column(String(100), nullable=True)
    api_key_hash = Column(String(64), unique=True, nullable=False, index=True)
    api_key_prefix = Column(String(16), nullable=True)
    description = Column(String(500), nullable=False, default="")
    hardware_id = Column(String(96), nullable=True, unique=True, index=True)
    is_enabled = Column(Boolean, nullable=False, default=True)
    owner_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    last_seen = Column(DateTime(timezone=True), nullable=True)
    wifi_rssi = Column(Integer, nullable=True)
    uptime_seconds = Column(BigInteger, nullable=True)
    hardware_model = Column(String(64), nullable=False, default="esp32-generic")
    expected_reporting_interval_seconds = Column(Integer, nullable=False, default=5)
    buffered_reading_count = Column(Integer, nullable=False, default=0)
    oldest_buffered_at = Column(DateTime(timezone=True), nullable=True)
    oldest_buffered_age_seconds = Column(BigInteger, nullable=True)
    dropped_reading_count = Column(BigInteger, nullable=False, default=0)
    last_upload_success_at = Column(DateTime(timezone=True), nullable=True)
    retry_state = Column(String(32), nullable=False, default="idle")
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )

    owner = relationship("User", back_populates="devices")
    readings = relationship(
        "SensorReading",
        back_populates="device",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    alert_preferences = relationship(
        "AlertPreference",
        back_populates="device",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    alerts = relationship(
        "Alert",
        back_populates="device",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    firmware_updates = relationship(
        "FirmwareUpdate",
        back_populates="device",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    onboarding_session = relationship(
        "DeviceOnboardingSession",
        back_populates="device",
        cascade="all, delete-orphan",
        passive_deletes=True,
        uselist=False,
    )
    memberships = relationship(
        "DeviceMembership",
        back_populates="device",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    invitations = relationship(
        "DeviceInvitation",
        back_populates="device",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    @property
    def online_threshold_seconds(self) -> int:
        """Reporting-aware grace period shared by API status and alerting."""
        return max(
            settings.device_online_threshold_seconds,
            self.expected_reporting_interval_seconds * 3,
        )

    @property
    def status(self) -> str:
        if not self.is_enabled:
            return "disabled"
        if self.last_seen is None:
            return "never_connected"
        last_seen = self.last_seen
        if last_seen.tzinfo is None:
            from datetime import timezone

            last_seen = last_seen.replace(tzinfo=timezone.utc)
        age_seconds = (utc_now() - last_seen).total_seconds()
        return (
            "online"
            if age_seconds < self.online_threshold_seconds
            else "offline"
        )
