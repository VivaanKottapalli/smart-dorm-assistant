from database import SessionLocal
from models import Device
from security import hash_device_api_key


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


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_registration_duplicate_login_and_invalid_login(client):
    registered = register(client)
    assert registered.status_code == 201
    assert client.post("/auth/register", json={
        "username": "other", "email": "alice@example.com", "password": "password123"
    }).status_code == 409
    login = client.post("/auth/login", json={
        "email": "alice@example.com", "password": "password123"
    })
    assert login.status_code == 200
    assert login.json()["access_token"]
    assert client.post("/auth/login", json={
        "email": "alice@example.com", "password": "wrongpass"
    }).status_code == 401


def test_protected_route_requires_token(client):
    assert client.get("/devices").status_code == 401


def test_device_creation_and_cross_user_access(client):
    alice = auth_header(register(client))
    device = create_device(client, alice)
    assert device.status_code == 201
    assert device.json()["api_key"].startswith("sda_")
    assert device.json()["device_type"] == "ESP32"
    assert "api_key_hash" not in device.json()
    with SessionLocal() as db:
        stored = db.get(Device, device.json()["id"])
        assert stored.api_key_hash == hash_device_api_key(device.json()["api_key"])
        assert stored.api_key_hash != device.json()["api_key"]
    listed = client.get("/devices", headers=alice).json()
    assert listed[0]["firmware_version"] is None
    assert "api_key" not in listed[0]
    bob = auth_header(register(client, "bob", "bob@example.com"))
    assert client.get(f"/devices/{device.json()['id']}", headers=bob).status_code == 403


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

    payload = {"temperature": 72, "humidity": 50, "light": 400, "noise": 30}
    assert client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": old_key},
        json=payload,
    ).status_code == 401
    assert client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": new_key},
        json=payload,
    ).status_code == 201

    disabled = client.post(f"/devices/{device_id}/disable", headers=alice)
    assert disabled.status_code == 200
    assert disabled.json()["is_enabled"] is False
    assert client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": new_key},
        json=payload,
    ).status_code == 403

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
