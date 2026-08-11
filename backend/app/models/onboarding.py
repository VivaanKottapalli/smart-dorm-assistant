from sqlalchemy import (
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base
from app.utils.datetime import utc_now


class DeviceOnboardingSession(Base):
    __tablename__ = "device_onboarding_sessions"
    __table_args__ = (
        UniqueConstraint(
            "device_id",
            name="uq_device_onboarding_sessions_device_id",
        ),
    )

    id = Column(Integer, primary_key=True)
    public_id = Column(String(48), nullable=False, unique=True, index=True)
    device_id = Column(
        Integer,
        ForeignKey("devices.id", ondelete="CASCADE"),
        nullable=False,
    )
    owner_user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    setup_code_hash = Column(String(64), nullable=False, unique=True, index=True)
    status = Column(String(40), nullable=False, default="created")
    attempt_count = Column(Integer, nullable=False, default=0)
    hardware_id = Column(String(96), nullable=True)
    firmware_version = Column(String(100), nullable=True)
    failure_code = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    consumed_at = Column(DateTime(timezone=True), nullable=True)
    first_reading_at = Column(DateTime(timezone=True), nullable=True)
    last_attempt_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )

    device = relationship("Device", back_populates="onboarding_session")
    owner = relationship("User", back_populates="onboarding_sessions")
