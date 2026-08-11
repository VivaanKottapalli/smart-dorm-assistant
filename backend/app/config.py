import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv

load_dotenv()
BACKEND_ROOT = Path(__file__).resolve().parents[1]


def _required(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"{name} is required. Add it to backend/.env.")
    return value


def _origins(value: str) -> tuple[str, ...]:
    origins: list[str] = []
    for raw_origin in value.split(","):
        origin = raw_origin.strip().rstrip("/")
        if not origin:
            continue
        parsed = urlsplit(origin)
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.netloc
            or parsed.path
            or parsed.query
            or parsed.fragment
            or parsed.username
            or parsed.password
        ):
            raise RuntimeError(
                "FRONTEND_ORIGINS entries must be HTTP(S) origins without paths."
            )
        normalized = f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"
        if normalized not in origins:
            origins.append(normalized)
    if not origins:
        raise RuntimeError("FRONTEND_ORIGINS must contain at least one origin.")
    return tuple(origins)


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
    jwt_issuer: str
    jwt_audience: str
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
    auth_rate_window_seconds: int
    auth_ip_attempts: int
    auth_identity_attempts: int
    max_request_bytes: int
    log_level: str
    provisioning_code_minutes: int
    provisioning_max_attempts: int
    provisioning_base_url: str
    provisioning_allow_insecure_local: bool
    sharing_invitation_days: int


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
        jwt_issuer=os.getenv("JWT_ISSUER", "smart-dorm-api").strip(),
        jwt_audience=os.getenv("JWT_AUDIENCE", "smart-dorm-web").strip(),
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
        auth_rate_window_seconds=int(
            os.getenv("AUTH_RATE_WINDOW_SECONDS", "60")
        ),
        auth_ip_attempts=int(os.getenv("AUTH_IP_ATTEMPTS", "60")),
        auth_identity_attempts=int(
            os.getenv("AUTH_IDENTITY_ATTEMPTS", "10")
        ),
        max_request_bytes=int(os.getenv("MAX_REQUEST_BYTES", "1048576")),
        log_level=os.getenv("LOG_LEVEL", "INFO").upper(),
        provisioning_code_minutes=int(
            os.getenv("PROVISIONING_CODE_MINUTES", "10")
        ),
        provisioning_max_attempts=int(
            os.getenv("PROVISIONING_MAX_ATTEMPTS", "8")
        ),
        provisioning_base_url=os.getenv(
            "PROVISIONING_BASE_URL",
            "",
        ).strip().rstrip("/"),
        provisioning_allow_insecure_local=os.getenv(
            "PROVISIONING_ALLOW_INSECURE_LOCAL",
            "true" if environment in {"development", "test"} else "false",
        ).lower() in {"1", "true", "yes"},
        sharing_invitation_days=int(
            os.getenv("SHARING_INVITATION_DAYS", "7")
        ),
    )
    if settings.jwt_algorithm not in {"HS256", "HS384", "HS512"}:
        raise RuntimeError("JWT_ALGORITHM must be HS256, HS384, or HS512.")
    if not settings.jwt_issuer or not settings.jwt_audience:
        raise RuntimeError("JWT_ISSUER and JWT_AUDIENCE cannot be empty.")
    if environment == "production":
        if len(settings.jwt_secret_key) < 32:
            raise RuntimeError("JWT_SECRET_KEY must be at least 32 characters in production.")
        if settings.jwt_secret_key == "replace-with-a-random-secret-at-least-32-characters":
            raise RuntimeError("JWT_SECRET_KEY cannot use the documented placeholder.")
        if not os.getenv("FRONTEND_ORIGINS", "").strip():
            raise RuntimeError("FRONTEND_ORIGINS is required in production.")
    if not 0 < settings.access_token_minutes <= 1440:
        raise RuntimeError("ACCESS_TOKEN_MINUTES must be between 1 and 1440.")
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
    if settings.auth_rate_window_seconds <= 0:
        raise RuntimeError("AUTH_RATE_WINDOW_SECONDS must be greater than zero.")
    if settings.auth_ip_attempts <= 0 or settings.auth_identity_attempts <= 0:
        raise RuntimeError("Authentication attempt limits must be greater than zero.")
    if not 1024 <= settings.max_request_bytes <= 10 * 1024 * 1024:
        raise RuntimeError("MAX_REQUEST_BYTES must be between 1024 and 10485760.")
    if not 1 <= settings.provisioning_code_minutes <= 60:
        raise RuntimeError("PROVISIONING_CODE_MINUTES must be between 1 and 60.")
    if not 1 <= settings.provisioning_max_attempts <= 25:
        raise RuntimeError("PROVISIONING_MAX_ATTEMPTS must be between 1 and 25.")
    if not 1 <= settings.sharing_invitation_days <= 30:
        raise RuntimeError("SHARING_INVITATION_DAYS must be between 1 and 30.")
    if environment == "production":
        if not settings.provisioning_base_url.startswith("https://"):
            raise RuntimeError(
                "PROVISIONING_BASE_URL must use HTTPS in production."
            )
        if settings.provisioning_allow_insecure_local:
            raise RuntimeError(
                "PROVISIONING_ALLOW_INSECURE_LOCAL cannot be enabled in production."
            )
    return settings


settings = get_settings()
