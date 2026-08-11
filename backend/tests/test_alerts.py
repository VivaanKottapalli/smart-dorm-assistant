import asyncio
from datetime import timedelta
from unittest.mock import AsyncMock

from app.alert_types import AlertStatus, AlertType
from app.database import SessionLocal
from app.models import Alert, AlertPreference, Device
from app.services.alerts import broadcast_alert_events, scan_offline_alerts
from app.services.websockets import connection_manager
from app.utils.datetime import utc_now


def register(client, username="alerts", email="alerts@example.com"):
    response = client.post("/auth/register", json={
        "username": username,
        "email": email,
        "password": "password123",
    })
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def create_device(client, headers, name="Alert monitor"):
    response = client.post("/devices", headers=headers, json={
        "name": name,
        "location": "Dorm 311",
        "device_type": "ESP32",
    })
    assert response.status_code == 201
    return response.json()


def set_rule(client, headers, device_id, alert_type, **values):
    response = client.put(
        f"/devices/{device_id}/alert-preferences/{alert_type}",
        headers=headers,
        json=values,
    )
    assert response.status_code == 200
    return response.json()


def ingest(client, key, temperature=72, humidity=45, light=400, noise=30, **extra):
    return client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": key},
        json={
            "temperature": temperature,
            "humidity": humidity,
            "light": light,
            "noise": noise,
            **extra,
        },
    )


def test_defaults_and_threshold_not_exceeded(client):
    headers = register(client)
    device = create_device(client, headers)
    preferences = client.get(
        f"/devices/{device['id']}/alert-preferences",
        headers=headers,
    )
    assert preferences.status_code == 200
    assert len(preferences.json()) == 10
    assert ingest(client, device["api_key"]).status_code == 201
    assert client.get("/alerts", headers=headers).json() == []


def test_brief_spike_does_not_alert(client):
    headers = register(client)
    device = create_device(client, headers)
    assert ingest(client, device["api_key"], temperature=95).status_code == 201
    assert client.get(
        "/alerts",
        headers=headers,
        params={"status": AlertStatus.ACTIVE.value},
    ).json() == []


def test_sustained_violation_creates_one_updates_and_resolves(client):
    headers = register(client)
    device = create_device(client, headers)
    set_rule(
        client,
        headers,
        device["id"],
        AlertType.HIGH_TEMPERATURE.value,
        minimum_violation_seconds=0,
    )
    assert ingest(client, device["api_key"], temperature=90).status_code == 201
    active = client.get(
        "/alerts",
        headers=headers,
        params={"status": AlertStatus.ACTIVE.value},
    ).json()
    assert len(active) == 1
    alert_id = active[0]["id"]
    assert active[0]["alert_type"] == AlertType.HIGH_TEMPERATURE.value

    assert ingest(client, device["api_key"], temperature=92).status_code == 201
    all_alerts = client.get("/alerts", headers=headers).json()
    assert len(all_alerts) == 1
    assert all_alerts[0]["id"] == alert_id
    assert all_alerts[0]["trigger_value"] == 92

    assert ingest(client, device["api_key"], temperature=78).status_code == 201
    resolved = client.get(
        "/alerts",
        headers=headers,
        params={"status": AlertStatus.RESOLVED.value},
    ).json()
    assert len(resolved) == 1
    assert resolved[0]["id"] == alert_id
    assert resolved[0]["resolved_at"] is not None


def test_hysteresis_prevents_flapping_and_cooldown_blocks_realert(client):
    headers = register(client)
    device = create_device(client, headers)
    set_rule(
        client,
        headers,
        device["id"],
        AlertType.HIGH_TEMPERATURE.value,
        minimum_violation_seconds=0,
        cooldown_seconds=600,
        hysteresis=2,
    )
    ingest(client, device["api_key"], temperature=90)
    ingest(client, device["api_key"], temperature=81)
    active = client.get(
        "/alerts",
        headers=headers,
        params={"status": AlertStatus.ACTIVE.value},
    ).json()
    assert len(active) == 1

    ingest(client, device["api_key"], temperature=79)
    assert client.get(
        "/alerts",
        headers=headers,
        params={"status": AlertStatus.ACTIVE.value},
    ).json() == []
    ingest(client, device["api_key"], temperature=90)
    assert len(client.get("/alerts", headers=headers).json()) == 1

    with SessionLocal() as db:
        preference = db.query(AlertPreference).filter(
            AlertPreference.device_id == device["id"],
            AlertPreference.alert_type == AlertType.HIGH_TEMPERATURE.value,
        ).one()
        preference.last_resolved_at = utc_now() - timedelta(minutes=20)
        db.commit()
    ingest(client, device["api_key"], temperature=91)
    assert len(client.get("/alerts", headers=headers).json()) == 2


def test_offline_detection_and_recovery(client):
    headers = register(client)
    device = create_device(client, headers)
    set_rule(
        client,
        headers,
        device["id"],
        AlertType.DEVICE_OFFLINE.value,
        minimum_violation_seconds=0,
    )
    with SessionLocal() as db:
        stored = db.get(Device, device["id"])
        stored.last_seen = utc_now() - timedelta(minutes=5)
        db.commit()
    events = scan_offline_alerts()
    assert [event.event_type for event in events] == ["alert_new"]
    active = client.get(
        "/alerts",
        headers=headers,
        params={"status": AlertStatus.ACTIVE.value},
    ).json()
    assert active[0]["alert_type"] == AlertType.DEVICE_OFFLINE.value

    with SessionLocal() as db:
        stored = db.get(Device, device["id"])
        stored.last_seen = utc_now()
        db.commit()
    events = scan_offline_alerts()
    assert [event.event_type for event in events] == ["alert_resolved"]


def test_offline_events_broadcast_after_scanner_session_closes(
    client,
    monkeypatch,
):
    headers = register(client)
    device = create_device(client, headers)
    set_rule(
        client,
        headers,
        device["id"],
        AlertType.DEVICE_OFFLINE.value,
        minimum_violation_seconds=0,
    )
    with SessionLocal() as db:
        stored = db.get(Device, device["id"])
        stored.last_seen = utc_now() - timedelta(minutes=5)
        db.commit()

    events = scan_offline_alerts()
    broadcast = AsyncMock()
    monkeypatch.setattr(connection_manager, "broadcast_alert", broadcast)
    asyncio.run(broadcast_alert_events(events))

    broadcast.assert_awaited_once()
    assert broadcast.await_args.args[0] == device["id"]
    assert broadcast.await_args.args[1]["type"] == "alert_new"


def test_alert_ownership_acknowledgement_and_unread(client):
    alice = register(client)
    device = create_device(client, alice)
    set_rule(
        client,
        alice,
        device["id"],
        AlertType.HIGH_TEMPERATURE.value,
        minimum_violation_seconds=0,
    )
    ingest(client, device["api_key"], temperature=90)
    alert = client.get("/alerts", headers=alice).json()[0]
    assert client.get("/alerts/unread-count", headers=alice).json() == {
        "unread_count": 1
    }

    bob = register(client, "alert-bob", "alert-bob@example.com")
    assert client.post(
        f"/alerts/{alert['id']}/acknowledge",
        headers=bob,
    ).status_code == 403
    assert client.get(
        f"/devices/{device['id']}/alert-preferences",
        headers=bob,
    ).status_code == 403

    acknowledged = client.post(
        f"/alerts/{alert['id']}/acknowledge",
        headers=alice,
    )
    assert acknowledged.status_code == 200
    assert acknowledged.json()["status"] == AlertStatus.ACKNOWLEDGED.value
    assert client.get("/alerts/unread-count", headers=alice).json() == {
        "unread_count": 0
    }


def test_websocket_alert_events_match_lifecycle(client, monkeypatch):
    headers = register(client)
    device = create_device(client, headers)
    set_rule(
        client,
        headers,
        device["id"],
        AlertType.HIGH_TEMPERATURE.value,
        minimum_violation_seconds=0,
    )
    broadcast = AsyncMock()
    monkeypatch.setattr(connection_manager, "broadcast_alert", broadcast)

    ingest(client, device["api_key"], temperature=90)
    active = client.get("/alerts", headers=headers).json()[0]
    assert client.post(
        f"/alerts/{active['id']}/acknowledge",
        headers=headers,
    ).status_code == 200
    ingest(client, device["api_key"], temperature=91)
    ingest(client, device["api_key"], temperature=78)

    event_types = [
        call.args[1]["type"] for call in broadcast.await_args_list
    ]
    assert event_types == [
        "alert_new",
        "alert_acknowledged",
        "alert_update",
        "alert_resolved",
    ]
    with SessionLocal() as db:
        assert db.get(Alert, active["id"]).status == AlertStatus.RESOLVED.value
