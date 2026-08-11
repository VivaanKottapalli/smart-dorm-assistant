from fastapi import APIRouter, Depends, Header, Request, Response, status
from sqlalchemy.orm import Session

from app.dependencies import get_current_user, get_db
from app.models import User
from app.schemas import (
    OnboardingConnectionTest,
    OnboardingCreate,
    OnboardingSessionPublic,
    ProvisioningExchangeRequest,
    ProvisioningExchangeResponse,
    ProvisioningProgressRequest,
    ProvisioningProgressResponse,
)
from app.services.onboarding import (
    cancel_onboarding,
    connection_test_payload,
    create_onboarding,
    exchange_setup_code,
    expire_if_needed,
    fail_if_hardware_already_bound,
    onboarding_event,
    onboarding_payload,
    owned_onboarding,
    regenerate_onboarding,
    start_credential_rotation,
    telemetry_url,
    update_authenticated_progress,
    update_pre_exchange_progress,
)
from app.services.rate_limits import enforce_auth_rate_limit
from app.services.readings import authenticate_device
from app.services.websockets import connection_manager

router = APIRouter(tags=["Device onboarding"])


async def _broadcast(session, event_type: str = "onboarding.status_changed") -> None:
    await connection_manager.broadcast_device_status(
        session.device_id,
        onboarding_event(session, event_type),
    )


@router.post(
    "/devices/onboarding",
    response_model=OnboardingSessionPublic,
    status_code=status.HTTP_201_CREATED,
)
async def start_onboarding(
    data: OnboardingCreate,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    session, setup_code = create_onboarding(db, user, data)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return onboarding_payload(
        db,
        user,
        session,
        request,
        setup_code=setup_code,
    )


@router.get(
    "/devices/{device_id}/onboarding/status",
    response_model=OnboardingSessionPublic,
)
async def onboarding_status(
    device_id: int,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    session = owned_onboarding(db, user, device_id)
    expired = expire_if_needed(db, session)
    if expired:
        await _broadcast(session, "onboarding.expired")
    elif fail_if_hardware_already_bound(db, session):
        await _broadcast(session, "onboarding.failed")
    response.headers["Cache-Control"] = "no-store"
    return onboarding_payload(db, user, session, request)


@router.post(
    "/devices/{device_id}/onboarding/regenerate",
    response_model=OnboardingSessionPublic,
)
@router.post(
    "/devices/{device_id}/onboarding/restart",
    response_model=OnboardingSessionPublic,
)
async def regenerate_setup_code(
    device_id: int,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    session, setup_code = regenerate_onboarding(db, user, device_id)
    await _broadcast(session)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return onboarding_payload(
        db,
        user,
        session,
        request,
        setup_code=setup_code,
    )


@router.post(
    "/devices/{device_id}/onboarding/cancel",
    response_model=OnboardingSessionPublic,
)
async def cancel_setup(
    device_id: int,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    session = cancel_onboarding(db, user, device_id)
    await _broadcast(session, "onboarding.cancelled")
    response.headers["Cache-Control"] = "no-store"
    return onboarding_payload(db, user, session, request)


@router.post(
    "/devices/{device_id}/onboarding/rotate-credential",
    response_model=OnboardingSessionPublic,
)
async def rotate_device_credential_securely(
    device_id: int,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    session, setup_code = start_credential_rotation(db, user, device_id)
    await _broadcast(session)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return onboarding_payload(
        db,
        user,
        session,
        request,
        setup_code=setup_code,
    )


@router.post(
    "/devices/{device_id}/onboarding/test",
    response_model=OnboardingConnectionTest,
)
async def test_onboarding_connection(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    session = owned_onboarding(db, user, device_id)
    expire_if_needed(db, session)
    return connection_test_payload(session)


@router.post(
    "/device-provisioning/exchange",
    response_model=ProvisioningExchangeResponse,
)
async def exchange_device_code(
    data: ProvisioningExchangeRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    enforce_auth_rate_limit(
        request,
        action="device-provisioning-exchange",
        identity=data.setup_code,
    )
    device, raw_key = exchange_setup_code(db, data, request)
    session = device.onboarding_session
    await _broadcast(session, "onboarding.authenticated")
    await _broadcast(session, "onboarding.status_changed")
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return {
        "device_id": device.id,
        "device_name": device.name,
        "device_api_key": raw_key,
        "telemetry_url": telemetry_url(request),
        "expected_reporting_interval_seconds": (
            device.expected_reporting_interval_seconds
        ),
        "protocol_version": 1,
    }


@router.post(
    "/device-provisioning/progress",
    response_model=ProvisioningProgressResponse,
)
async def report_provisioning_progress(
    data: ProvisioningProgressRequest,
    request: Request,
    x_device_api_key: str | None = Header(
        default=None,
        alias="X-Device-API-Key",
    ),
    db: Session = Depends(get_db),
):
    if x_device_api_key:
        device = authenticate_device(db, x_device_api_key)
        session = update_authenticated_progress(db, device, data)
    else:
        enforce_auth_rate_limit(
            request,
            action="device-provisioning-progress",
            identity=data.setup_code,
        )
        session = update_pre_exchange_progress(db, data)
    event_type = (
        "onboarding.failed"
        if session.status == "failed"
        else "onboarding.status_changed"
    )
    await _broadcast(session, event_type)
    return {"status": session.status, "accepted": True}
