from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr

SharingRole = Literal["viewer", "manager"]


class DeviceInvitationCreate(BaseModel):
    email: EmailStr
    role: SharingRole


class DeviceInvitationPublic(BaseModel):
    id: str
    device_id: int
    device_name: str
    recipient_email: EmailStr
    role: SharingRole
    status: Literal["pending", "accepted", "revoked", "expired"]
    created_at: datetime
    expires_at: datetime


class DeviceMemberPublic(BaseModel):
    membership_id: int | None
    user_id: int
    username: str
    email: EmailStr
    role: Literal["owner", "viewer", "manager"]
    joined_at: datetime


class DeviceSharingOverview(BaseModel):
    members: list[DeviceMemberPublic]
    invitations: list[DeviceInvitationPublic]


class DeviceMemberRoleUpdate(BaseModel):
    role: SharingRole


class SharingInvitationListItem(BaseModel):
    id: str
    device_id: int
    device_name: str
    owner_name: str
    role: SharingRole
    created_at: datetime
    expires_at: datetime
