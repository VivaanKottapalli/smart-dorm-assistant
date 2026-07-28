from dataclasses import dataclass
from functools import lru_cache
import os
from pathlib import Path

from dotenv import load_dotenv


load_dotenv()
BACKEND_ROOT = Path(__file__).resolve().parents[1]


def _required(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"{name} is required. Add it to backend/.env.")
    return value


def _origins(value: str) -> tuple[str, ...]:
    return tuple(origin.strip() for origin in value.split(",") if origin.strip())


def _path(value: str) -> Path:
    path = Path(value)
    if not path.is_absolute():
        path = BACKEND_ROOT / path
    return path.resolve()


@dataclass(frozen=True)
class Settings:
    database_url: str
    jwt_secret_key: str
    jwt_algorithm: str
    access_token_minutes: int
    cors_origins: tuple[str, ...]
    environment: str
    device_online_threshold_seconds: int
    websocket_ticket_seconds: int
    websocket_heartbeat_seconds: int
    websocket_stale_seconds: int
    alert_offline_scan_seconds: int
    firmware_storage_dir: Path
    firmware_max_bytes: int
    firmware_check_interval_seconds: int
    log_level: str


@lru_cache
def get_settings() -> Settings:
    environment = os.getenv("ENVIRONMENT", "development").lower()
    default_origins = (
        "http://localhost:5173,http://localhost:5174,"
        "http://127.0.0.1:5173,http://127.0.0.1:5174"
    )
    settings = Settings(
        database_url=_required("DATABASE_URL"),
        jwt_secret_key=_required("JWT_SECRET_KEY"),
        jwt_algorithm=os.getenv("JWT_ALGORITHM", "HS256"),
        access_token_minutes=int(os.getenv("ACCESS_TOKEN_MINUTES", "60")),
        cors_origins=_origins(os.getenv("FRONTEND_ORIGINS", default_origins)),
        environment=environment,
        device_online_threshold_seconds=int(
            os.getenv("DEVICE_ONLINE_THRESHOLD_SECONDS", "30")
        ),
        websocket_ticket_seconds=int(os.getenv("WEBSOCKET_TICKET_SECONDS", "30")),
        websocket_heartbeat_seconds=int(
            os.getenv("WEBSOCKET_HEARTBEAT_SECONDS", "25")
        ),
        websocket_stale_seconds=int(os.getenv("WEBSOCKET_STALE_SECONDS", "60")),
        alert_offline_scan_seconds=int(
            os.getenv("ALERT_OFFLINE_SCAN_SECONDS", "15")
        ),
        firmware_storage_dir=_path(
            os.getenv("FIRMWARE_STORAGE_DIR", "firmware_releases")
        ),
        firmware_max_bytes=int(os.getenv("FIRMWARE_MAX_BYTES", "1900000")),
        firmware_check_interval_seconds=int(
            os.getenv("FIRMWARE_CHECK_INTERVAL_SECONDS", "15")
        ),
        log_level=os.getenv("LOG_LEVEL", "INFO").upper(),
    )
    if environment == "production":
        if len(settings.jwt_secret_key) < 32:
            raise RuntimeError("JWT_SECRET_KEY must be at least 32 characters in production.")
        if not os.getenv("FRONTEND_ORIGINS", "").strip():
            raise RuntimeError("FRONTEND_ORIGINS is required in production.")
    if settings.access_token_minutes <= 0:
        raise RuntimeError("ACCESS_TOKEN_MINUTES must be greater than zero.")
    if settings.device_online_threshold_seconds <= 0:
        raise RuntimeError("DEVICE_ONLINE_THRESHOLD_SECONDS must be greater than zero.")
    if settings.websocket_ticket_seconds <= 0:
        raise RuntimeError("WEBSOCKET_TICKET_SECONDS must be greater than zero.")
    if settings.websocket_heartbeat_seconds <= 0:
        raise RuntimeError("WEBSOCKET_HEARTBEAT_SECONDS must be greater than zero.")
    if settings.websocket_stale_seconds <= settings.websocket_heartbeat_seconds:
        raise RuntimeError(
            "WEBSOCKET_STALE_SECONDS must be greater than WEBSOCKET_HEARTBEAT_SECONDS."
        )
    if settings.alert_offline_scan_seconds <= 0:
        raise RuntimeError("ALERT_OFFLINE_SCAN_SECONDS must be greater than zero.")
    if settings.firmware_max_bytes <= 0:
        raise RuntimeError("FIRMWARE_MAX_BYTES must be greater than zero.")
    if settings.firmware_check_interval_seconds <= 0:
        raise RuntimeError(
            "FIRMWARE_CHECK_INTERVAL_SECONDS must be greater than zero."
        )
    return settings


settings = get_settings()
