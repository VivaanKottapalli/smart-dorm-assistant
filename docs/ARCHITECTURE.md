# Architecture

Smart Dorm Assistant is a three-part system: ESP32 firmware captures room
conditions, FastAPI validates and persists device events, and React presents
account-scoped history and live state.

## Data path

```text
DHT11 / device state
        |
        v
ESP32 provisioning state machine
        |
        | verified NVS credentials
        v
ESP32 durable LittleFS queue
        |
        | X-Device-API-Key + stable event_id
        v
FastAPI ingestion service
        |
        +--> PostgreSQL sensor_readings (unique per device/event)
        +--> alert evaluation
        +--> device-scoped WebSocket broadcast
                          |
                          v
                  React dashboard
```

The device API key identifies one device. A human JWT identifies one user.
They are intentionally separate credentials and are never interchangeable.
PostgreSQL stores only the SHA-256 digest of each high-entropy device key; the
raw value is returned exactly once to the physical ESP32 in the normal
onboarding path and never passes through React. Legacy creation and explicit
owner rotation keep their one-time compatibility response.

Provisioning owns Wi-Fi and credential lifecycle. A hashed, expiring one-time
session binds the account-created device to a stable ESP32 hardware identifier.
The ESP32 exchanges the temporary code, stores the returned credential in a
CRC-protected NVS record, and submits its first authenticated reading. The
compiled `secrets.h` values are read only as a legacy first-boot migration
source. A change in verified device identity resets queued telemetry,
preventing offline records from being reassigned to another device.

## Backend boundaries

- `app/routers/` owns HTTP/WebSocket contracts and dependencies.
- `app/services/` owns transactions and business rules.
- `app/models/` and `app/schemas/` separate persistence from public contracts.
- `app/services/readings.py` handles idempotency, timestamp trust, and device
  health updates.
- `app/services/alerts.py` handles sustained violations, hysteresis, cooldown,
  acknowledgement, and resolution.
- `app/services/websockets.py` maintains account/device-scoped live
  subscriptions.
- `app/services/firmware.py` validates OTA compatibility and state
  transitions.
- `app/services/onboarding.py` owns one-time code hashing, atomic exchange,
  hardware binding, and connection state.
- `app/services/sharing.py` owns expiring invitations and role changes.

Alembic is the only schema owner. Application startup never mutates tables.

## Frontend boundaries

- `App.jsx` coordinates authenticated workspace state and page composition.
- `api.js` normalizes timeouts, network failures, API errors, and session
  expiry.
- `useDeviceWebSocket.js` owns ticket exchange, reconnect backoff, heartbeat
  responses, and duplicate suppression.
- `SensorChart.jsx` is lazy-loaded only for authenticated chart views.
- `OnboardingWizard.jsx`, `DeviceSharing.jsx`, `DeviceOnboarding.jsx`,
  `AlertsCenter.jsx`, and `FirmwareControls.jsx` own their focused workflows
  and accessible dialogs.
- `components/landing/` remains independent from authenticated data.

WebSocket updates provide immediacy. HTTP polling remains the source of
reconciliation after missed events or reconnects.

The detailed provisioning and sharing sequences are documented in
[Secure onboarding and sharing](ONBOARDING_AND_SHARING.md).

## Consistency and failure behavior

- A stable `(device_id, event_id)` uniqueness constraint prevents duplicate
  telemetry rows.
- Telemetry is committed before optional alerts and broadcasts; a live-client
  failure cannot erase a device reading.
- Device creation and default alert preferences commit atomically, preventing
  an unreachable device row when a one-time key has not been returned.
- Device status uses the larger of the configured minimum grace and three
  expected reporting intervals. The same threshold is returned to React and
  used by offline alert evaluation.
- The browser keeps historical data visible while live transport reconnects.
- Queue recovery chooses a valid current, temporary, or backup LittleFS file
  and salvages CRC-valid records from a damaged candidate when needed.
- Telemetry, provisioning verification, and OTA share one transport policy:
  verified HTTPS in production, or explicitly enabled private-address HTTP
  during local development.

## Scaling boundary

The WebSocket connection registry, authentication limiter, and firmware-check
throttle are process local. Their in-memory key/state maps are bounded. Run one
API worker for the current deployment. Horizontal scaling requires shared
pub/sub and a distributed rate-limit store; that is a known deployment
boundary, not hidden behavior.
