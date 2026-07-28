from datetime import timedelta
import hashlib
import secrets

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
    payload = {
        "sub": str(user_id),
        "exp": utc_now() + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> int | None:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
        )
        return int(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, TypeError, ValueError):
        return None


def generate_device_api_key() -> str:
    return f"sda_{secrets.token_urlsafe(32)}"


def hash_device_api_key(api_key: str) -> str:
    return hashlib.sha256(api_key.encode()).hexdigest()


def device_api_key_prefix(api_key: str) -> str:
    return api_key[:12]
