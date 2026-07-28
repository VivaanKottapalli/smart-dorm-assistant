# Telemetry, alerts, and firmware operations

## Database migrations

Run all application workers from a migrated schema:

```powershell
cd backend
.\venv\Scripts\python.exe -m alembic upgrade head
.\venv\Scripts\python.exe -m alembic current
```

- `0004_telemetry_resilience` adds device-scoped idempotency and queue-health
  fields.
- `0005_alerts` adds alert preferences, lifecycle records, and anti-spam state.
- `0006_firmware_ota` adds immutable release metadata and per-device update
  state.

## Telemetry idempotency

Firmware sends a stable `event_id` and monotonic `device_sequence`. PostgreSQL
enforces uniqueness on `(device_id, event_id)`. A duplicate submission returns
a successful `duplicate` result without inserting another row, recalculating
alerts, or broadcasting another reading.

`POST /api/device/telemetry/batch` accepts at most 25 authenticated records and
returns an accepted, duplicate, or rejected result for every item. Each item
uses an isolated transaction so one invalid record does not discard unrelated
valid records. Device API keys are hashed at rest and ownership is derived from
the authenticated device, never from request data.

## Alert defaults and lifecycle

Defaults are inserted only when a device/type preference is missing. Existing
preferences are never overwritten.

| Type | Default trigger | Minimum duration | Cooldown | Hysteresis |
| --- | --- | ---: | ---: | ---: |
| High temperature | above 82 F | 120 s | 900 s | 2 F |
| Low temperature | below 60 F | 120 s | 900 s | 2 F |
| High humidity | above 70% | 180 s | 900 s | 3% |
| Low humidity | below 30% | 180 s | 900 s | 3% |
| High noise | above 70 | 30 s | 600 s | 5 |
| Light range | outside 80-1200 | 180 s | 900 s | 20 |
| Environment score | below 55 | 180 s | 900 s | 5 |
| Device offline | reporting grace plus 30 s | 30 s | 300 s | n/a |
| Repeated upload failure | 3+ retries | immediate | 600 s | 1 |
| Firmware available | newer compatible release | immediate | 24 h | n/a |

A sustained violation creates one `ACTIVE` alert. Continued violations update
that row. A user can move it to `ACKNOWLEDGED`; recovery moves either open state
to `RESOLVED`. Hysteresis prevents boundary flapping, and cooldown delays a new
alert after resolution. The offline scanner compares `last_seen` to the larger
of the configured online threshold and the device reporting interval, then adds
the preference's violation duration. Ownership is enforced on every user
endpoint.

The WebSocket sends `alert_created`, `alert_updated`, `alert_acknowledged`, and
`alert_resolved` only after committed state changes. Browser notifications use
the Notification API while the application is open. They are not service-worker
push and cannot provide guaranteed background delivery. Permission is requested
only from the Alert panel's explicit enable action; in-app alerts remain the
fallback.

## Firmware release procedure

Firmware files are not publicly uploadable. A trusted local operator copies and
registers a built binary:

```powershell
cd backend
.\venv\Scripts\python.exe .\scripts\register_firmware.py `
  "C:\builds\SmartDormESP32.ino.bin" `
  --version 2.2.0 `
  --hardware esp32-generic `
  --channel stable `
  --minimum-version 2.1.0 `
  --notes "Telemetry stability update"
```

The command validates semantic versions, the hardware-specific filename, and
the configured size limit; computes SHA-256; copies to
`FIRMWARE_STORAGE_DIR`; and stores immutable metadata. Only the release record
and checksum are exposed to owners. Raw binaries are ignored by Git.

Owners review compatibility with `GET /api/firmware/releases?device_id=<id>`
and initiate with `POST /api/devices/<id>/firmware-update`. A device uses only
its API key to poll `/api/device/firmware/pending`, download its specifically
approved update, and report allowed transitions. Disabled devices and owners of
other devices are rejected. Downgrades and same-version installs are blocked.

Operational recovery:

1. If download or checksum verification fails, fix connectivity or register a
   correct immutable release and request it again.
2. If the candidate cannot boot and bootloader rollback is enabled, the
   previous partition is selected automatically.
3. If rollback support is unavailable or both slots are invalid, use the tested
   serial bootloader procedure to flash a known-good build.
4. Never enable public HTTP OTA. Configure the production root CA and keep
   trusted release registration restricted to operators.

Current integrity uses SHA-256 plus authenticated metadata and transport.
Cryptographic image signing is not yet implemented and is the next recommended
firmware-security improvement.
