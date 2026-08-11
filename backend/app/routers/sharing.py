from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.dependencies import get_current_user, get_db
from app.models import User
from app.schemas import (
    DeviceInvitationCreate,
    DeviceInvitationPublic,
    DeviceMemberPublic,
    DeviceMemberRoleUpdate,
    DeviceSharingOverview,
    SharingInvitationListItem,
)
from app.services.sharing import (
    accept_invitation,
    invitation_payload,
    invite_member,
    leave_device,
    list_user_invitations,
    member_payload,
    remove_member,
    revoke_invitation,
    sharing_overview,
    update_member_role,
)

router = APIRouter(tags=["Device sharing"])


@router.get(
    "/devices/{device_id}/sharing",
    response_model=DeviceSharingOverview,
)
def get_device_sharing(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return sharing_overview(db, user, device_id)


@router.post(
    "/devices/{device_id}/invitations",
    response_model=DeviceInvitationPublic,
    status_code=status.HTTP_201_CREATED,
)
def create_device_invitation(
    device_id: int,
    data: DeviceInvitationCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    invitation = invite_member(
        db,
        user,
        device_id,
        email=str(data.email),
        role=data.role,
    )
    return invitation_payload(invitation)


@router.get(
    "/sharing/invitations",
    response_model=list[SharingInvitationListItem],
)
def pending_invitations(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return list_user_invitations(db, user)


@router.post(
    "/sharing/invitations/{invitation_id}/accept",
    response_model=DeviceMemberPublic,
)
def accept_device_invitation(
    invitation_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    membership = accept_invitation(db, user, invitation_id)
    return member_payload(membership, user, membership.role)


@router.delete(
    "/devices/{device_id}/invitations/{invitation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def cancel_device_invitation(
    device_id: int,
    invitation_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    revoke_invitation(db, user, device_id, invitation_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch(
    "/devices/{device_id}/members/{membership_id}",
    response_model=DeviceMemberPublic,
)
def change_device_member_role(
    device_id: int,
    membership_id: int,
    data: DeviceMemberRoleUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    membership = update_member_role(
        db,
        user,
        device_id,
        membership_id,
        data.role,
    )
    return member_payload(membership, membership.user, membership.role)


@router.delete(
    "/devices/{device_id}/members/{membership_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def revoke_device_member(
    device_id: int,
    membership_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    remove_member(db, user, device_id, membership_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/devices/{device_id}/sharing/leave",
    status_code=status.HTTP_204_NO_CONTENT,
)
def leave_shared_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    leave_device(db, user, device_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
