import hashlib
import secrets
from datetime import timedelta
from typing import TypedDict

import bcrypt
import jwt

from app.config import settings
from app.utils.datetime import utc_now


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed_password.encode())
    except ValueError:
        return False


def create_access_token(user_id: int) -> str:
    now = utc_now()
    payload = {
        "sub": str(user_id),
        "iss": settings.jwt_issuer,
        "aud": settings.jwt_audience,
        "iat": now,
        "nbf": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
        "jti": secrets.token_urlsafe(16),
        "token_use": "access",
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> int | None:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            options={
                "require": ["sub", "exp"],
                # Legacy v0.x access tokens had no audience/issuer. Validate
                # those claims when present while preserving their short
                # remaining lifetime during the v1.0 rollout.
                "verify_aud": False,
                "verify_iss": False,
            },
        )
        if payload.get("iss", settings.jwt_issuer) != settings.jwt_issuer:
            return None
        audience = payload.get("aud", settings.jwt_audience)
        if isinstance(audience, list):
            if settings.jwt_audience not in audience:
                return None
        elif audience != settings.jwt_audience:
            return None
        if payload.get("token_use", "access") != "access":
            return None
        return int(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, TypeError, ValueError):
        return None


class WebSocketTicketClaims(TypedDict):
    user_id: int
    device_id: int


def create_websocket_ticket(
    user_id: int,
    device_id: int,
    *,
    expires_in_seconds: int | None = None,
) -> str:
    now = utc_now()
    lifetime = (
        settings.websocket_ticket_seconds
        if expires_in_seconds is None
        else expires_in_seconds
    )
    payload = {
        "sub": str(user_id),
        "device_id": device_id,
        "scope": "device:subscribe",
        "iss": settings.jwt_issuer,
        "aud": "smart-dorm-websocket",
        "token_use": "websocket",
        "iat": now,
        "exp": now + timedelta(seconds=lifetime),
        "jti": secrets.token_urlsafe(16),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_websocket_ticket(token: str) -> WebSocketTicketClaims | None:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            audience="smart-dorm-websocket",
            issuer=settings.jwt_issuer,
            options={
                "require": [
                    "sub",
                    "device_id",
                    "scope",
                    "iss",
                    "aud",
                    "iat",
                    "exp",
                    "jti",
                    "token_use",
                ]
            },
        )
        if (
            payload.get("scope") != "device:subscribe"
            or payload.get("token_use") != "websocket"
        ):
            return None
        return {
            "user_id": int(payload["sub"]),
            "device_id": int(payload["device_id"]),
        }
    except (jwt.InvalidTokenError, KeyError, TypeError, ValueError):
        return None


def generate_device_api_key() -> str:
    return f"sda_{secrets.token_urlsafe(32)}"


def hash_device_api_key(api_key: str) -> str:
    return hashlib.sha256(api_key.encode()).hexdigest()


def device_api_key_prefix(api_key: str) -> str:
    return api_key[:12]
