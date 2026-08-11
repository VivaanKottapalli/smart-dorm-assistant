from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from app.database import SessionLocal
from app.models import DeviceOnboardingSession
from app.utils.datetime import utc_now


def register(client, username="alice", email="alice@example.com"):
    return client.post(
        "/auth/register",
        json={
            "username": username,
            "email": email,
            "password": "password123",
        },
    )


def auth_header(response):
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def start_onboarding(client, headers, name="Dorm Monitor"):
    return client.post(
        "/devices/onboarding",
        headers=headers,
        json={
            "name": name,
            "location": "Room 214",
            "device_type": "ESP32",
            "reporting_interval_seconds": 5,
            "description": "Desk-side environmental monitor",
        },
    )


def exchange(client, onboarding, hardware_id="esp32-A1B2C3D4"):
    return client.post(
        "/device-provisioning/exchange",
        json={
            "setup_code": onboarding["setup_code"],
            "session_id": onboarding["session_id"],
            "hardware_id": hardware_id,
            "firmware_version": "1.0.0",
            "protocol_version": 1,
        },
    )


def websocket_ticket(client, headers, device_id):
    response = client.post(f"/devices/{device_id}/ws-ticket", headers=headers)
    assert response.status_code == 200
    return response.json()["ticket"]


def test_browser_onboarding_never_returns_permanent_key(client):
    headers = auth_header(register(client))
    response = start_onboarding(client, headers)
    assert response.status_code == 201
    payload = response.json()
    assert payload["setup_code"]
    assert payload["qr_payload"]
    assert "device_api_key" not in str(payload)
    assert "api_key\"" not in str(payload)
    assert payload["device"]["api_key_prefix"] is None
    assert payload["device"]["status"] == "never_connected"
    assert response.headers["cache-control"] == "no-store"

    status_response = client.get(
        f"/devices/{payload['device']['id']}/onboarding/status",
        headers=headers,
    )
    assert status_response.status_code == 200
    assert status_response.json()["setup_code"] is None
    assert status_response.json()["qr_payload"] is None
    assert "device_api_key" not in status_response.text


def test_exchange_returns_key_once_and_first_reading_connects(client):
    headers = auth_header(register(client))
    onboarding = start_onboarding(client, headers).json()
    exchanged = exchange(client, onboarding)
    assert exchanged.status_code == 200
    assert exchanged.headers["cache-control"] == "no-store"
    device_key = exchanged.json()["device_api_key"]
    assert device_key.startswith("sda_")

    replay = exchange(client, onboarding)
    assert replay.status_code == 401
    assert replay.json()["error"]["code"] == "INVALID_SETUP_CODE"

    accepted = client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": device_key},
        json={
            "temperature": 72.4,
            "humidity": 44,
            "light": 300,
            "noise": 28,
            "event_id": "first-reading-1",
            "device_sequence": 1,
            "firmware_version": "1.0.0",
        },
    )
    assert accepted.status_code == 201
    status_payload = client.get(
        f"/devices/{onboarding['device']['id']}/onboarding/status",
        headers=headers,
    ).json()
    assert status_payload["status"] == "connected"
    assert status_payload["first_reading_at"] is not None
    assert status_payload["device"]["hardware_id"] == "esp32-A1B2C3D4"


def test_secure_rotation_keeps_old_key_until_physical_exchange(client):
    headers = auth_header(register(client))
    initial = start_onboarding(client, headers).json()
    hardware_id = "esp32-ROTATE01"
    old_key = exchange(client, initial, hardware_id).json()["device_api_key"]
    assert client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": old_key},
        json={
            "temperature": 72,
            "humidity": 44,
            "light": 300,
            "noise": 28,
            "event_id": "rotation-before-1",
            "device_sequence": 1,
        },
    ).status_code == 201

    rotation_response = client.post(
        f"/devices/{initial['device']['id']}/onboarding/rotate-credential",
        headers=headers,
    )
    assert rotation_response.status_code == 200
    rotation = rotation_response.json()
    assert rotation["setup_code"]
    assert "api_key" not in rotation
    assert "device_api_key" not in rotation
    assert rotation["device"]["api_key_prefix"]
    assert client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": old_key},
        json={
            "temperature": 72,
            "humidity": 44,
            "light": 300,
            "noise": 28,
            "event_id": "rotation-before-2",
            "device_sequence": 2,
        },
    ).status_code == 201

    new_key = exchange(client, rotation, hardware_id).json()["device_api_key"]
    assert new_key != old_key
    rejected_old = client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": old_key},
        json={
            "temperature": 72,
            "humidity": 44,
            "light": 300,
            "noise": 28,
            "event_id": "rotation-after-old",
            "device_sequence": 3,
        },
    )
    assert rejected_old.status_code == 401
    assert client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": new_key},
        json={
            "temperature": 72,
            "humidity": 44,
            "light": 300,
            "noise": 28,
            "event_id": "rotation-after-new",
            "device_sequence": 3,
        },
    ).status_code == 201


def test_regenerate_cancel_expiration_and_attempt_limit(client):
    headers = auth_header(register(client))
    original = start_onboarding(client, headers).json()
    device_id = original["device"]["id"]
    regenerated = client.post(
        f"/devices/{device_id}/onboarding/regenerate",
        headers=headers,
    )
    assert regenerated.status_code == 200
    replacement = regenerated.json()
    assert replacement["setup_code"] != original["setup_code"]
    assert exchange(client, original).status_code == 401

    for _ in range(8):
        rejected = client.post(
            "/device-provisioning/exchange",
            json={
                "setup_code": replacement["setup_code"],
                "session_id": "wrong-session-id",
                "hardware_id": "esp32-ATTEMPT01",
                "protocol_version": 1,
            },
        )
        assert rejected.status_code == 401
    limited = client.post(
        "/device-provisioning/exchange",
        json={
            "setup_code": replacement["setup_code"],
            "session_id": "wrong-session-id",
            "hardware_id": "esp32-ATTEMPT01",
            "protocol_version": 1,
        },
    )
    assert limited.status_code == 429

    next_code = client.post(
        f"/devices/{device_id}/onboarding/regenerate",
        headers=headers,
    ).json()
    cancelled = client.post(
        f"/devices/{device_id}/onboarding/cancel",
        headers=headers,
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    assert exchange(client, next_code).status_code == 401

    expiring = start_onboarding(
        client,
        headers,
        name="Second Monitor",
    ).json()
    with SessionLocal() as db:
        session = (
            db.query(DeviceOnboardingSession)
            .filter(
                DeviceOnboardingSession.public_id == expiring["session_id"]
            )
            .one()
        )
        session.expires_at = utc_now() - timedelta(seconds=1)
        db.commit()
    assert exchange(client, expiring, "esp32-EXPIRED01").status_code == 401


def test_hardware_identity_cannot_bind_to_two_devices(client):
    headers = auth_header(register(client))
    first = start_onboarding(client, headers, "First Monitor").json()
    second = start_onboarding(client, headers, "Second Monitor").json()
    assert exchange(client, first, "esp32-STABLE01").status_code == 200
    rejected = exchange(client, second, "esp32-STABLE01")
    assert rejected.status_code == 409
    assert rejected.json()["error"]["code"] == "MONITOR_ALREADY_PROVISIONED"


def test_bound_hardware_fails_pre_exchange_and_recovers_stuck_session(client):
    owner = auth_header(register(client))
    bound = start_onboarding(client, owner, "Owner Monitor").json()
    hardware_id = "esp32-OWNERBOUND01"
    assert exchange(client, bound, hardware_id).status_code == 200

    other = auth_header(register(
        client,
        "other-user",
        "other-user@example.com",
    ))
    attempted = start_onboarding(client, other, "Other Monitor").json()
    progress = client.post(
        "/device-provisioning/progress",
        json={
            "status": "exchanging_code",
            "setup_code": attempted["setup_code"],
            "session_id": attempted["session_id"],
            "hardware_id": hardware_id,
            "firmware_version": "1.0.0",
        },
    )
    assert progress.status_code == 200
    assert progress.json()["status"] == "failed"
    failed = client.get(
        f"/devices/{attempted['device']['id']}/onboarding/status",
        headers=other,
    )
    assert failed.status_code == 200
    assert failed.json()["failure_code"] == "hardware_already_bound"
    assert "Owner Monitor" not in failed.text
    assert "alice@example.com" not in failed.text

    stuck = start_onboarding(client, other, "Stuck Monitor").json()
    with SessionLocal() as db:
        session = (
            db.query(DeviceOnboardingSession)
            .filter(DeviceOnboardingSession.public_id == stuck["session_id"])
            .one()
        )
        session.status = "exchanging_code"
        session.hardware_id = hardware_id
        db.commit()
    recovered = client.get(
        f"/devices/{stuck['device']['id']}/onboarding/status",
        headers=other,
    )
    assert recovered.status_code == 200
    assert recovered.json()["status"] == "failed"
    assert recovered.json()["failure_code"] == "hardware_already_bound"


def test_concurrent_redemption_returns_only_one_key(client):
    headers = auth_header(register(client))
    onboarding = start_onboarding(client, headers).json()

    def redeem():
        return exchange(client, onboarding, "esp32-CONCURRENT01")

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: redeem(), range(2)))
    assert sorted(response.status_code for response in responses) == [200, 401]
    assert sum(
        "device_api_key" in response.json()
        for response in responses
    ) == 1


def test_onboarding_websocket_event_is_device_authorized(client):
    alice = auth_header(register(client))
    onboarding = start_onboarding(client, alice).json()
    device_id = onboarding["device"]["id"]
    charlie = auth_header(register(client, "charlie", "charlie@example.com"))
    assert client.post(
        f"/devices/{device_id}/ws-ticket",
        headers=charlie,
    ).status_code == 403

    ticket = websocket_ticket(client, alice, device_id)
    with client.websocket_connect(
        f"/ws/devices/{device_id}",
        subprotocols=["smart-dorm-ticket", ticket],
    ) as socket:
        assert socket.receive_json()["type"] == "connection_status"
        progress = client.post(
            "/device-provisioning/progress",
            json={
                "status": "wifi_connecting",
                "setup_code": onboarding["setup_code"],
                "session_id": onboarding["session_id"],
                "hardware_id": "esp32-WSEVENT01",
                "firmware_version": "1.0.0",
            },
        )
        assert progress.status_code == 200
        event = socket.receive_json()
        assert event["type"] == "onboarding.status_changed"
        assert event["device_id"] == device_id
        assert event["onboarding"]["status"] == "wifi_connecting"
        assert "setup_code" not in str(event)
        assert "api_key" not in str(event)


def test_sharing_lifecycle_and_role_permissions(client):
    alice_registration = register(client)
    alice = auth_header(alice_registration)
    onboarding = start_onboarding(client, alice).json()
    device_id = onboarding["device"]["id"]

    bob_registration = register(client, "bob", "bob@example.com")
    bob = auth_header(bob_registration)
    invitation = client.post(
        f"/devices/{device_id}/invitations",
        headers=alice,
        json={"email": "bob@example.com", "role": "viewer"},
    )
    assert invitation.status_code == 201
    invitation_id = invitation.json()["id"]

    pending = client.get("/sharing/invitations", headers=bob)
    assert pending.status_code == 200
    assert pending.json()[0]["id"] == invitation_id
    accepted = client.post(
        f"/sharing/invitations/{invitation_id}/accept",
        headers=bob,
    )
    assert accepted.status_code == 200
    membership_id = accepted.json()["membership_id"]
    assert accepted.json()["role"] == "viewer"

    bob_devices = client.get("/devices", headers=bob).json()
    assert bob_devices[0]["id"] == device_id
    assert bob_devices[0]["access_role"] == "viewer"
    assert client.get(
        f"/devices/{device_id}/readings",
        headers=bob,
    ).status_code == 200
    assert client.post(
        f"/devices/{device_id}/ws-ticket",
        headers=bob,
    ).status_code == 200
    assert client.patch(
        f"/devices/{device_id}",
        headers=bob,
        json={"location": "Changed"},
    ).status_code == 403
    assert client.get(
        f"/devices/{device_id}/alert-preferences",
        headers=bob,
    ).status_code == 403
    assert client.delete(
        f"/devices/{device_id}",
        headers=bob,
    ).status_code == 403

    promoted = client.patch(
        f"/devices/{device_id}/members/{membership_id}",
        headers=alice,
        json={"role": "manager"},
    )
    assert promoted.status_code == 200
    assert client.patch(
        f"/devices/{device_id}",
        headers=bob,
        json={"location": "Shared Room"},
    ).status_code == 200
    assert client.get(
        f"/devices/{device_id}/alert-preferences",
        headers=bob,
    ).status_code == 200
    assert client.get(
        f"/api/devices/{device_id}/firmware-status",
        headers=bob,
    ).status_code == 403
    assert client.get(
        f"/devices/{device_id}/sharing",
        headers=bob,
    ).status_code == 403

    assert client.delete(
        f"/devices/{device_id}/members/{membership_id}",
        headers=alice,
    ).status_code == 204
    assert client.get(f"/devices/{device_id}", headers=bob).status_code == 403


def test_invitation_is_single_use_and_cross_account_safe(client):
    alice = auth_header(register(client))
    onboarding = start_onboarding(client, alice).json()
    device_id = onboarding["device"]["id"]
    bob = auth_header(register(client, "bob", "bob@example.com"))
    charlie = auth_header(register(client, "charlie", "charlie@example.com"))

    invitation = client.post(
        f"/devices/{device_id}/invitations",
        headers=alice,
        json={"email": "bob@example.com", "role": "viewer"},
    ).json()
    invitation_id = invitation["id"]
    assert client.post(
        f"/sharing/invitations/{invitation_id}/accept",
        headers=charlie,
    ).status_code == 404
    assert client.post(
        f"/sharing/invitations/{invitation_id}/accept",
        headers=bob,
    ).status_code == 200
    assert client.post(
        f"/sharing/invitations/{invitation_id}/accept",
        headers=bob,
    ).status_code == 404
