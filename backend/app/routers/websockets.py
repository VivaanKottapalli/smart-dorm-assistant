import logging

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app.config import settings
from app.dependencies import get_db
from app.models import Device, DeviceMembership
from app.security import decode_websocket_ticket
from app.services.websockets import connection_manager

logger = logging.getLogger("smart_dorm.websockets")
router = APIRouter(tags=["WebSockets"])

WS_UNAUTHORIZED = 4401
WS_FORBIDDEN = 4403
WS_NOT_FOUND = 4404


async def _reject(websocket: WebSocket, code: int, reason: str) -> None:
    await websocket.accept()
    await websocket.close(code=code, reason=reason)


def _ticket_from_subprotocol(websocket: WebSocket) -> str:
    protocols = [
        protocol.strip()
        for protocol in websocket.headers.get("sec-websocket-protocol", "").split(",")
        if protocol.strip()
    ]
    if len(protocols) != 2 or protocols[0] != "smart-dorm-ticket":
        return ""
    return protocols[1]


@router.websocket("/ws/devices/{device_id}")
async def device_readings_socket(
    websocket: WebSocket,
    device_id: int,
    db: Session = Depends(get_db),
):
    origin = websocket.headers.get("origin")
    if origin and origin not in settings.cors_origins:
        await _reject(websocket, WS_FORBIDDEN, "Origin not allowed")
        return

    claims = decode_websocket_ticket(_ticket_from_subprotocol(websocket))
    if claims is None or claims["device_id"] != device_id:
        await _reject(websocket, WS_UNAUTHORIZED, "Invalid or expired ticket")
        return

    device = db.get(Device, device_id)
    if device is None:
        await _reject(websocket, WS_NOT_FOUND, "Device not found")
        return
    has_membership = (
        db.query(DeviceMembership.id)
        .filter(
            DeviceMembership.device_id == device_id,
            DeviceMembership.user_id == claims["user_id"],
        )
        .first()
        is not None
    )
    if device.owner_id != claims["user_id"] and not has_membership:
        await _reject(websocket, WS_FORBIDDEN, "Device access denied")
        return
    if not device.is_enabled:
        await _reject(websocket, WS_FORBIDDEN, "Device disabled")
        return

    await connection_manager.connect(claims["user_id"], device_id, websocket)
    try:
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break
            await connection_manager.mark_activity(device_id, websocket)
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.warning(
            "websocket_receive_failed device_id=%s user_id=%s",
            device_id,
            claims["user_id"],
        )
    finally:
        await connection_manager.disconnect(device_id, websocket)
