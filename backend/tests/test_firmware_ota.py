import hashlib

import pytest

from app.config import settings
from app.database import SessionLocal
from app.models import FirmwareRelease
from app.services.firmware import parse_semver


def test_semver_precedence_and_validation():
    assert parse_semver("2.1.0") > parse_semver("2.1.0-beta.10")
    assert parse_semver("2.1.0-beta.10") > parse_semver("2.1.0-beta.2")
    assert parse_semver("2.1.0-beta.2") > parse_semver("2.1.0-beta.1")
    with pytest.raises(ValueError):
        parse_semver("2.1.0-beta.01")


def register(client, username="ota", email="ota@example.com"):
    response = client.post("/auth/register", json={
        "username": username,
        "email": email,
        "password": "password123",
    })
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def create_device(client, headers, name="OTA monitor"):
    response = client.post("/devices", headers=headers, json={
        "name": name,
        "location": "Dorm OTA",
        "device_type": "ESP32",
    })
    assert response.status_code == 201
    return response.json()


def report_version(client, device, version="1.0.0"):
    response = client.post(
        "/api/device/readings",
        headers={"X-Device-API-Key": device["api_key"]},
        json={
            "temperature": 72,
            "humidity": 45,
            "light": 300,
            "noise": 30,
            "firmware_version": version,
        },
    )
    assert response.status_code == 201


def add_release(
    *,
    version="2.0.0",
    hardware="esp32-generic",
    enabled=True,
    minimum=None,
    payload=b"safe-test-firmware",
):
    checksum = hashlib.sha256(payload).hexdigest()
    file_name = f"test-{hardware}-{version}-{checksum[:8]}.bin"
    settings.firmware_storage_dir.mkdir(parents=True, exist_ok=True)
    (settings.firmware_storage_dir / file_name).write_bytes(payload)
    with SessionLocal() as db:
        release = FirmwareRelease(
            version=version,
            release_notes=f"Release {version}",
            file_name=file_name,
            sha256=checksum,
            file_size=len(payload),
            hardware_model=hardware,
            minimum_current_version=minimum,
            channel="stable",
            enabled=enabled,
        )
        db.add(release)
        db.commit()
        db.refresh(release)
        return release.id, checksum, payload


def request_update(client, headers, device_id, release_id):
    return client.post(
        f"/api/devices/{device_id}/firmware-update",
        headers=headers,
        json={"release_id": release_id},
    )


def test_owner_can_request_and_device_retrieves_approved_release(client):
    headers = register(client)
    device = create_device(client, headers)
    report_version(client, device)
    release_id, checksum, payload = add_release()

    releases = client.get(
        "/api/firmware/releases",
        headers=headers,
        params={"device_id": device["id"]},
    )
    assert releases.status_code == 200
    assert releases.json()[0]["version"] == "2.0.0"

    requested = request_update(client, headers, device["id"], release_id)
    assert requested.status_code == 200
    assert requested.json()["state"] == "REQUESTED"

    pending = client.get(
        "/api/device/firmware/pending",
        headers={"X-Device-API-Key": device["api_key"]},
    )
    assert pending.status_code == 200
    assert pending.json()["update"]["sha256"] == checksum
    assert pending.json()["update"]["hardware_model"] == "esp32-generic"
    assert "/api/device/firmware/" in pending.json()["update"]["download_url"]

    downloaded = client.get(
        f"/api/device/firmware/{requested.json()['id']}/download",
        headers={"X-Device-API-Key": device["api_key"]},
    )
    assert downloaded.status_code == 200
    assert downloaded.content == payload
    assert downloaded.headers["content-type"] == "application/octet-stream"
    assert downloaded.headers["x-firmware-sha256"] == checksum


def test_non_owner_disabled_incompatible_downgrade_and_invalid_are_rejected(client):
    alice = register(client)
    device = create_device(client, alice)
    report_version(client, device, "1.5.0")
    bob = register(client, "ota-bob", "ota-bob@example.com")
    compatible_id, _, _ = add_release(version="2.0.0")

    assert request_update(
        client, bob, device["id"], compatible_id
    ).status_code == 403
    assert request_update(
        client, alice, device["id"], 999999
    ).status_code == 404

    incompatible_id, _, _ = add_release(
        version="2.1.0",
        hardware="esp32-s3",
    )
    incompatible = request_update(
        client, alice, device["id"], incompatible_id
    )
    assert incompatible.status_code == 409
    assert incompatible.json()["error"]["code"] == "FIRMWARE_INCOMPATIBLE"

    downgrade_id, _, _ = add_release(version="1.0.0")
    downgrade = request_update(client, alice, device["id"], downgrade_id)
    assert downgrade.status_code == 409
    assert downgrade.json()["error"]["code"] == "FIRMWARE_DOWNGRADE_BLOCKED"

    disabled_release_id, _, _ = add_release(version="3.0.0", enabled=False)
    assert request_update(
        client, alice, device["id"], disabled_release_id
    ).status_code == 404

    assert client.post(
        f"/devices/{device['id']}/disable",
        headers=alice,
    ).status_code == 200
    assert request_update(
        client, alice, device["id"], compatible_id
    ).status_code == 403


def test_device_cannot_retrieve_another_devices_update(client):
    headers = register(client)
    first = create_device(client, headers, "First OTA monitor")
    second = create_device(client, headers, "Second OTA monitor")
    report_version(client, first)
    report_version(client, second)
    release_id, _, _ = add_release()
    update = request_update(client, headers, first["id"], release_id).json()

    assert client.get(
        "/api/device/firmware/pending",
        headers={"X-Device-API-Key": second["api_key"]},
    ).json() == {"update": None}
    denied = client.get(
        f"/api/device/firmware/{update['id']}/download",
        headers={"X-Device-API-Key": second["api_key"]},
    )
    assert denied.status_code == 404


def test_status_transitions_are_validated_and_success_updates_version(client):
    headers = register(client)
    device = create_device(client, headers)
    report_version(client, device)
    release_id, _, _ = add_release()
    update = request_update(client, headers, device["id"], release_id).json()
    endpoint = f"/api/device/firmware/{update['id']}/status"
    device_headers = {"X-Device-API-Key": device["api_key"]}

    invalid = client.post(
        endpoint,
        headers=device_headers,
        json={"state": "VERIFYING", "progress_percent": 10},
    )
    assert invalid.status_code == 409
    assert invalid.json()["error"]["code"] == "INVALID_FIRMWARE_TRANSITION"

    steps = [
        ("DOWNLOADING", 5),
        ("VERIFYING", 80),
        ("INSTALLING", 90),
        ("REBOOTING", 98),
    ]
    for state, progress in steps:
        response = client.post(
            endpoint,
            headers=device_headers,
            json={
                "state": state,
                "progress_percent": progress,
                "message": f"{state.lower()} firmware",
            },
        )
        assert response.status_code == 200
        assert response.json()["state"] == state

    mismatch = client.post(
        endpoint,
        headers=device_headers,
        json={"state": "SUCCESS", "installed_version": "9.9.9"},
    )
    assert mismatch.status_code == 422
    success = client.post(
        endpoint,
        headers=device_headers,
        json={"state": "SUCCESS", "installed_version": "2.0.0"},
    )
    assert success.status_code == 200
    assert success.json()["progress_percent"] == 100
    status = client.get(
        f"/api/devices/{device['id']}/firmware-status",
        headers=headers,
    )
    assert status.status_code == 200
    assert status.json()["installed_version"] == "2.0.0"
    assert status.json()["update_available"] is False


def test_failed_update_requires_code_and_stays_recoverable(client):
    headers = register(client)
    device = create_device(client, headers)
    report_version(client, device)
    release_id, _, _ = add_release()
    update = request_update(client, headers, device["id"], release_id).json()
    endpoint = f"/api/device/firmware/{update['id']}/status"
    device_headers = {"X-Device-API-Key": device["api_key"]}
    assert client.post(
        endpoint,
        headers=device_headers,
        json={"state": "FAILED", "message": "checksum mismatch"},
    ).status_code == 422
    failed = client.post(
        endpoint,
        headers=device_headers,
        json={
            "state": "FAILED",
            "failure_code": "CHECKSUM_MISMATCH",
            "message": "Existing partition remains active.",
        },
    )
    assert failed.status_code == 200
    assert failed.json()["state"] == "FAILED"
    assert failed.json()["failure_code"] == "CHECKSUM_MISMATCH"
    # A terminal failure releases the per-device lock for a later safe retry.
    assert request_update(
        client, headers, device["id"], release_id
    ).status_code == 200
