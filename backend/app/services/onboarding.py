import hashlib
import hmac
import ipaddress
import json
import logging
import re
import secrets
from datetime import timedelta, timezone
from urllib.parse import urlsplit

from fastapi import Request
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.config import settings
from app.exceptions import AppError
from app.models import Device, DeviceOnboardingSession, User
from app.schemas import OnboardingCreate
from app.security import (
    device_api_key_prefix,
    generate_device_api_key,
    hash_device_api_key,
)
from app.services.alerts import ensure_alert_preferences
from app.services.devices import device_public_payload, owned_device
from app.utils.datetime import utc_now

logger = logging.getLogger("smart_dorm.onboarding")
SETUP_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
SETUP_CODE_CHARACTERS = 10
HARDWARE_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{5,95}$")
ACTIVE_ONBOARDING_STATES = {
    "created",
    "waiting_for_connection",
    "wifi_connecting",
    "wifi_connected",
    "exchanging_code",
}
TERMINAL_ONBOARDING_STATES = {"connected", "expired", "failed", "cancelled"}
PRE_EXCHANGE_PROGRESS = {
    "wifi_connecting": "wifi_connecting",
    "wifi_connected": "wifi_connected",
    "exchanging_code": "exchanging_code",
    "failed": "failed",
}
POST_EXCHANGE_PROGRESS = {
    "authenticated": "authenticated",
    "first_reading_pending": "waiting_for_first_reading",
    "failed": "failed",
}


def _aware(value):
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def normalize_setup_code(value: str) -> str:
    return re.sub(r"[^A-Za-z0-9]", "", value).upper()


def generate_setup_code() -> str:
    token = "".join(
        secrets.choice(SETUP_CODE_ALPHABET)
        for _ in range(SETUP_CODE_CHARACTERS)
    )
    return f"{token[:5]}-{token[5:]}"


def hash_setup_code(value: str) -> str:
    normalized = normalize_setup_code(value)
    return hmac.new(
        settings.jwt_secret_key.encode(),
        normalized.encode(),
        hashlib.sha256,
    ).hexdigest()


def _new_expiration():
    return utc_now() + timedelta(minutes=settings.provisioning_code_minutes)


def _configured_base_url(request: Request | None = None) -> str:
    if settings.provisioning_base_url:
        return settings.provisioning_base_url
    if request is not None:
        return str(request.base_url).rstrip("/")
    return ""


def provisioning_exchange_url(request: Request | None = None) -> str:
    return f"{_configured_base_url(request)}/device-provisioning/exchange"


def telemetry_url(request: Request | None = None) -> str:
    return f"{_configured_base_url(request)}/api/device/readings"


def _safe_local_http(url: str) -> bool:
    parsed = urlsplit(url)
    if parsed.scheme == "https":
        return True
    if parsed.scheme != "http" or not settings.provisioning_allow_insecure_local:
        return False
    if parsed.hostname in {"localhost", "127.0.0.1", "::1", "testserver"}:
        return True
    try:
        return ipaddress.ip_address(parsed.hostname or "").is_private
    except ValueError:
        return False


def require_secure_provisioning_transport(request: Request) -> None:
    target = _configured_base_url(request)
    if not _safe_local_http(target):
        raise AppError(
            400,
            "SECURE_PROVISIONING_REQUIRED",
            "Device provisioning requires HTTPS.",
        )
    if (
        settings.environment == "production"
        and request.url.scheme != "https"
    ):
        raise AppError(
            400,
            "SECURE_PROVISIONING_REQUIRED",
            "Device provisioning requires HTTPS.",
        )


def _qr_payload(session: DeviceOnboardingSession, setup_code: str, request: Request) -> str:
    return json.dumps(
        {
            "version": 1,
            "session_id": session.public_id,
            "setup_code": setup_code,
            "provisioning_url": provisioning_exchange_url(request),
            "expires_at": _aware(session.expires_at).astimezone(timezone.utc).isoformat(),
        },
        separators=(",", ":"),
        sort_keys=True,
    )


def onboarding_payload(
    db: Session,
    user: User,
    session: DeviceOnboardingSession,
    request: Request,
    *,
    setup_code: str | None = None,
) -> dict:
    return {
        "session_id": session.public_id,
        "device": device_public_payload(db, user, session.device),
        "status": session.status,
        "setup_code": setup_code,
        "expires_at": session.expires_at,
        "created_at": session.created_at,
        "consumed_at": session.consumed_at,
        "first_reading_at": session.first_reading_at,
        "firmware_version": session.firmware_version,
        "hardware_id": session.hardware_id,
        "failure_code": session.failure_code,
        "qr_payload": (
            _qr_payload(session, setup_code, request)
            if setup_code is not None
            else None
        ),
        "provisioning_url": provisioning_exchange_url(request),
    }


def onboarding_event(session: DeviceOnboardingSession, event_type: str) -> dict:
    return {
        "type": event_type,
        "device_id": session.device_id,
        "onboarding": {
            "session_id": session.public_id,
            "status": session.status,
            "expires_at": session.expires_at.isoformat(),
            "consumed_at": (
                session.consumed_at.isoformat()
                if session.consumed_at is not None
                else None
            ),
            "first_reading_at": (
                session.first_reading_at.isoformat()
                if session.first_reading_at is not None
                else None
            ),
            "firmware_version": session.firmware_version,
            "hardware_id": session.hardware_id,
            "failure_code": session.failure_code,
        },
    }


def create_onboarding(
    db: Session,
    user: User,
    data: OnboardingCreate,
) -> tuple[DeviceOnboardingSession, str]:
    setup_code = generate_setup_code()
    # This random hash is deliberately not derived from a usable device key.
    # The permanent credential is not minted until the one-time exchange.
    pending_hash = hashlib.sha256(
        f"pending:{secrets.token_urlsafe(32)}".encode()
    ).hexdigest()
    device = Device(
        name=data.name,
        location=data.location,
        device_type=data.device_type,
        description=data.description,
        expected_reporting_interval_seconds=data.reporting_interval_seconds,
        api_key_hash=pending_hash,
        api_key_prefix=None,
        owner_id=user.id,
    )
    session = DeviceOnboardingSession(
        public_id=secrets.token_urlsafe(24),
        owner_user_id=user.id,
        setup_code_hash=hash_setup_code(setup_code),
        status="waiting_for_connection",
        expires_at=_new_expiration(),
    )
    device.onboarding_session = session
    db.add(device)
    try:
        db.flush()
        ensure_alert_preferences(db, device, commit=False)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            409,
            "ONBOARDING_CONFLICT",
            "The monitor setup could not be created. Please retry.",
        )
    except SQLAlchemyError:
        db.rollback()
        raise
    db.refresh(session)
    logger.info(
        "onboarding_created session_id=%s device_id=%s owner_id=%s",
        session.public_id,
        device.id,
        user.id,
    )
    return session, setup_code


def owned_onboarding(
    db: Session,
    user: User,
    device_id: int,
) -> DeviceOnboardingSession:
    device = owned_device(db, user, device_id)
    session = device.onboarding_session
    if session is None:
        raise AppError(
            404,
            "ONBOARDING_NOT_FOUND",
            "This monitor does not have an onboarding session.",
        )
    return session


def expire_if_needed(
    db: Session,
    session: DeviceOnboardingSession,
) -> bool:
    if (
        session.status in ACTIVE_ONBOARDING_STATES
        and _aware(session.expires_at) <= utc_now()
    ):
        session.status = "expired"
        session.failure_code = "setup_code_expired"
        db.commit()
        db.refresh(session)
        return True
    return False


def fail_if_hardware_already_bound(
    db: Session,
    session: DeviceOnboardingSession,
) -> bool:
    """Fail an active setup once its reported hardware is owned elsewhere."""
    if (
        session.status not in ACTIVE_ONBOARDING_STATES
        or not session.hardware_id
    ):
        return False

    device = session.device
    existing = (
        db.query(Device.id)
        .filter(
            Device.hardware_id == session.hardware_id,
            Device.id != device.id,
        )
        .first()
    )
    hardware_mismatch = (
        device.hardware_id is not None
        and device.hardware_id != session.hardware_id
    )
    if existing is None and not hardware_mismatch:
        return False

    session.status = "failed"
    session.failure_code = "hardware_already_bound"
    db.commit()
    db.refresh(session)
    logger.warning(
        "onboarding_hardware_conflict session_id=%s device_id=%s hardware_digest=%s",
        session.public_id,
        session.device_id,
        hashlib.sha256(session.hardware_id.encode()).hexdigest()[:12],
    )
    return True


def regenerate_onboarding(
    db: Session,
    user: User,
    device_id: int,
) -> tuple[DeviceOnboardingSession, str]:
    session = owned_onboarding(db, user, device_id)
    if session.status == "connected":
        raise AppError(
            409,
            "DEVICE_ALREADY_CONNECTED",
            "This monitor has already completed setup.",
        )
    setup_code = generate_setup_code()
    session.setup_code_hash = hash_setup_code(setup_code)
    session.status = "waiting_for_connection"
    session.attempt_count = 0
    session.expires_at = _new_expiration()
    session.consumed_at = None
    session.last_attempt_at = None
    session.failure_code = None
    session.hardware_id = None
    session.firmware_version = None
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            409,
            "ONBOARDING_CONFLICT",
            "A new setup code could not be generated. Please retry.",
        )
    db.refresh(session)
    logger.info(
        "onboarding_regenerated session_id=%s device_id=%s",
        session.public_id,
        session.device_id,
    )
    return session, setup_code


def start_credential_rotation(
    db: Session,
    user: User,
    device_id: int,
) -> tuple[DeviceOnboardingSession, str]:
    """Start physical reprovisioning without invalidating the active key yet."""
    session = owned_onboarding(db, user, device_id)
    setup_code = generate_setup_code()
    session.setup_code_hash = hash_setup_code(setup_code)
    session.status = "waiting_for_connection"
    session.attempt_count = 0
    session.expires_at = _new_expiration()
    session.consumed_at = None
    session.first_reading_at = None
    session.last_attempt_at = None
    session.failure_code = None
    session.hardware_id = None
    session.firmware_version = session.device.firmware_version
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            409,
            "ONBOARDING_CONFLICT",
            "Secure credential rotation could not be started. Please retry.",
        )
    db.refresh(session)
    logger.info(
        "device_reprovisioning_started session_id=%s device_id=%s",
        session.public_id,
        session.device_id,
    )
    return session, setup_code


def cancel_onboarding(
    db: Session,
    user: User,
    device_id: int,
) -> DeviceOnboardingSession:
    session = owned_onboarding(db, user, device_id)
    if session.status == "connected":
        raise AppError(
            409,
            "DEVICE_ALREADY_CONNECTED",
            "A connected monitor cannot be cancelled.",
        )
    session.status = "cancelled"
    session.failure_code = None
    # Make the previous code cryptographically unrelated and unusable.
    session.setup_code_hash = hashlib.sha256(
        f"cancelled:{secrets.token_urlsafe(32)}".encode()
    ).hexdigest()
    db.commit()
    db.refresh(session)
    logger.info(
        "onboarding_cancelled session_id=%s device_id=%s",
        session.public_id,
        session.device_id,
    )
    return session


def _invalid_code() -> AppError:
    return AppError(
        401,
        "INVALID_SETUP_CODE",
        "The setup code is invalid, expired, or no longer available.",
    )


def _candidate_session(
    db: Session,
    setup_code: str,
) -> DeviceOnboardingSession | None:
    normalized = normalize_setup_code(setup_code)
    if len(normalized) != SETUP_CODE_CHARACTERS:
        return None
    return (
        db.query(DeviceOnboardingSession)
        .filter(
            DeviceOnboardingSession.setup_code_hash
            == hash_setup_code(normalized)
        )
        .with_for_update()
        .one_or_none()
    )


def exchange_setup_code(
    db: Session,
    data,
    request: Request,
) -> tuple[Device, str]:
    require_secure_provisioning_transport(request)
    if not HARDWARE_ID_PATTERN.fullmatch(data.hardware_id):
        raise AppError(
            422,
            "INVALID_HARDWARE_ID",
            "The monitor hardware identifier is invalid.",
        )
    session = _candidate_session(db, data.setup_code)
    if session is None:
        raise _invalid_code()

    now = utc_now()
    session.attempt_count += 1
    session.last_attempt_at = now
    if (
        session.status not in ACTIVE_ONBOARDING_STATES
        or _aware(session.expires_at) <= now
        or session.consumed_at is not None
    ):
        if _aware(session.expires_at) <= now and session.status in ACTIVE_ONBOARDING_STATES:
            session.status = "expired"
            session.failure_code = "setup_code_expired"
        db.commit()
        raise _invalid_code()
    if session.attempt_count > settings.provisioning_max_attempts:
        session.status = "failed"
        session.failure_code = "too_many_attempts"
        db.commit()
        raise AppError(
            429,
            "SETUP_ATTEMPTS_EXCEEDED",
            "Too many setup attempts. Generate a new setup code.",
        )
    if data.session_id and not secrets.compare_digest(
        data.session_id,
        session.public_id,
    ):
        db.commit()
        raise _invalid_code()

    device = session.device
    existing = (
        db.query(Device)
        .filter(
            Device.hardware_id == data.hardware_id,
            Device.id != device.id,
        )
        .one_or_none()
    )
    if existing is not None or (
        device.hardware_id is not None
        and device.hardware_id != data.hardware_id
    ):
        session.status = "failed"
        session.failure_code = "hardware_already_bound"
        db.commit()
        raise AppError(
            409,
            "MONITOR_ALREADY_PROVISIONED",
            "This physical monitor is already assigned. Reset or transfer it first.",
        )

    raw_key = generate_device_api_key()
    device.api_key_hash = hash_device_api_key(raw_key)
    device.api_key_prefix = device_api_key_prefix(raw_key)
    device.hardware_id = data.hardware_id
    if data.firmware_version:
        device.firmware_version = data.firmware_version
    session.hardware_id = data.hardware_id
    session.firmware_version = data.firmware_version
    session.consumed_at = now
    session.status = "waiting_for_first_reading"
    session.failure_code = None
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            409,
            "MONITOR_ALREADY_PROVISIONED",
            "This physical monitor is already assigned. Reset or transfer it first.",
        )
    db.refresh(device)
    logger.info(
        "onboarding_exchanged session_id=%s device_id=%s hardware_digest=%s",
        session.public_id,
        device.id,
        hashlib.sha256(data.hardware_id.encode()).hexdigest()[:12],
    )
    return device, raw_key


def update_pre_exchange_progress(
    db: Session,
    data,
) -> DeviceOnboardingSession:
    if not data.setup_code:
        raise _invalid_code()
    session = _candidate_session(db, data.setup_code)
    if session is None:
        raise _invalid_code()
    now = utc_now()
    if (
        session.status not in ACTIVE_ONBOARDING_STATES
        or _aware(session.expires_at) <= now
        or session.consumed_at is not None
        or (data.session_id and data.session_id != session.public_id)
    ):
        raise _invalid_code()
    status = PRE_EXCHANGE_PROGRESS.get(data.status)
    if status is None:
        raise AppError(
            409,
            "INVALID_ONBOARDING_TRANSITION",
            "That progress state requires an authenticated monitor.",
        )
    session.status = status
    session.hardware_id = data.hardware_id
    session.firmware_version = data.firmware_version
    session.failure_code = data.failure_code if status == "failed" else None
    if fail_if_hardware_already_bound(db, session):
        return session
    db.commit()
    db.refresh(session)
    return session


def update_authenticated_progress(
    db: Session,
    device: Device,
    data,
) -> DeviceOnboardingSession:
    session = device.onboarding_session
    if session is None or session.consumed_at is None:
        raise AppError(
            409,
            "ONBOARDING_NOT_ACTIVE",
            "This monitor does not have an authenticated onboarding session.",
        )
    if device.hardware_id != data.hardware_id:
        raise AppError(
            403,
            "HARDWARE_ID_MISMATCH",
            "The hardware identifier does not match this monitor.",
        )
    status = POST_EXCHANGE_PROGRESS.get(data.status)
    if status is None:
        raise AppError(
            409,
            "INVALID_ONBOARDING_TRANSITION",
            "That progress state is not valid after authentication.",
        )
    if session.status == "connected":
        return session
    session.status = status
    session.firmware_version = data.firmware_version or session.firmware_version
    session.failure_code = data.failure_code if status == "failed" else None
    db.commit()
    db.refresh(session)
    return session


def mark_first_reading_connected(
    db: Session,
    device: Device,
    *,
    received_at,
) -> bool:
    session = device.onboarding_session
    if (
        session is None
        or session.consumed_at is None
        or session.first_reading_at is not None
        or session.status in {"cancelled", "expired"}
    ):
        return False
    session.first_reading_at = received_at
    session.status = "connected"
    session.failure_code = None
    return True


def connection_test_payload(
    session: DeviceOnboardingSession,
) -> dict:
    now = utc_now()
    last_contact = session.device.last_seen or session.consumed_at
    contact_age = None
    if last_contact is not None:
        if last_contact.tzinfo is None:
            last_contact = last_contact.replace(tzinfo=timezone.utc)
        contact_age = max(0.0, (now - last_contact).total_seconds())
    return {
        "backend_reachable": True,
        "setup_session_active": (
            session.status not in TERMINAL_ONBOARDING_STATES
            and _aware(session.expires_at) > now
        ),
        "monitor_authenticated": session.consumed_at is not None,
        "first_reading_received": session.first_reading_at is not None,
        "status": session.status,
        "last_contact_at": last_contact,
        "contact_age_seconds": contact_age,
    }
