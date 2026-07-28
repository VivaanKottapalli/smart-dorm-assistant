from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy.orm import Session

from app.alert_types import AlertStatus, AlertType
from app.dependencies import get_current_user, get_db
from app.models import Alert, User
from app.schemas import (
    AlertPreferencePublic,
    AlertPreferenceUpdate,
    AlertPublic,
    UnreadAlertCount,
)
from app.services.alerts import (
    acknowledge_alert,
    alert_payload,
    broadcast_alert_events,
    list_alert_preferences,
    list_owned_alerts,
    mark_alert_read,
    mark_all_alerts_read,
    unread_count,
    update_alert_preference,
)
from app.services.readings import authenticate_device


router = APIRouter(tags=["Alerts"])


@router.get("/alerts", response_model=list[AlertPublic])
def list_alerts(
    status: AlertStatus | None = Query(default=None),
    device_id: int | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return list_owned_alerts(
        db,
        user,
        status=status,
        device_id=device_id,
        limit=limit,
    )


@router.get("/alerts/unread-count", response_model=UnreadAlertCount)
def get_unread_count(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return {"unread_count": unread_count(db, user)}


@router.post("/alerts/read-all")
def read_all_alerts(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return {"updated": mark_all_alerts_read(db, user)}


@router.post("/alerts/{alert_id}/read", response_model=AlertPublic)
def read_alert(
    alert_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return alert_payload(mark_alert_read(db, user, alert_id))


@router.post("/alerts/{alert_id}/acknowledge", response_model=AlertPublic)
async def acknowledge(
    alert_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    event = acknowledge_alert(db, user, alert_id)
    await broadcast_alert_events([event])
    return alert_payload(event.alert)


@router.get(
    "/devices/{device_id}/alert-preferences",
    response_model=list[AlertPreferencePublic],
)
def get_alert_preferences(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return list_alert_preferences(db, user, device_id)


@router.put(
    "/devices/{device_id}/alert-preferences/{alert_type}",
    response_model=AlertPreferencePublic,
)
def put_alert_preference(
    device_id: int,
    alert_type: AlertType,
    data: AlertPreferenceUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return update_alert_preference(db, user, device_id, alert_type, data)


@router.get("/api/device/alerts/primary", include_in_schema=True)
def primary_device_alert(
    x_device_api_key: str | None = Header(default=None, alias="X-Device-API-Key"),
    x_device_key: str | None = Header(default=None, alias="X-Device-Key"),
    db: Session = Depends(get_db),
):
    device = authenticate_device(db, x_device_api_key or x_device_key)
    alert = (
        db.query(Alert)
        .filter(
            Alert.device_id == device.id,
            Alert.status.in_([
                AlertStatus.ACTIVE.value,
                AlertStatus.ACKNOWLEDGED.value,
            ]),
        )
        .order_by(Alert.started_at.asc(), Alert.id.asc())
        .first()
    )
    if alert is None:
        return {"alert": None}
    return {
        "alert": {
            "type": alert.alert_type,
            "message": alert.message,
            "value": alert.trigger_value,
        }
    }
