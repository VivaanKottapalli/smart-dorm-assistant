import secrets
from datetime import timedelta, timezone

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.exceptions import AppError
from app.models import (
    Device,
    DeviceInvitation,
    DeviceMembership,
    User,
)
from app.services.devices import owned_device
from app.utils.datetime import utc_now

SHARING_ROLES = {"viewer", "manager"}


def _aware(value):
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _invitation_status(invitation: DeviceInvitation) -> str:
    if invitation.status == "pending" and _aware(invitation.expires_at) <= utc_now():
        return "expired"
    return invitation.status


def invitation_payload(invitation: DeviceInvitation) -> dict:
    return {
        "id": invitation.public_id,
        "device_id": invitation.device_id,
        "device_name": invitation.device.name,
        "recipient_email": invitation.recipient_email,
        "role": invitation.role,
        "status": _invitation_status(invitation),
        "created_at": invitation.created_at,
        "expires_at": invitation.expires_at,
    }


def member_payload(membership: DeviceMembership | None, user: User, role: str) -> dict:
    return {
        "membership_id": membership.id if membership is not None else None,
        "user_id": user.id,
        "username": user.username,
        "email": user.email,
        "role": role,
        "joined_at": (
            membership.created_at if membership is not None else user.created_at
        ),
    }


def sharing_overview(db: Session, user: User, device_id: int) -> dict:
    device = owned_device(db, user, device_id)
    memberships = (
        db.query(DeviceMembership)
        .options(joinedload(DeviceMembership.user))
        .filter(DeviceMembership.device_id == device.id)
        .order_by(DeviceMembership.created_at.asc())
        .all()
    )
    invitations = (
        db.query(DeviceInvitation)
        .options(joinedload(DeviceInvitation.device))
        .filter(
            DeviceInvitation.device_id == device.id,
            DeviceInvitation.status == "pending",
        )
        .order_by(DeviceInvitation.created_at.desc())
        .all()
    )
    changed = False
    for invitation in invitations:
        if _invitation_status(invitation) == "expired":
            invitation.status = "expired"
            invitation.active_key = None
            changed = True
    if changed:
        db.commit()
    return {
        "members": [
            member_payload(None, device.owner, "owner"),
            *[
                member_payload(membership, membership.user, membership.role)
                for membership in memberships
            ],
        ],
        "invitations": [
            invitation_payload(invitation)
            for invitation in invitations
            if invitation.status == "pending"
        ],
    }


def invite_member(
    db: Session,
    owner: User,
    device_id: int,
    *,
    email: str,
    role: str,
) -> DeviceInvitation:
    device = owned_device(db, owner, device_id)
    normalized_email = email.strip().lower()
    if role not in SHARING_ROLES:
        raise AppError(422, "INVALID_SHARING_ROLE", "Choose viewer or manager.")
    if normalized_email == owner.email.lower():
        raise AppError(
            409,
            "OWNER_ALREADY_HAS_ACCESS",
            "The device owner already has full access.",
        )

    recipient = (
        db.query(User)
        .filter(User.email == normalized_email)
        .one_or_none()
    )
    if recipient is not None:
        membership = (
            db.query(DeviceMembership)
            .filter(
                DeviceMembership.device_id == device.id,
                DeviceMembership.user_id == recipient.id,
            )
            .one_or_none()
        )
        if membership is not None:
            raise AppError(
                409,
                "MEMBER_ALREADY_EXISTS",
                "This person already has access to the monitor.",
            )

    existing = (
        db.query(DeviceInvitation)
        .filter(
            DeviceInvitation.device_id == device.id,
            DeviceInvitation.recipient_email == normalized_email,
            DeviceInvitation.active_key == "active",
        )
        .one_or_none()
    )
    if existing is not None:
        if _aware(existing.expires_at) > utc_now() and existing.status == "pending":
            raise AppError(
                409,
                "INVITATION_ALREADY_PENDING",
                "An invitation is already pending for this email address.",
            )
        existing.status = "expired"
        existing.active_key = None

    invitation = DeviceInvitation(
        public_id=secrets.token_urlsafe(24),
        device_id=device.id,
        invited_by_user_id=owner.id,
        recipient_email=normalized_email,
        role=role,
        status="pending",
        active_key="active",
        expires_at=utc_now() + timedelta(days=settings.sharing_invitation_days),
    )
    db.add(invitation)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            409,
            "INVITATION_ALREADY_PENDING",
            "An invitation is already pending for this email address.",
        )
    db.refresh(invitation)
    return invitation


def list_user_invitations(db: Session, user: User) -> list[dict]:
    invitations = (
        db.query(DeviceInvitation)
        .options(
            joinedload(DeviceInvitation.device).joinedload(Device.owner)
        )
        .filter(
            DeviceInvitation.recipient_email == user.email.lower(),
            DeviceInvitation.status == "pending",
        )
        .order_by(DeviceInvitation.created_at.desc())
        .all()
    )
    payloads = []
    changed = False
    for invitation in invitations:
        if _invitation_status(invitation) == "expired":
            invitation.status = "expired"
            invitation.active_key = None
            changed = True
            continue
        payloads.append({
            "id": invitation.public_id,
            "device_id": invitation.device_id,
            "device_name": invitation.device.name,
            "owner_name": invitation.device.owner.username,
            "role": invitation.role,
            "created_at": invitation.created_at,
            "expires_at": invitation.expires_at,
        })
    if changed:
        db.commit()
    return payloads


def accept_invitation(
    db: Session,
    user: User,
    invitation_id: str,
) -> DeviceMembership:
    invitation = (
        db.query(DeviceInvitation)
        .filter(DeviceInvitation.public_id == invitation_id)
        .with_for_update()
        .one_or_none()
    )
    if (
        invitation is None
        or invitation.recipient_email != user.email.lower()
        or invitation.status != "pending"
        or invitation.active_key != "active"
        or _aware(invitation.expires_at) <= utc_now()
    ):
        raise AppError(
            404,
            "INVITATION_NOT_AVAILABLE",
            "This invitation is invalid, expired, or no longer available.",
        )
    if invitation.device.owner_id == user.id:
        raise AppError(
            409,
            "OWNER_ALREADY_HAS_ACCESS",
            "The device owner already has full access.",
        )
    membership = DeviceMembership(
        device_id=invitation.device_id,
        user_id=user.id,
        role=invitation.role,
    )
    invitation.status = "accepted"
    invitation.active_key = None
    invitation.accepted_at = utc_now()
    db.add(membership)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            409,
            "MEMBER_ALREADY_EXISTS",
            "You already have access to this monitor.",
        )
    db.refresh(membership)
    return membership


def revoke_invitation(
    db: Session,
    owner: User,
    device_id: int,
    invitation_id: str,
) -> None:
    device = owned_device(db, owner, device_id)
    invitation = (
        db.query(DeviceInvitation)
        .filter(
            DeviceInvitation.public_id == invitation_id,
            DeviceInvitation.device_id == device.id,
        )
        .one_or_none()
    )
    if invitation is None:
        raise AppError(404, "INVITATION_NOT_FOUND", "The invitation was not found.")
    if invitation.status != "pending":
        raise AppError(409, "INVITATION_NOT_PENDING", "The invitation is no longer pending.")
    invitation.status = "revoked"
    invitation.active_key = None
    invitation.revoked_at = utc_now()
    db.commit()


def update_member_role(
    db: Session,
    owner: User,
    device_id: int,
    membership_id: int,
    role: str,
) -> DeviceMembership:
    device = owned_device(db, owner, device_id)
    if role not in SHARING_ROLES:
        raise AppError(422, "INVALID_SHARING_ROLE", "Choose viewer or manager.")
    membership = db.get(DeviceMembership, membership_id)
    if membership is None or membership.device_id != device.id:
        raise AppError(404, "MEMBER_NOT_FOUND", "The shared member was not found.")
    membership.role = role
    db.commit()
    db.refresh(membership)
    return membership


def remove_member(
    db: Session,
    owner: User,
    device_id: int,
    membership_id: int,
) -> None:
    device = owned_device(db, owner, device_id)
    membership = db.get(DeviceMembership, membership_id)
    if membership is None or membership.device_id != device.id:
        raise AppError(404, "MEMBER_NOT_FOUND", "The shared member was not found.")
    db.delete(membership)
    db.commit()


def leave_device(db: Session, user: User, device_id: int) -> None:
    membership = (
        db.query(DeviceMembership)
        .filter(
            DeviceMembership.device_id == device_id,
            DeviceMembership.user_id == user.id,
        )
        .one_or_none()
    )
    if membership is None:
        raise AppError(
            404,
            "MEMBERSHIP_NOT_FOUND",
            "You do not have a shared membership for this monitor.",
        )
    db.delete(membership)
    db.commit()
