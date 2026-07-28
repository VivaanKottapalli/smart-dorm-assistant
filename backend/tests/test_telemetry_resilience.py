from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock

from app.database import SessionLocal
from app.models import SensorReading
from app.services.websockets import connection_manager


def register(client, username="queue-user", email="queue@example.com"):
    response = client.post("/auth/register", json={
        "username": username,
        "email": email,
        "password": "password123",
    })
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def create_device(client, headers):
    response = client.post("/devices", headers=headers, json={
        "name": "Buffered monitor",
        "location": "Dorm 214",
        "device_type": "ESP32",
    })
    assert response.status_code == 201
    return response.json()


def reading(event_id="boot-0001", sequence=1, **overrides):
    return {
        "temperature": 72.5,
        "humidity": 48.0,
        "light": 320.0,
        "noise": 28.0,
        "event_id": event_id,
        "device_sequence": sequence,
        "schema_version": 1,
        "retry_count": 0,
        **overrides,
    }


def post_reading(client, key, payload):
    return client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": key},
        json=payload,
    )


def test_normal_and_duplicate_event_are_idempotent(client):
    headers = register(client)
    device = create_device(client, headers)
    first = post_reading(client, device["api_key"], reading())
    duplicate = post_reading(
        client,
        device["api_key"],
        reading(retry_count=4, buffered_reading_count=3),
    )

    assert first.status_code == 201
    assert first.json()["status"] == "accepted"
    assert duplicate.status_code == 201
    assert duplicate.json()["status"] == "duplicate"
    assert duplicate.json()["reading_id"] == first.json()["reading_id"]
    with SessionLocal() as db:
        rows = db.query(SensorReading).filter(
            SensorReading.device_id == device["id"]
        ).all()
        assert len(rows) == 1
        assert rows[0].event_id == "boot-0001"


def test_trusted_capture_timestamp_and_queue_health_are_stored(client):
    headers = register(client)
    device = create_device(client, headers)
    captured_at = datetime.now(timezone.utc) - timedelta(minutes=2)
    response = post_reading(
        client,
        device["api_key"],
        reading(
            captured_at=captured_at.isoformat(),
            time_trusted=True,
            buffered_reading_count=7,
            oldest_buffered_at=(captured_at - timedelta(minutes=4)).isoformat(),
            oldest_buffered_age_seconds=240,
            dropped_reading_count=2,
            retry_state="draining",
        ),
    )
    assert response.status_code == 201
    public = client.get(f"/devices/{device['id']}", headers=headers).json()
    assert public["buffered_reading_count"] == 7
    assert public["oldest_buffered_age_seconds"] == 240
    assert public["dropped_reading_count"] == 2
    assert public["retry_state"] == "draining"
    latest = client.get(
        f"/devices/{device['id']}/readings/latest",
        headers=headers,
    ).json()
    assert latest["time_trusted"] is True
    assert latest["event_id"] == "boot-0001"
    assert latest["timestamp"].startswith(captured_at.isoformat()[:19])


def test_future_trusted_capture_is_rejected(client):
    headers = register(client)
    device = create_device(client, headers)
    future = datetime.now(timezone.utc) + timedelta(hours=1)
    response = post_reading(
        client,
        device["api_key"],
        reading(captured_at=future.isoformat(), time_trusted=True),
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "INVALID_CAPTURE_TIMESTAMP"


def test_batch_accepts_valid_readings_and_enforces_limit(client):
    headers = register(client)
    device = create_device(client, headers)
    response = client.post(
        "/api/device/telemetry/batch",
        headers={"X-Device-API-Key": device["api_key"]},
        json={"readings": [
            reading("batch-0001", 1),
            reading("batch-0002", 2),
        ]},
    )
    assert response.status_code == 200
    assert response.json()["accepted"] == 2
    assert response.json()["duplicates"] == 0
    assert response.json()["rejected"] == 0

    too_large = client.post(
        "/api/device/telemetry/batch",
        headers={"X-Device-API-Key": device["api_key"]},
        json={"readings": [
            reading(f"large-{index:04}", index) for index in range(26)
        ]},
    )
    assert too_large.status_code == 422


def test_batch_invalid_key_disabled_device_and_mixed_results(client):
    headers = register(client)
    device = create_device(client, headers)
    assert client.post(
        "/api/device/telemetry/batch",
        headers={"X-Device-API-Key": "not-valid"},
        json={"readings": [reading()]},
    ).status_code == 401

    first = post_reading(client, device["api_key"], reading("mixed-0001", 1))
    assert first.status_code == 201
    mixed = client.post(
        "/api/device/telemetry/batch",
        headers={"X-Device-API-Key": device["api_key"]},
        json={"readings": [
            reading("mixed-0001", 1),
            reading("mixed-0002", 2),
            {"temperature": 999, "humidity": 50, "light": 1, "noise": 1},
        ]},
    )
    assert mixed.status_code == 200
    assert mixed.json()["duplicates"] == 1
    assert mixed.json()["accepted"] == 1
    assert mixed.json()["rejected"] == 1
    assert [item["status"] for item in mixed.json()["results"]] == [
        "duplicate",
        "accepted",
        "rejected",
    ]

    assert client.post(
        f"/devices/{device['id']}/disable",
        headers=headers,
    ).status_code == 200
    disabled = client.post(
        "/api/device/telemetry/batch",
        headers={"X-Device-API-Key": device["api_key"]},
        json={"readings": [reading("disabled-0001", 3)]},
    )
    assert disabled.status_code == 403


def test_duplicate_retry_is_not_broadcast_as_new_reading(client, monkeypatch):
    headers = register(client)
    device = create_device(client, headers)
    broadcast = AsyncMock()
    monkeypatch.setattr(connection_manager, "broadcast_reading", broadcast)

    assert post_reading(
        client, device["api_key"], reading("broadcast-0001", 1)
    ).json()["status"] == "accepted"
    assert post_reading(
        client, device["api_key"], reading("broadcast-0001", 1, retry_count=2)
    ).json()["status"] == "duplicate"
    assert broadcast.await_count == 1
