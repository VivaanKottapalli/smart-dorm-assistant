from datetime import datetime, timedelta, timezone

from app.database import SessionLocal
from app.models import Device, SensorReading
from app.security import hash_device_api_key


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


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/ready").json() == {"status": "ready"}


def test_registration_duplicate_login_and_invalid_login(client):
    registered = register(client)
    assert registered.status_code == 201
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
    assert device.json()["api_key"].startswith("sda_")
    assert device.json()["device_type"] == "ESP32"
    assert device.json()["status"] == "never_connected"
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
