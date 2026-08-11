from sqlalchemy import Column, DateTime, Integer, String
from sqlalchemy.orm import relationship

from app.database import Base
from app.utils.datetime import utc_now


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True)
    username = Column(String(50), unique=True, nullable=False, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    hashed_password = Column(String(255), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    devices = relationship(
        "Device",
        back_populates="owner",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    onboarding_sessions = relationship(
        "DeviceOnboardingSession",
        back_populates="owner",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    device_memberships = relationship(
        "DeviceMembership",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
