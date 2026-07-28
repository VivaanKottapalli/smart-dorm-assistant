from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base
from app.utils.datetime import utc_now


class FirmwareRelease(Base):
    __tablename__ = "firmware_releases"
    __table_args__ = (
        UniqueConstraint(
            "hardware_model",
            "version",
            "channel",
            name="uq_firmware_release_target_version_channel",
        ),
    )

    id = Column(Integer, primary_key=True)
    version = Column(String(32), nullable=False)
    release_notes = Column(Text, nullable=False, default="")
    file_name = Column(String(180), nullable=False, unique=True)
    sha256 = Column(String(64), nullable=False)
    file_size = Column(BigInteger, nullable=False)
    hardware_model = Column(String(64), nullable=False)
    minimum_current_version = Column(String(32), nullable=True)
    channel = Column(String(12), nullable=False, default="stable")
    enabled = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)

    updates = relationship("FirmwareUpdate", back_populates="release")


class FirmwareUpdate(Base):
    __tablename__ = "firmware_updates"
    __table_args__ = (
        UniqueConstraint(
            "device_id",
            "active_key",
            name="uq_firmware_updates_device_active_key",
        ),
    )

    id = Column(Integer, primary_key=True)
    device_id = Column(
        Integer,
        ForeignKey("devices.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    release_id = Column(
        Integer,
        ForeignKey("firmware_releases.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    requested_by_user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    state = Column(String(24), nullable=False, default="REQUESTED", index=True)
    active_key = Column(String(12), nullable=True)
    progress_percent = Column(Float, nullable=True)
    failure_code = Column(String(64), nullable=True)
    status_message = Column(String(240), nullable=True)
    installed_version = Column(String(32), nullable=True)
    requested_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    last_reported_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
    )

    device = relationship("Device", back_populates="firmware_updates")
    release = relationship("FirmwareRelease", back_populates="updates")
