import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
import logging
import time

from fastapi import WebSocket

from app.config import settings
from app.utils.datetime import utc_now


logger = logging.getLogger("smart_dorm.websockets")


def _iso_timestamp(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


@dataclass
class ClientConnection:
    user_id: int
    device_id: int
    websocket: WebSocket
    last_activity: float


class DeviceConnectionManager:
    """In-memory device subscriptions for a single backend instance."""

    def __init__(self) -> None:
        self._connections: dict[int, dict[WebSocket, ClientConnection]] = {}
        self._lock = asyncio.Lock()
        self._heartbeat_task: asyncio.Task | None = None

    async def start(self) -> None:
        if self._heartbeat_task and not self._heartbeat_task.done():
            return
        self._heartbeat_task = asyncio.create_task(self._heartbeat_loop())

    async def shutdown(self) -> None:
        task = self._heartbeat_task
        self._heartbeat_task = None
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        async with self._lock:
            connections = [
                connection
                for device_connections in self._connections.values()
                for connection in device_connections.values()
            ]
            self._connections.clear()
        await asyncio.gather(
            *(
                connection.websocket.close(
                    code=1001,
                    reason="Backend shutting down",
                )
                for connection in connections
            ),
            return_exceptions=True,
        )

    async def connect(
        self,
        user_id: int,
        device_id: int,
        websocket: WebSocket,
    ) -> None:
        await websocket.accept(subprotocol="smart-dorm-ticket")
        connection = ClientConnection(
            user_id=user_id,
            device_id=device_id,
            websocket=websocket,
            last_activity=time.monotonic(),
        )
        async with self._lock:
            self._connections.setdefault(device_id, {})[websocket] = connection
        try:
            await websocket.send_json({
                "type": "connection_status",
                "status": "connected",
            })
        except Exception:
            await self.disconnect(device_id, websocket)
            await websocket.close(code=1011, reason="Connection initialization failed")
            raise

    async def disconnect(self, device_id: int, websocket: WebSocket) -> None:
        async with self._lock:
            device_connections = self._connections.get(device_id)
            if not device_connections:
                return
            device_connections.pop(websocket, None)
            if not device_connections:
                self._connections.pop(device_id, None)

    async def mark_activity(self, device_id: int, websocket: WebSocket) -> None:
        async with self._lock:
            connection = self._connections.get(device_id, {}).get(websocket)
            if connection:
                connection.last_activity = time.monotonic()

    async def connection_count(self, device_id: int) -> int:
        async with self._lock:
            return len(self._connections.get(device_id, {}))

    async def broadcast_reading(self, device_id: int, payload: dict) -> None:
        await self._broadcast(device_id, payload)

    async def broadcast_device_status(self, device_id: int, payload: dict) -> None:
        await self._broadcast(device_id, payload)

    async def broadcast_alert(self, device_id: int, payload: dict) -> None:
        await self._broadcast(device_id, payload)

    async def broadcast_firmware_update(self, device_id: int, payload: dict) -> None:
        await self._broadcast(device_id, payload)

    async def _broadcast(self, device_id: int, payload: dict) -> None:
        async with self._lock:
            connections = list(self._connections.get(device_id, {}).values())
        if not connections:
            return
        results = await asyncio.gather(
            *(connection.websocket.send_json(payload) for connection in connections),
            return_exceptions=True,
        )
        failed = [
            connection
            for connection, result in zip(connections, results, strict=True)
            if isinstance(result, Exception)
        ]
        for connection in failed:
            logger.warning(
                "websocket_send_failed device_id=%s user_id=%s",
                connection.device_id,
                connection.user_id,
            )
            await self.disconnect(connection.device_id, connection.websocket)

    async def close_device(
        self,
        device_id: int,
        *,
        code: int,
        reason: str,
        status: str,
    ) -> None:
        await self.broadcast_device_status(device_id, {
            "type": "device_status",
            "status": status,
            "last_seen": None,
        })
        async with self._lock:
            connections = list(self._connections.pop(device_id, {}).values())
        await asyncio.gather(
            *(
                connection.websocket.close(code=code, reason=reason)
                for connection in connections
            ),
            return_exceptions=True,
        )

    async def heartbeat_once(self, now: float | None = None) -> None:
        current = time.monotonic() if now is None else now
        async with self._lock:
            connections = [
                connection
                for device_connections in self._connections.values()
                for connection in device_connections.values()
            ]
        stale = [
            connection
            for connection in connections
            if current - connection.last_activity > settings.websocket_stale_seconds
        ]
        healthy = [
            connection
            for connection in connections
            if connection not in stale
        ]
        heartbeat = {
            "type": "heartbeat",
            "timestamp": _iso_timestamp(utc_now()),
        }
        results = await asyncio.gather(
            *(connection.websocket.send_json(heartbeat) for connection in healthy),
            return_exceptions=True,
        )
        failed = [
            connection
            for connection, result in zip(healthy, results, strict=True)
            if isinstance(result, Exception)
        ]
        for connection in stale:
            await connection.websocket.close(code=1001, reason="Connection stale")
        for connection in failed:
            await connection.websocket.close(code=1011, reason="Heartbeat failed")
        for connection in [*stale, *failed]:
            await self.disconnect(connection.device_id, connection.websocket)

    async def _heartbeat_loop(self) -> None:
        while True:
            await asyncio.sleep(settings.websocket_heartbeat_seconds)
            try:
                await self.heartbeat_once()
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("websocket_heartbeat_failed")


connection_manager = DeviceConnectionManager()


def sensor_reading_message(reading, device) -> dict:
    return {
        "type": "sensor_reading",
        "device_id": reading.device_id,
        "reading": {
            "id": reading.id,
            "temperature": reading.temperature,
            "humidity": reading.humidity,
            "light": reading.light,
            "noise": reading.noise,
            "wifi_rssi": reading.wifi_rssi,
            "uptime_seconds": reading.uptime_seconds,
            "event_id": reading.event_id,
            "device_sequence": reading.device_sequence,
            "captured_at": (
                _iso_timestamp(reading.captured_at)
                if reading.captured_at is not None
                else None
            ),
            "time_trusted": reading.time_trusted,
            "schema_version": reading.schema_version,
            "retry_count": reading.retry_count,
            "firmware_version": device.firmware_version,
            "timestamp": _iso_timestamp(reading.timestamp),
            "device_id": reading.device_id,
        },
    }


def online_status_message(device) -> dict:
    return {
        "type": "device_status",
        "status": "online",
        "last_seen": _iso_timestamp(device.last_seen),
    }
