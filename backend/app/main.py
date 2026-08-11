import logging
import re
import time
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.config import settings
from app.database import engine
from app.exceptions import AppError, install_exception_handlers
from app.routers import (
    alerts,
    auth,
    devices,
    firmware,
    onboarding,
    readings,
    sharing,
    websockets,
)
from app.services.alerts import alert_monitor
from app.services.websockets import connection_manager

logging.basicConfig(
    level=getattr(logging, settings.log_level, logging.INFO),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)


class CredentialRedactionFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        rendered = record.getMessage()
        redacted = re.sub(
            r"([?&]ticket=)[^&\s\"]+",
            r"\1[redacted]",
            rendered,
            flags=re.IGNORECASE,
        )
        redacted = re.sub(
            r"\bsda_[A-Za-z0-9_-]{12,}\b",
            "sda_[redacted]",
            redacted,
        )
        redacted = re.sub(
            r"\b[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}\b",
            "[setup-code-redacted]",
            redacted,
        )
        redacted = re.sub(
            r"(Bearer\s+)[A-Za-z0-9._~-]+",
            r"\1[redacted]",
            redacted,
            flags=re.IGNORECASE,
        )
        if redacted != rendered:
            record.msg = redacted
            record.args = ()
        return True


request_logger = logging.getLogger("smart_dorm.requests")
logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
logging.getLogger("uvicorn.access").addFilter(CredentialRedactionFilter())
logging.getLogger("uvicorn.error").addFilter(CredentialRedactionFilter())
for handler in logging.getLogger().handlers:
    handler.addFilter(CredentialRedactionFilter())


@asynccontextmanager
async def lifespan(_: FastAPI):
    await connection_manager.start()
    await alert_monitor.start()
    try:
        yield
    finally:
        await alert_monitor.shutdown()
        await connection_manager.shutdown()


app = FastAPI(title="Smart Dorm Assistant API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=[
        "Authorization",
        "Content-Type",
        "X-Device-API-Key",
        "X-Device-Key",
        "X-Request-ID",
    ],
    expose_headers=["X-Request-ID", "Retry-After"],
    max_age=600,
)
install_exception_handlers(app)


@app.middleware("http")
async def request_context(request: Request, call_next):
    supplied_request_id = request.headers.get("X-Request-ID", "")
    request_id = (
        supplied_request_id
        if re.fullmatch(r"[A-Za-z0-9._-]{1,128}", supplied_request_id)
        else str(uuid4())
    )
    request.state.request_id = request_id
    started = time.perf_counter()
    content_length = request.headers.get("Content-Length")
    oversized = False
    if content_length:
        try:
            parsed_content_length = int(content_length)
            oversized = (
                parsed_content_length < 0
                or parsed_content_length > settings.max_request_bytes
            )
        except ValueError:
            oversized = True
    if oversized:
        response = JSONResponse(
            status_code=413,
            content={
                "error": {
                    "code": "REQUEST_TOO_LARGE",
                    "message": "The request body is too large.",
                    "details": None,
                }
            },
        )
    else:
        response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self' https://cdn.jsdelivr.net; "
        "script-src 'self' https://cdn.jsdelivr.net; "
        "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
        "img-src 'self' data: https://fastapi.tiangolo.com; "
        "frame-ancestors 'none'; base-uri 'none'"
        if request.url.path in {"/docs", "/redoc"}
        else "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    )
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Cross-Origin-Resource-Policy"] = "same-site"
    response.headers["X-Permitted-Cross-Domain-Policies"] = "none"
    response.headers["Permissions-Policy"] = (
        "camera=(), geolocation=(), microphone=()"
    )
    if settings.environment == "production" and request.url.scheme == "https":
        response.headers["Strict-Transport-Security"] = (
            "max-age=31536000; includeSubDomains"
        )
    if request.url.path.startswith("/auth/"):
        response.headers["Cache-Control"] = "no-store"
    elapsed_ms = (time.perf_counter() - started) * 1000
    log_method = (
        request_logger.debug
        if request.url.path in {"/api/device/readings", "/ingest", "/sensor-data"}
        else request_logger.info
    )
    log_method(
        "request method=%s path=%s status=%s duration_ms=%.1f request_id=%s",
        request.method,
        request.url.path,
        response.status_code,
        elapsed_ms,
        request_id,
    )
    return response


app.include_router(auth.router)
app.include_router(devices.router)
app.include_router(readings.router)
app.include_router(websockets.router)
app.include_router(alerts.router)
app.include_router(firmware.router)
app.include_router(onboarding.router)
app.include_router(sharing.router)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/ready")
def ready():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        raise AppError(503, "NOT_READY", "The database is unavailable.")
    return {"status": "ready"}


@app.get("/")
def home():
    return {"message": "Smart Dorm Assistant backend is running"}
