import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session, joinedload

from app.alert_types import (
    DEFAULT_ALERT_RULES,
    AlertStatus,
    AlertType,
)
from app.config import settings
from app.database import SessionLocal
from app.models import Alert, AlertPreference, Device, SensorReading, User
from app.schemas import AlertPreferenceUpdate
from app.services.devices import accessible_device_ids, manageable_device
from app.services.websockets import connection_manager
from app.utils.datetime import utc_now

logger = logging.getLogger("smart_dorm.alerts")


@dataclass(frozen=True)
class AlertEvent:
    event_type: str
    alert: Alert
    payload: dict | None = None


def _aware(value: datetime | None) -> datetime | None:
    if value is None or value.tzinfo is not None:
        return value
    return value.replace(tzinfo=timezone.utc)


def ensure_alert_preferences(
    db: Session,
    device: Device,
    *,
    commit: bool = True,
) -> list[AlertPreference]:
    existing = {
        AlertType(row.alert_type): row
        for row in db.query(AlertPreference)
        .filter(AlertPreference.device_id == device.id)
        .all()
    }
    changed = False
    for alert_type, defaults in DEFAULT_ALERT_RULES.items():
        if alert_type in existing:
            continue
        preference = AlertPreference(
            device_id=device.id,
            alert_type=alert_type.value,
            **defaults,
        )
        db.add(preference)
        existing[alert_type] = preference
        changed = True
    if changed:
        if commit:
            db.commit()
        else:
            db.flush()
    return sorted(existing.values(), key=lambda item: item.alert_type)


def list_alert_preferences(
    db: Session,
    user: User,
    device_id: int,
) -> list[AlertPreference]:
    device = manageable_device(db, user, device_id)
    return ensure_alert_preferences(db, device)


def update_alert_preference(
    db: Session,
    user: User,
    device_id: int,
    alert_type: AlertType,
    data: AlertPreferenceUpdate,
) -> AlertPreference:
    device = manageable_device(db, user, device_id)
    ensure_alert_preferences(db, device)
    preference = (
        db.query(AlertPreference)
        .filter(
            AlertPreference.device_id == device.id,
            AlertPreference.alert_type == alert_type.value,
        )
        .one()
    )
    values = data.model_dump(exclude_unset=True)
    for field, value in values.items():
        setattr(preference, field, value)
    high_threshold_types = {
        AlertType.HIGH_TEMPERATURE,
        AlertType.HIGH_HUMIDITY,
        AlertType.HIGH_NOISE,
        AlertType.REPEATED_UPLOAD_FAILURE,
    }
    low_threshold_types = {
        AlertType.LOW_TEMPERATURE,
        AlertType.LOW_HUMIDITY,
        AlertType.LOW_ENVIRONMENT_SCORE,
    }
    if alert_type in high_threshold_types and preference.threshold_max is None:
        from app.exceptions import AppError

        raise AppError(
            422,
            "MISSING_ALERT_THRESHOLD",
            "This alert type requires a maximum threshold.",
        )
    if alert_type in low_threshold_types and preference.threshold_min is None:
        from app.exceptions import AppError

        raise AppError(
            422,
            "MISSING_ALERT_THRESHOLD",
            "This alert type requires a minimum threshold.",
        )
    if (
        alert_type == AlertType.LIGHT_OUTSIDE_RANGE
        and (
            preference.threshold_min is None
            or preference.threshold_max is None
        )
    ):
        from app.exceptions import AppError

        raise AppError(
            422,
            "MISSING_ALERT_THRESHOLD",
            "The light-range alert requires minimum and maximum thresholds.",
        )
    if (
        preference.threshold_min is not None
        and preference.threshold_max is not None
        and preference.threshold_min >= preference.threshold_max
    ):
        from app.exceptions import AppError

        raise AppError(
            422,
            "INVALID_ALERT_THRESHOLDS",
            "The minimum threshold must be lower than the maximum threshold.",
        )
    db.commit()
    db.refresh(preference)
    return preference


def environment_score(reading: SensorReading) -> float:
    score = 100.0
    if reading.temperature < 68:
        score -= min(35.0, (68 - reading.temperature) * 3.9)
    elif reading.temperature > 75:
        score -= min(35.0, (reading.temperature - 75) * 3.9)
    if reading.humidity < 35:
        score -= min(30.0, (35 - reading.humidity) * 1.5)
    elif reading.humidity > 60:
        score -= min(30.0, (reading.humidity - 60) * 1.5)
    if reading.light < 80:
        score -= min(20.0, (80 - reading.light) / 4)
    if reading.noise > 45:
        score -= min(25.0, (reading.noise - 45) * 1.25)
    return max(0.0, min(100.0, score))


def _value_for(
    alert_type: AlertType,
    reading: SensorReading,
) -> float | None:
    if alert_type in {AlertType.HIGH_TEMPERATURE, AlertType.LOW_TEMPERATURE}:
        return reading.temperature
    if alert_type in {AlertType.HIGH_HUMIDITY, AlertType.LOW_HUMIDITY}:
        return reading.humidity
    if alert_type == AlertType.HIGH_NOISE:
        return reading.noise
    if alert_type == AlertType.LIGHT_OUTSIDE_RANGE:
        return reading.light
    if alert_type == AlertType.LOW_ENVIRONMENT_SCORE:
        return environment_score(reading)
    if alert_type == AlertType.REPEATED_UPLOAD_FAILURE:
        return float(reading.retry_count)
    return None


def _condition_state(
    alert_type: AlertType,
    value: float,
    preference: AlertPreference,
) -> tuple[str, float | None]:
    hysteresis = preference.hysteresis
    if alert_type in {
        AlertType.HIGH_TEMPERATURE,
        AlertType.HIGH_HUMIDITY,
        AlertType.HIGH_NOISE,
    }:
        threshold = preference.threshold_max
        if value > threshold:
            return "violating", threshold
        if value <= threshold - hysteresis:
            return "recovered", threshold
        return "hold", threshold
    if alert_type == AlertType.REPEATED_UPLOAD_FAILURE:
        threshold = preference.threshold_max
        if value >= threshold:
            return "violating", threshold
        if value <= max(0, threshold - hysteresis):
            return "recovered", threshold
        return "hold", threshold
    if alert_type in {
        AlertType.LOW_TEMPERATURE,
        AlertType.LOW_HUMIDITY,
        AlertType.LOW_ENVIRONMENT_SCORE,
    }:
        threshold = preference.threshold_min
        if value < threshold:
            return "violating", threshold
        if value >= threshold + hysteresis:
            return "recovered", threshold
        return "hold", threshold
    if alert_type == AlertType.LIGHT_OUTSIDE_RANGE:
        minimum = preference.threshold_min
        maximum = preference.threshold_max
        if value < minimum:
            return "violating", minimum
        if value > maximum:
            return "violating", maximum
        if minimum + hysteresis <= value <= maximum - hysteresis:
            return "recovered", None
        return "hold", None
    return "recovered", None


def _open_alert(
    db: Session,
    device_id: int,
    alert_type: AlertType,
) -> Alert | None:
    return (
        db.query(Alert)
        .filter(
            Alert.device_id == device_id,
            Alert.alert_type == alert_type.value,
            Alert.active_key == "open",
        )
        .one_or_none()
    )


def _message(alert_type: AlertType, value: float | None) -> str:
    labels = {
        AlertType.HIGH_TEMPERATURE: "Temperature is above your preferred range.",
        AlertType.LOW_TEMPERATURE: "Temperature is below your preferred range.",
        AlertType.HIGH_HUMIDITY: "Humidity is above your preferred range.",
        AlertType.LOW_HUMIDITY: "Humidity is below your preferred range.",
        AlertType.HIGH_NOISE: "Noise has remained above your configured limit.",
        AlertType.LIGHT_OUTSIDE_RANGE: "Lighting is outside your preferred range.",
        AlertType.LOW_ENVIRONMENT_SCORE: "The room environment score is low.",
        AlertType.DEVICE_OFFLINE: "The monitor has missed its expected reports.",
        AlertType.REPEATED_UPLOAD_FAILURE: "The monitor reported repeated upload failures.",
        AlertType.FIRMWARE_UPDATE_AVAILABLE: "A compatible firmware update is available.",
    }
    return labels[alert_type]


def _evaluate_state(
    db: Session,
    device: Device,
    preference: AlertPreference,
    state: str,
    value: float | None,
    threshold: float | None,
    now: datetime,
) -> AlertEvent | None:
    alert_type = AlertType(preference.alert_type)
    open_alert = _open_alert(db, device.id, alert_type)

    if not preference.enabled:
        state = "recovered"

    if state == "hold":
        return None

    if state == "recovered":
        preference.violation_started_at = None
        if open_alert is None:
            return None
        open_alert.status = AlertStatus.RESOLVED.value
        open_alert.active_key = None
        open_alert.resolved_at = now
        open_alert.last_triggered_at = now
        preference.last_resolved_at = now
        db.commit()
        db.refresh(open_alert)
        return AlertEvent("alert_resolved", open_alert)

    if open_alert is not None:
        open_alert.last_triggered_at = now
        open_alert.trigger_value = value
        open_alert.threshold = threshold
        open_alert.message = _message(alert_type, value)
        db.commit()
        db.refresh(open_alert)
        return AlertEvent("alert_update", open_alert)

    if preference.violation_started_at is None:
        preference.violation_started_at = now
        db.commit()
    violation_started_at = _aware(preference.violation_started_at)
    if now - violation_started_at < timedelta(
        seconds=preference.minimum_violation_seconds
    ):
        return None
    last_resolved_at = _aware(preference.last_resolved_at)
    if (
        last_resolved_at is not None
        and now - last_resolved_at < timedelta(seconds=preference.cooldown_seconds)
    ):
        return None

    alert = Alert(
        device_id=device.id,
        alert_type=alert_type.value,
        status=AlertStatus.ACTIVE.value,
        active_key="open",
        started_at=violation_started_at,
        last_triggered_at=now,
        trigger_value=value,
        threshold=threshold,
        message=_message(alert_type, value),
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)
    return AlertEvent("alert_new", alert)


def evaluate_reading_alerts(
    db: Session,
    device: Device,
    reading: SensorReading,
    *,
    evaluated_at: datetime | None = None,
) -> list[AlertEvent]:
    now = evaluated_at or utc_now()
    preferences = ensure_alert_preferences(db, device)
    events = []
    reading_types = {
        AlertType.HIGH_TEMPERATURE,
        AlertType.LOW_TEMPERATURE,
        AlertType.HIGH_HUMIDITY,
        AlertType.LOW_HUMIDITY,
        AlertType.HIGH_NOISE,
        AlertType.LIGHT_OUTSIDE_RANGE,
        AlertType.LOW_ENVIRONMENT_SCORE,
        AlertType.REPEATED_UPLOAD_FAILURE,
    }
    for preference in preferences:
        alert_type = AlertType(preference.alert_type)
        if alert_type not in reading_types:
            continue
        value = _value_for(alert_type, reading)
        state, threshold = _condition_state(alert_type, value, preference)
        event = _evaluate_state(
            db,
            device,
            preference,
            state,
            value,
            threshold,
            now,
        )
        if event is not None:
            events.append(event)

    offline_preference = next(
        item
        for item in preferences
        if item.alert_type == AlertType.DEVICE_OFFLINE.value
    )
    offline_event = _evaluate_state(
        db,
        device,
        offline_preference,
        "recovered",
        0,
        float(device.online_threshold_seconds),
        now,
    )
    if offline_event is not None:
        events.append(offline_event)

    try:
        from app.services.firmware import compatible_update_available

        firmware_preference = next(
            item
            for item in preferences
            if item.alert_type == AlertType.FIRMWARE_UPDATE_AVAILABLE.value
        )
        firmware_event = _evaluate_state(
            db,
            device,
            firmware_preference,
            "violating" if compatible_update_available(db, device) else "recovered",
            None,
            None,
            now,
        )
        if firmware_event is not None:
            events.append(firmware_event)
    except ImportError:
        logger.debug("firmware_alert_evaluator_unavailable")
    return events


def evaluate_boolean_alert(
    db: Session,
    device: Device,
    alert_type: AlertType,
    violating: bool,
    *,
    value: float | None = None,
    threshold: float | None = None,
    evaluated_at: datetime | None = None,
) -> AlertEvent | None:
    now = evaluated_at or utc_now()
    preferences = ensure_alert_preferences(db, device)
    preference = next(
        item for item in preferences if item.alert_type == alert_type.value
    )
    return _evaluate_state(
        db,
        device,
        preference,
        "violating" if violating else "recovered",
        value,
        threshold,
        now,
    )


def alert_payload(alert: Alert) -> dict:
    return {
        "id": alert.id,
        "device_id": alert.device_id,
        "device_name": alert.device.name,
        "alert_type": alert.alert_type,
        "status": alert.status,
        "started_at": alert.started_at,
        "last_triggered_at": alert.last_triggered_at,
        "resolved_at": alert.resolved_at,
        "acknowledged_at": alert.acknowledged_at,
        "read_at": alert.read_at,
        "trigger_value": alert.trigger_value,
        "threshold": alert.threshold,
        "message": alert.message,
    }


def list_owned_alerts(
    db: Session,
    user: User,
    *,
    status: AlertStatus | None,
    device_id: int | None,
    limit: int,
) -> list[dict]:
    query = (
        db.query(Alert)
        .options(joinedload(Alert.device))
        .join(Device)
        .filter(
            Device.id.in_(
                accessible_device_ids(
                    db,
                    user,
                    roles={"owner", "manager"},
                )
            )
        )
    )
    if status is not None:
        query = query.filter(Alert.status == status.value)
    if device_id is not None:
        manageable_device(db, user, device_id)
        query = query.filter(Alert.device_id == device_id)
    alerts = query.order_by(
        Alert.last_triggered_at.desc(),
        Alert.id.desc(),
    ).limit(limit).all()
    return [alert_payload(alert) for alert in alerts]


def owned_alert(db: Session, user: User, alert_id: int) -> Alert:
    from app.exceptions import AppError

    alert = db.get(Alert, alert_id)
    if alert is None:
        raise AppError(404, "ALERT_NOT_FOUND", "The alert could not be found.")
    manageable_device(db, user, alert.device_id)
    return alert


def acknowledge_alert(
    db: Session,
    user: User,
    alert_id: int,
) -> AlertEvent:
    alert = owned_alert(db, user, alert_id)
    if alert.status == AlertStatus.RESOLVED.value:
        from app.exceptions import AppError

        raise AppError(409, "ALERT_RESOLVED", "A resolved alert cannot be acknowledged.")
    now = utc_now()
    alert.status = AlertStatus.ACKNOWLEDGED.value
    alert.acknowledged_at = now
    alert.read_at = alert.read_at or now
    db.commit()
    db.refresh(alert)
    return AlertEvent("alert_acknowledged", alert)


def mark_alert_read(db: Session, user: User, alert_id: int) -> Alert:
    alert = owned_alert(db, user, alert_id)
    if alert.read_at is None:
        alert.read_at = utc_now()
        db.commit()
        db.refresh(alert)
    return alert


def mark_all_alerts_read(db: Session, user: User) -> int:
    now = utc_now()
    rows = (
        db.query(Alert)
        .filter(
            Alert.device_id.in_(
                accessible_device_ids(
                    db,
                    user,
                    roles={"owner", "manager"},
                )
            ),
            Alert.read_at.is_(None),
        )
        .update({Alert.read_at: now}, synchronize_session=False)
    )
    db.commit()
    return rows


def unread_count(db: Session, user: User) -> int:
    return (
        db.query(Alert)
        .join(Device)
        .filter(
            Device.id.in_(
                accessible_device_ids(
                    db,
                    user,
                    roles={"owner", "manager"},
                )
            ),
            Alert.read_at.is_(None),
        )
        .count()
    )


async def broadcast_alert_events(events: list[AlertEvent]) -> None:
    for event in events:
        payload = event.payload or alert_payload(event.alert)
        await connection_manager.broadcast_alert(
            payload["device_id"],
            {
                "type": event.event_type,
                "alert": {
                    **payload,
                    "started_at": payload["started_at"].isoformat(),
                    "last_triggered_at": payload["last_triggered_at"].isoformat(),
                    "resolved_at": (
                        payload["resolved_at"].isoformat()
                        if payload["resolved_at"]
                        else None
                    ),
                    "acknowledged_at": (
                        payload["acknowledged_at"].isoformat()
                        if payload["acknowledged_at"]
                        else None
                    ),
                    "read_at": (
                        payload["read_at"].isoformat() if payload["read_at"] else None
                    ),
                },
            },
        )


def scan_offline_alerts() -> list[AlertEvent]:
    events = []
    now = utc_now()
    with SessionLocal() as db:
        devices = (
            db.query(Device)
            .filter(Device.is_enabled.is_(True), Device.last_seen.is_not(None))
            .all()
        )
        for device in devices:
            last_seen = _aware(device.last_seen)
            grace_seconds = device.online_threshold_seconds
            age_seconds = max(0.0, (now - last_seen).total_seconds())
            event = evaluate_boolean_alert(
                db,
                device,
                AlertType.DEVICE_OFFLINE,
                age_seconds > grace_seconds,
                value=age_seconds,
                threshold=float(grace_seconds),
                evaluated_at=now,
            )
            if event is not None:
                events.append(event)
        # Commits during later evaluations expire earlier ORM instances. Take
        # immutable payload snapshots while this scanner-owned session is open
        # so asynchronous broadcasting never dereferences detached objects.
        events = [
            AlertEvent(event.event_type, event.alert, alert_payload(event.alert))
            for event in events
        ]
    return events


class AlertMonitor:
    def __init__(self) -> None:
        self._task: asyncio.Task | None = None

    async def start(self) -> None:
        if self._task and not self._task.done():
            return
        self._task = asyncio.create_task(self._run())

    async def shutdown(self) -> None:
        task = self._task
        self._task = None
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    async def _run(self) -> None:
        while True:
            await asyncio.sleep(settings.alert_offline_scan_seconds)
            try:
                await broadcast_alert_events(scan_offline_alerts())
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("offline_alert_scan_failed")


alert_monitor = AlertMonitor()
