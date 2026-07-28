from contextlib import asynccontextmanager
import logging
import re
import time
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.config import settings
from app.database import engine
from app.exceptions import AppError, install_exception_handlers
from app.routers import alerts, auth, devices, firmware, readings, websockets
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
        if redacted != rendered:
            record.msg = redacted
            record.args = ()
        return True


request_logger = logging.getLogger("smart_dorm.requests")
logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
logging.getLogger("uvicorn.access").addFilter(CredentialRedactionFilter())
logging.getLogger("uvicorn.error").addFilter(CredentialRedactionFilter())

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
    allow_methods=["*"],
    allow_headers=["*"],
)
install_exception_handlers(app)


@app.middleware("http")
async def request_context(request: Request, call_next):
    request_id = request.headers.get("X-Request-ID") or str(uuid4())
    request.state.request_id = request_id
    started = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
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
