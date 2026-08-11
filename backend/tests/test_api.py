import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock

import pytest
from fastapi import WebSocketDisconnect
from sqlalchemy.exc import SQLAlchemyError

from app.database import SessionLocal
from app.models import Device, SensorReading
from app.security import create_websocket_ticket, hash_device_api_key
from app.services.websockets import DeviceConnectionManager, connection_manager


def register(client, username="alice", email="alice@example.com"):
    response = client.post("/auth/register", json={
        "username": username, "email": email, "password": "password123"
    })
    return response


def auth_header(response):
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def create_device(client, headers, name="Room Sensor"):
    return client.post("/devices", headers=headers, json={
        "name": name, "location": "Dorm 101", "device_type": "ESP32"
    })


def ingest(client, api_key, **overrides):
    payload = {
        "temperature": 72,
        "humidity": 50,
        "light": 400,
        "noise": 30,
        **overrides,
    }
    return client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": api_key},
        json=payload,
    )


def websocket_ticket(client, headers, device_id):
    response = client.post(f"/devices/{device_id}/ws-ticket", headers=headers)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["expires_in_seconds"] <= 30
    return response.json()["ticket"]


def test_health(client):
    response = client.get("/health")
    assert response.json() == {"status": "ok"}
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert "camera=()" in response.headers["permissions-policy"]
    assert client.get("/ready").json() == {"status": "ready"}


def test_registration_duplicate_login_and_invalid_login(client):
    registered = register(client)
    assert registered.status_code == 201
    assert registered.headers["cache-control"] == "no-store"
    assert client.post("/auth/register", json={
        "username": "other", "email": "alice@example.com", "password": "password123"
    }).status_code == 409
    conflict = client.post("/auth/register", json={
        "username": "another", "email": "alice@example.com", "password": "password123"
    })
    assert conflict.json()["error"]["code"] == "ACCOUNT_CONFLICT"
    login = client.post("/auth/login", json={
        "email": "alice@example.com", "password": "password123"
    })
    assert login.status_code == 200
    assert login.json()["access_token"]
    assert client.post("/auth/login", json={
        "email": "alice@example.com", "password": "wrongpass"
    }).status_code == 401
    oversized = client.post("/auth/login", json={
        "email": "alice@example.com", "password": "é" * 40
    })
    assert oversized.status_code == 422


def test_protected_route_requires_token(client):
    response = client.get("/devices", headers={"Authorization": "Bearer invalid"})
    assert response.status_code == 401
    assert response.json() == {
        "error": {
            "code": "INVALID_TOKEN",
            "message": "Invalid or expired access token.",
            "details": None,
        }
    }


def test_device_creation_and_cross_user_access(client):
    alice = auth_header(register(client))
    device = create_device(client, alice)
    assert device.status_code == 201
    assert device.headers["cache-control"] == "no-store"
    assert device.json()["api_key"].startswith("sda_")
    assert device.json()["device_type"] == "ESP32"
    assert device.json()["status"] == "never_connected"
    assert device.json()["online_threshold_seconds"] == 30
    assert "api_key_hash" not in device.json()
    with SessionLocal() as db:
        stored = db.get(Device, device.json()["id"])
        assert stored.api_key_hash == hash_device_api_key(device.json()["api_key"])
        assert stored.api_key_hash != device.json()["api_key"]
    listed = client.get("/devices", headers=alice).json()
    assert listed[0]["firmware_version"] is None
    assert "api_key" not in listed[0]
    bob = auth_header(register(client, "bob", "bob@example.com"))
    denied = client.get(f"/devices/{device.json()['id']}", headers=bob)
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "DEVICE_FORBIDDEN"


def test_device_provisioning_credential_verification(client):
    headers = auth_header(register(client))
    created = create_device(client, headers).json()

    verified = client.get(
        "/api/device/config",
        headers={"X-Device-API-Key": created["api_key"]},
    )
    assert verified.status_code == 200
    assert verified.headers["cache-control"] == "no-store"
    assert verified.json() == {
        "device_id": created["id"],
        "device_name": "Room Sensor",
        "hardware_model": "esp32-generic",
        "expected_reporting_interval_seconds": 5,
    }
    assert client.get(
        "/api/device/config",
        headers={"X-Device-API-Key": "sda_invalid_key_value"},
    ).status_code == 401

    client.post(f"/devices/{created['id']}/disable", headers=headers)
    assert client.get(
        "/api/device/config",
        headers={"X-Device-API-Key": created["api_key"]},
    ).status_code == 403


def test_device_creation_validation_rename_and_delete(client):
    headers = auth_header(register(client))
    assert client.post("/devices", headers=headers, json={
        "name": "   ", "location": "Dorm 101", "device_type": "ESP32"
    }).status_code == 422
    assert client.post("/devices", headers=headers, json={
        "name": "Desk Monitor", "location": "", "device_type": "ESP32"
    }).status_code == 422
    assert client.post("/devices", headers=headers, json={
        "name": "Desk Monitor", "location": "Dorm 101", "device_type": "Other"
    }).status_code == 422

    created = create_device(client, headers).json()
    renamed = client.patch(
        f"/devices/{created['id']}",
        headers=headers,
        json={
            "name": "Focus Monitor",
            "location": "Library Desk",
            "device_type": "ESP32",
        },
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Focus Monitor"
    assert renamed.json()["location"] == "Library Desk"
    assert client.delete(
        f"/devices/{created['id']}", headers=headers
    ).status_code == 204
    assert client.get("/devices", headers=headers).json() == []


def test_invalid_key_successful_ingestion_latest_and_stats(client):
    headers = auth_header(register(client))
    created = create_device(client, headers).json()
    payload = {
        "temperature": 72,
        "humidity": 50,
        "light": 400,
        "noise": 30,
        "wifi_rssi": -54,
        "uptime_seconds": 86400,
        "firmware_version": "1.2.0",
    }
    assert client.post("/api/device/readings", headers={
        "X-Device-API-Key": "bad"
    }, json=payload).status_code == 401
    ingested = client.post("/api/device/readings", headers={
        "X-Device-API-Key": created["api_key"]
    }, json=payload)
    assert ingested.status_code == 201
    device_id = created["id"]
    assert ingested.json()["device_id"] == device_id
    stored_device = client.get(f"/devices/{device_id}", headers=headers).json()
    assert stored_device["wifi_rssi"] == -54
    assert stored_device["uptime_seconds"] == 86400
    assert stored_device["firmware_version"] == "1.2.0"
    assert stored_device["last_seen"] is not None
    assert stored_device["status"] == "online"
    assert client.get(
        f"/devices/{device_id}/readings/latest", headers=headers
    ).json()["temperature"] == 72
    stats = client.get(f"/devices/{device_id}/stats", headers=headers).json()
    assert stats["count"] == 1
    assert stats["temperature"] == {"avg": 72.0, "min": 72.0, "max": 72.0}


def test_device_status_respects_reporting_interval(client):
    headers = auth_header(register(client))
    created = create_device(client, headers).json()
    with SessionLocal() as db:
        device = db.get(Device, created["id"])
        device.expected_reporting_interval_seconds = 60
        device.last_seen = datetime.now(timezone.utc) - timedelta(seconds=90)
        db.commit()

    public = client.get(f"/devices/{created['id']}", headers=headers).json()
    assert public["online_threshold_seconds"] == 180
    assert public["status"] == "online"

    with SessionLocal() as db:
        device = db.get(Device, created["id"])
        device.last_seen = datetime.now(timezone.utc) - timedelta(seconds=181)
        db.commit()

    assert client.get(
        f"/devices/{created['id']}", headers=headers
    ).json()["status"] == "offline"


def test_empty_device_history(client):
    headers = auth_header(register(client))
    device_id = create_device(client, headers).json()["id"]
    assert client.get(f"/devices/{device_id}/history?range=24h", headers=headers).json() == []
    assert client.get(f"/devices/{device_id}/latest", headers=headers).json() is None
    summary = client.get(
        f"/devices/{device_id}/readings/summary", headers=headers
    ).json()
    assert summary["latest"] is None
    assert summary["count"] == 0
    assert summary["temperature"] == {
        "average": None,
        "minimum": None,
        "maximum": None,
    }


def test_each_user_lists_only_their_own_devices(client):
    alice = auth_header(register(client))
    alice_device = create_device(client, alice, "Alice Monitor").json()
    bob = auth_header(register(client, "bob", "bob@example.com"))
    bob_device = create_device(client, bob, "Bob Monitor").json()

    assert [device["id"] for device in client.get("/devices", headers=alice).json()] == [
        alice_device["id"]
    ]
    assert [device["id"] for device in client.get("/devices", headers=bob).json()] == [
        bob_device["id"]
    ]


def test_legacy_device_header_remains_compatible(client):
    headers = auth_header(register(client))
    created = create_device(client, headers).json()
    response = client.post(
        "/ingest",
        headers={"X-Device-Key": created["api_key"]},
        json={"temperature": 71, "humidity": 45, "light": 300, "noise": 25},
    )
    assert response.status_code == 201
    assert response.json()["device_id"] == created["id"]


def test_legacy_unprefixed_device_key_remains_compatible(client):
    headers = auth_header(register(client))
    created = create_device(client, headers).json()
    legacy_key = "legacyDeviceKey_0123456789abcdefghijklmnop"

    db = SessionLocal()
    try:
        device = db.get(Device, created["id"])
        device.api_key_hash = hash_device_api_key(legacy_key)
        device.api_key_prefix = None
        db.commit()
    finally:
        db.close()

    response = client.post(
        "/ingest",
        headers={"X-Device-Key": legacy_key},
        json={"temperature": 71, "humidity": 45, "light": 300, "noise": 25},
    )
    assert response.status_code == 201
    assert response.json()["device_id"] == created["id"]


def test_rotate_disable_enable_and_cross_user_management(client):
    alice = auth_header(register(client))
    created = create_device(client, alice).json()
    device_id = created["id"]
    old_key = created["api_key"]

    bob = auth_header(register(client, "bob", "bob@example.com"))
    for suffix in ("rotate-key", "disable", "enable"):
        assert client.post(f"/devices/{device_id}/{suffix}", headers=bob).status_code == 403
    assert client.patch(
        f"/devices/{device_id}", headers=bob, json={"location": "Elsewhere"}
    ).status_code == 403

    rotated = client.post(f"/devices/{device_id}/rotate-key", headers=alice)
    assert rotated.status_code == 200
    assert rotated.headers["cache-control"] == "no-store"
    new_key = rotated.json()["api_key"]
    assert new_key.startswith("sda_")
    assert new_key != old_key
    public_device = client.get(f"/devices/{device_id}", headers=alice).json()
    assert "api_key" not in public_device
    assert "api_key_hash" not in public_device
    assert public_device["api_key_prefix"] == new_key[:12]

    payload = {"temperature": 72, "humidity": 50, "light": 400, "noise": 30}
    old_key_response = client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": old_key},
        json=payload,
    )
    assert old_key_response.status_code == 401
    assert old_key_response.json()["error"]["code"] == "INVALID_DEVICE_CREDENTIALS"
    assert client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": new_key},
        json=payload,
    ).status_code == 201

    disabled = client.post(f"/devices/{device_id}/disable", headers=alice)
    assert disabled.status_code == 200
    assert disabled.json()["is_enabled"] is False
    assert disabled.json()["status"] == "disabled"
    disabled_ingest = client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": new_key},
        json=payload,
    )
    assert disabled_ingest.status_code == 403
    assert disabled_ingest.json()["error"]["code"] == "DEVICE_DISABLED"

    enabled = client.post(f"/devices/{device_id}/enable", headers=alice)
    assert enabled.status_code == 200
    assert enabled.json()["is_enabled"] is True
    assert client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": new_key},
        json=payload,
    ).status_code == 201


def test_sensor_payload_validation(client):
    headers = auth_header(register(client))
    key = create_device(client, headers).json()["api_key"]
    invalid_payloads = [
        {"temperature": 500, "humidity": 50, "light": 400, "noise": 30},
        {"temperature": 72, "humidity": -1, "light": 400, "noise": 30},
        {"temperature": 72, "humidity": 50, "light": -1, "noise": 30},
        {"temperature": 72, "humidity": 50, "light": 400, "noise": 500},
        {"temperature": "NaN", "humidity": 50, "light": 400, "noise": 30},
    ]
    for payload in invalid_payloads:
        response = client.post(
            "/api/device/readings",
            headers={"X-Device-API-Key": key},
            json=payload,
        )
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_reading_pagination_filtering_order_and_summary(client):
    headers = auth_header(register(client))
    created = create_device(client, headers).json()
    key = created["api_key"]
    device_id = created["id"]
    for temperature in (70, 72, 74):
        assert ingest(client, key, temperature=temperature).status_code == 201

    limited = client.get(
        f"/devices/{device_id}/readings",
        headers=headers,
        params={"limit": 2, "order": "asc"},
    )
    assert limited.status_code == 200
    assert len(limited.json()) == 2
    assert [row["temperature"] for row in limited.json()] == [70, 72]
    history = client.get(
        f"/devices/{device_id}/history",
        headers=headers,
        params={"range": "24h", "limit": 2},
    )
    assert history.status_code == 200
    assert len(history.json()) == 2

    summary = client.get(
        f"/devices/{device_id}/readings/summary", headers=headers
    ).json()
    assert summary["count"] == 3
    assert summary["temperature"] == {
        "average": 72.0,
        "minimum": 70.0,
        "maximum": 74.0,
    }
    assert summary["latest"]["temperature"] == 74

    future = datetime.now(timezone.utc) + timedelta(minutes=1)
    filtered = client.get(
        f"/devices/{device_id}/readings",
        headers=headers,
        params={"from": future.isoformat()},
    )
    assert filtered.status_code == 200
    assert filtered.json() == []

    invalid_range = client.get(
        f"/devices/{device_id}/readings",
        headers=headers,
        params={
            "from": future.isoformat(),
            "to": (future - timedelta(minutes=2)).isoformat(),
        },
    )
    assert invalid_range.status_code == 400
    assert invalid_range.json()["error"]["code"] == "INVALID_TIME_RANGE"


def test_ingested_reading_is_owned_by_authenticated_device(client):
    alice = auth_header(register(client))
    alice_device = create_device(client, alice).json()
    bob = auth_header(register(client, "bob", "bob@example.com"))
    bob_device = create_device(client, bob).json()

    accepted = ingest(client, alice_device["api_key"])
    assert accepted.status_code == 201
    with SessionLocal() as db:
        reading = db.get(SensorReading, accepted.json()["reading_id"])
        assert reading.device_id == alice_device["id"]

    assert client.get(
        f"/devices/{alice_device['id']}/readings", headers=bob
    ).status_code == 403
    assert client.get(
        f"/devices/{bob_device['id']}/readings", headers=bob
    ).json() == []


def test_authorized_websocket_receives_committed_reading_in_multiple_tabs(client):
    registration = register(client)
    headers = auth_header(registration)
    created = create_device(client, headers).json()
    device_id = created["id"]
    first_ticket = websocket_ticket(client, headers, device_id)
    second_ticket = websocket_ticket(client, headers, device_id)

    with client.websocket_connect(
        f"/ws/devices/{device_id}",
        subprotocols=["smart-dorm-ticket", first_ticket],
    ) as first_socket:
        with client.websocket_connect(
            f"/ws/devices/{device_id}",
            subprotocols=["smart-dorm-ticket", second_ticket],
        ) as second_socket:
            assert first_socket.receive_json() == {
                "type": "connection_status",
                "status": "connected",
            }
            assert second_socket.receive_json() == {
                "type": "connection_status",
                "status": "connected",
            }

            accepted = ingest(
                client,
                created["api_key"],
                temperature=73.5,
                wifi_rssi=-51,
                uptime_seconds=900,
                firmware_version="1.4.0",
            )
            assert accepted.status_code == 201

            for socket in (first_socket, second_socket):
                message = socket.receive_json()
                assert message["type"] == "sensor_reading"
                assert message["device_id"] == device_id
                assert message["reading"]["id"] == accepted.json()["reading_id"]
                assert message["reading"]["temperature"] == 73.5
                assert message["reading"]["firmware_version"] == "1.4.0"
                assert "api_key" not in str(message).lower()
                assert "password" not in str(message).lower()
                assert socket.receive_json()["type"] == "device_status"

    with SessionLocal() as db:
        stored = db.get(SensorReading, accepted.json()["reading_id"])
        assert stored is not None
        assert stored.device_id == device_id


def test_websocket_rejects_missing_expired_cross_user_and_device_credentials(client):
    alice_registration = register(client)
    alice = auth_header(alice_registration)
    alice_device = create_device(client, alice).json()
    bob_registration = register(client, "bob", "bob@example.com")
    bob = auth_header(bob_registration)
    bob_id = bob_registration.json()["user"]["id"]
    device_id = alice_device["id"]
    assert client.post(
        f"/devices/{device_id}/ws-ticket", headers=bob
    ).status_code == 403

    rejected_protocols = [
        ([], 4401),
        (
            [
                "smart-dorm-ticket",
                create_websocket_ticket(
                    alice_registration.json()["user"]["id"],
                    device_id,
                    expires_in_seconds=-1,
                ),
            ],
            4401,
        ),
        (["smart-dorm-ticket", create_websocket_ticket(bob_id, device_id)], 4403),
        (["smart-dorm-ticket", alice_device["api_key"]], 4401),
    ]
    for protocols, expected_code in rejected_protocols:
        with pytest.raises(WebSocketDisconnect) as rejected:
            with client.websocket_connect(
                f"/ws/devices/{device_id}",
                subprotocols=protocols,
            ) as socket:
                socket.receive_json()
        assert rejected.value.code == expected_code


def test_websocket_rejects_deleted_and_disabled_devices(client):
    registration = register(client)
    headers = auth_header(registration)
    disabled = create_device(client, headers, "Disabled Monitor").json()
    disabled_ticket = websocket_ticket(client, headers, disabled["id"])
    assert client.post(
        f"/devices/{disabled['id']}/disable", headers=headers
    ).status_code == 200
    with pytest.raises(WebSocketDisconnect) as rejected_disabled:
        with client.websocket_connect(
            f"/ws/devices/{disabled['id']}",
            subprotocols=["smart-dorm-ticket", disabled_ticket],
        ) as socket:
            socket.receive_json()
    assert rejected_disabled.value.code == 4403
    assert client.post(
        f"/devices/{disabled['id']}/ws-ticket", headers=headers
    ).status_code == 403

    deleted = create_device(client, headers, "Deleted Monitor").json()
    deleted_ticket = websocket_ticket(client, headers, deleted["id"])
    assert client.delete(f"/devices/{deleted['id']}", headers=headers).status_code == 204
    with pytest.raises(WebSocketDisconnect) as rejected_deleted:
        with client.websocket_connect(
            f"/ws/devices/{deleted['id']}",
            subprotocols=["smart-dorm-ticket", deleted_ticket],
        ) as socket:
            socket.receive_json()
    assert rejected_deleted.value.code == 4404


def test_invalid_key_and_failed_insert_never_broadcast(client, monkeypatch):
    headers = auth_header(register(client))
    created = create_device(client, headers).json()
    broadcast = AsyncMock()
    monkeypatch.setattr(connection_manager, "broadcast_reading", broadcast)

    assert ingest(client, "not-a-real-key").status_code == 401
    broadcast.assert_not_awaited()

    def fail_insert(*_args, **_kwargs):
        raise SQLAlchemyError("forced insertion failure")

    monkeypatch.setattr("app.routers.readings.ingest_reading", fail_insert)
    with pytest.raises(SQLAlchemyError):
        ingest(client, created["api_key"])
    broadcast.assert_not_awaited()
    with SessionLocal() as db:
        assert db.query(SensorReading).count() == 0


class FakeWebSocket:
    def __init__(self, fail_sends=False):
        self.accepted = False
        self.messages = []
        self.closed = None
        self.fail_sends = fail_sends

    async def accept(self, subprotocol=None):
        self.accepted = True
        self.subprotocol = subprotocol

    async def send_json(self, payload):
        if self.fail_sends:
            raise RuntimeError("send failed")
        self.messages.append(payload)

    async def close(self, code=1000, reason=""):
        self.closed = (code, reason)


def test_connection_manager_isolates_devices_cleans_failures_and_stale_clients():
    async def scenario():
        manager = DeviceConnectionManager()
        device_one_first = FakeWebSocket()
        device_one_second = FakeWebSocket()
        device_two = FakeWebSocket()
        failed = FakeWebSocket()

        await manager.connect(1, 10, device_one_first)
        await manager.connect(1, 10, device_one_second)
        await manager.connect(1, 20, device_two)
        await manager.connect(1, 10, failed)
        failed.fail_sends = True
        assert await manager.connection_count(10) == 3
        assert await manager.connection_count(20) == 1

        payload = {"type": "sensor_reading", "device_id": 10, "reading": {"id": 1}}
        await manager.broadcast_reading(10, payload)
        assert device_one_first.messages[-1] == payload
        assert device_one_second.messages[-1] == payload
        assert all(message != payload for message in device_two.messages)
        assert await manager.connection_count(10) == 2

        await manager.heartbeat_once(now=float("inf"))
        assert await manager.connection_count(10) == 0
        assert await manager.connection_count(20) == 0
        assert device_one_first.closed[0] == 1001
        assert device_two.closed[0] == 1001

    asyncio.run(scenario())
