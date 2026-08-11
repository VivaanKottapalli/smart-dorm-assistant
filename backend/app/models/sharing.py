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


class DeviceMembership(Base):
    __tablename__ = "device_memberships"
    __table_args__ = (
        UniqueConstraint(
            "device_id",
            "user_id",
            name="uq_device_memberships_device_user",
        ),
    )

    id = Column(Integer, primary_key=True)
    device_id = Column(
        Integer,
        ForeignKey("devices.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role = Column(String(16), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )

    device = relationship("Device", back_populates="memberships")
    user = relationship("User", back_populates="device_memberships")


class DeviceInvitation(Base):
    __tablename__ = "device_invitations"
    __table_args__ = (
        UniqueConstraint(
            "device_id",
            "recipient_email",
            "active_key",
            name="uq_device_invitations_active_recipient",
        ),
    )

    id = Column(Integer, primary_key=True)
    public_id = Column(String(48), nullable=False, unique=True, index=True)
    device_id = Column(
        Integer,
        ForeignKey("devices.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    invited_by_user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    recipient_email = Column(String(255), nullable=False, index=True)
    role = Column(String(16), nullable=False)
    status = Column(String(16), nullable=False, default="pending")
    active_key = Column(String(16), nullable=True, default="active")
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    accepted_at = Column(DateTime(timezone=True), nullable=True)
    revoked_at = Column(DateTime(timezone=True), nullable=True)

    device = relationship("Device", back_populates="invitations")
    invited_by = relationship("User", foreign_keys=[invited_by_user_id])
