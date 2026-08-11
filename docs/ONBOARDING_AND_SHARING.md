# Secure onboarding and sharing

The normal product flow never asks a user to edit firmware or copy a permanent
device API key. The browser creates a short-lived setup session; the physical
ESP32 performs the one-time exchange and stores the resulting credential in
NVS. The permanent credential is never returned to React, placed in a QR code,
sent over Web Serial, or written to application logs.

## Captive-portal provisioning

```mermaid
sequenceDiagram
    actor User
    participant React
    participant API as FastAPI
    participant DB as PostgreSQL
    participant ESP as ESP32

    User->>React: Add Monitor
    React->>API: POST /devices/onboarding (JWT)
    API->>DB: Create device + hashed one-time session atomically
    API-->>React: Public device, setup code, expiry, safe QR payload
    User->>ESP: Join SmartDorm-XXXX
    User->>ESP: Submit Wi-Fi + one-time setup code
    ESP->>API: Provisioning progress
    API-->>React: Authorized WebSocket status
    ESP->>API: POST /device-provisioning/exchange
    API->>DB: Lock session, consume once, hash permanent key
    API-->>ESP: Permanent device key (no-store)
    ESP->>ESP: Store versioned credential in NVS
    ESP->>API: First authenticated sensor reading
    API->>DB: Store reading and mark onboarding connected
    API-->>React: First-reading + connected events
```

The setup access point uses a per-boot password shown on the OLED. The captive
portal asks only for Wi-Fi network, Wi-Fi password, and the temporary Smart
Dorm setup code. It scans visible networks, accepts hidden SSIDs, validates
inputs, exposes safe progress, and returns to a recoverable setup state after a
bad password, expired code, network outage, or rejected exchange.

## Web Serial provisioning

Web Serial is a secondary desktop path. It requires a direct click and the
browser's standard serial-device picker; the application cannot silently open
a serial port.

```mermaid
sequenceDiagram
    actor User
    participant React
    participant Browser as Web Serial picker
    participant ESP as ESP32
    participant API as FastAPI

    User->>React: Configure over USB
    React->>Browser: navigator.serial.requestPort()
    Browser->>User: Select and approve a port
    React->>ESP: hello (protocol version 1)
    ESP-->>React: smart_dorm identity response
    User->>React: Enter Wi-Fi details
    React->>ESP: Wi-Fi + setup code + provisioning URL
    ESP-->>React: Safe progress events
    ESP->>API: Exchange one-time setup code
    API-->>ESP: Permanent device key
    ESP->>ESP: Store key in NVS
    ESP->>API: First reading
    API-->>React: Authorized WebSocket completion event
```

The serial protocol is UTF-8, newline-delimited JSON. Every message has
`protocol_version: 1`.

Browser to device:

```json
{"type":"hello","protocol_version":1}
{"type":"configure","protocol_version":1,"wifi_ssid":"Dorm Wi-Fi","wifi_password":"...","setup_code":"ABCDE-23456","provisioning_url":"https://api.example/device-provisioning/exchange"}
```

Device to browser:

```json
{"type":"smart_dorm","protocol_version":1,"hardware_id":"esp32-A1B2C3D4E5F6","configured":false}
{"type":"progress","protocol_version":1,"status":"wifi_connecting"}
```

Allowed progress values are `credentials_received`, `wifi_connecting`,
`wifi_connected`, `exchanging_code`, `authenticated`,
`first_reading_sent`, and `failed`. Lines larger than the firmware buffer,
malformed JSON, unknown message types, and unsupported protocol versions are
rejected. Wi-Fi credentials and permanent device credentials are never echoed.

Web Serial is currently supported by Chromium desktop browsers such as Chrome
and Edge. Firefox, Safari, iOS, and many embedded browsers require the Wi-Fi
captive-portal path.

## Onboarding state

```mermaid
stateDiagram-v2
    [*] --> waiting_for_connection
    waiting_for_connection --> wifi_connecting
    wifi_connecting --> wifi_connected
    wifi_connected --> exchanging_code
    exchanging_code --> authenticated
    authenticated --> waiting_for_first_reading
    waiting_for_first_reading --> connected
    waiting_for_connection --> expired
    wifi_connecting --> failed
    exchanging_code --> failed
    waiting_for_first_reading --> failed
    waiting_for_connection --> cancelled
    expired --> waiting_for_connection: Generate new code
    failed --> waiting_for_connection: Restart setup
    cancelled --> waiting_for_connection: Restart setup
```

The server owns the state. React consumes existing device-scoped WebSocket
events and polls `GET /devices/{id}/onboarding/status` every three seconds
while setup is active. A pending device shows **Finish setup** on the Devices
page after a refresh. Closing the wizard preserves the session; **Cancel
setup** explicitly invalidates it.

## Setup-code security

- Codes contain ten symbols from an ambiguity-reduced alphabet and about
  50 bits of cryptographic randomness.
- Only an HMAC-SHA256 digest is stored.
- A code is scoped to one owner, one device, one session, and a ten-minute
  expiry.
- Regeneration and cancellation invalidate the prior digest.
- Exchange obtains a row lock, checks the attempt budget, binds a stable
  hardware identifier, consumes the session, and mints the permanent key in
  one transaction.
- A successful code cannot be replayed. Concurrent redemption yields one
  credential at most.
- Invalid, expired, used, and unrelated codes use a generic response.
- Process-local IP and hashed-identity limits supplement the per-session
  attempt counter. Production still needs edge rate limiting.
- Exchange responses use `Cache-Control: no-store`.
- Production configuration requires an HTTPS provisioning base URL and
  rejects the insecure-development override.

The non-secret QR payload is versioned and contains only `version`,
`session_id`, `setup_code`, `provisioning_url`, and `expires_at`. It never
contains a JWT, account identity, Wi-Fi credential, or permanent key.

## Hardware identity and reset recovery

Firmware reports the ESP32 eFuse MAC as a stable `esp32-...` identifier. It
helps prevent accidental double binding but is not an authenticator. A hardware
identifier already bound to a device cannot be claimed by another device or
account through a setup code.

Ownership transfer is intentionally not implicit. The current recovery path is:

1. The existing owner removes or transfers access through an administrator-led
   recovery procedure.
2. The physical owner performs the documented long-hold factory reset.
3. A new onboarding session is created.

Deleting browser storage or reflashing only the frontend does not transfer a
monitor. If physical control and account ownership conflict, stop and resolve
ownership before clearing the server binding.

## Sharing invitation flow

```mermaid
sequenceDiagram
    actor Owner
    participant React
    participant API as FastAPI
    participant DB as PostgreSQL
    actor Recipient

    Owner->>React: Share Monitor
    React->>API: POST /devices/{id}/invitations
    API->>DB: Store expiring invitation
    API-->>Owner: Generic invitation-created response
    Recipient->>API: GET /sharing/invitations
    API-->>Recipient: Invitations for normalized signed-in email
    Recipient->>API: POST /sharing/invitations/{id}/accept
    API->>DB: Consume invitation and create membership once
    Recipient->>API: Read device/history or request WS ticket
    API->>DB: Enforce membership role
    API-->>Recipient: Authorized device data
```

Devices remain private by default. Invitations expire after seven days, can be
accepted only by the matching signed-in email, can be revoked, and do not
reveal whether an unrelated email already has an account.

| Capability | Owner | Manager | Viewer |
| --- | :---: | :---: | :---: |
| View device, live telemetry, history, status | Yes | Yes | Yes |
| Subscribe to device WebSocket | Yes | Yes | Yes |
| Edit name, location, ordinary settings | Yes | Yes | No |
| View/update alert rules and acknowledge alerts | Yes | Yes | No |
| Manage sharing or transfer ownership | Yes | No | No |
| Rotate permanent credential | Yes | No | No |
| Manage OTA | Yes | No | No |
| Disable or delete device | Yes | No | No |
| Leave a shared device | N/A | Yes | Yes |

Every permission is checked by FastAPI. Hiding a frontend control is only a UX
measure and is not an authorization boundary.

## API surface

User JWT:

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/devices/onboarding` | Create device and one-time setup session |
| `GET` | `/devices/{id}/onboarding/status` | Restore current server state |
| `POST` | `/devices/{id}/onboarding/regenerate` | Invalidate and replace code |
| `POST` | `/devices/{id}/onboarding/restart` | Reset a recoverable session |
| `POST` | `/devices/{id}/onboarding/cancel` | Explicitly cancel setup |
| `POST` | `/devices/{id}/onboarding/test` | Distinguish cloud/session/device state |
| `POST` | `/devices/{id}/onboarding/rotate-credential` | Start physical reprovisioning without exposing a new key to the browser |
| `GET` | `/devices/{id}/sharing` | Members and pending invitations |
| `POST` | `/devices/{id}/invitations` | Create owner-authorized invitation |
| `DELETE` | `/devices/{id}/invitations/{invite}` | Revoke invitation |
| `PATCH` / `DELETE` | `/devices/{id}/members/{membership}` | Change or revoke access |
| `GET` | `/sharing/invitations` | Current account's incoming invitations |
| `POST` | `/sharing/invitations/{invite}/accept` | Accept once |
| `POST` | `/devices/{id}/sharing/leave` | Leave a shared device |

Device provisioning:

| Method | Path | Authentication |
| --- | --- | --- |
| `POST` | `/device-provisioning/progress` | Active setup code before exchange, device key afterward |
| `POST` | `/device-provisioning/exchange` | One-time setup code; returns permanent key once |

The legacy `POST /devices` endpoint remains for already-integrated clients and
is marked deprecated. It still returns a raw key once. New product UI does not
call it. Removal requires a versioned API transition and migration plan for
legacy provisioning clients.

## Local development and production transport

Set:

```dotenv
PROVISIONING_CODE_MINUTES=10
PROVISIONING_MAX_ATTEMPTS=8
PROVISIONING_BASE_URL=http://192.168.1.20:8010
PROVISIONING_ALLOW_INSECURE_LOCAL=true
SHARING_INVITATION_DAYS=7
```

Plain HTTP is accepted only when the explicit development flag is enabled and
the configured host is localhost or an RFC1918/private address. The ESP32 must
use the computer's LAN address, not `127.0.0.1`. Production startup requires an
HTTPS `PROVISIONING_BASE_URL`, forbids the insecure flag, and firmware must
compile a trusted root CA in `FirmwareConfig.h`.

## Recovery checklist

- **Expired/used code:** choose **Generate new code**; the previous code stays
  invalid.
- **Wrong Wi-Fi password/network missing:** reconnect to `SmartDorm-XXXX`,
  correct the fields, and retry.
- **Refresh or closed wizard:** open Devices and choose **Finish setup**.
- **Backend unavailable:** keep the device powered; restore the API, then
  choose **Test connection** or retry.
- **First reading delayed:** setup can be authenticated without claiming the
  monitor is connected; check the status timeline and device/OLED network
  state.
- **USB cable disconnected/port busy:** close Arduino Serial Monitor, reconnect
  a data-capable cable, and choose **Detect USB Monitor** again.
- **Hardware already assigned:** do not bypass the binding. Use the explicit
  ownership/factory-reset recovery process.
- **Lost or suspected credential:** the owner can rotate the key. Existing
  firmware must then be reprovisioned with a new one-time session.

## Physical validation still required

Automated builds cannot prove RF, captive-portal probes, NVS power-loss
semantics, or a specific USB bridge. Before a hardware release, verify:

- phone and laptop captive-portal discovery at 390 px and desktop widths;
- visible/hidden/open/WPA Wi-Fi networks and wrong-password recovery;
- code expiry, regeneration, cancellation, and backend outage;
- ESP32 reboot during each onboarding state;
- NVS promotion during forced power loss;
- first reading and live dashboard completion;
- Chrome/Edge port selection, disconnect, malformed serial traffic, and retry;
- factory reset and already-bound-device recovery;
- production HTTPS certificate validation on the physical ESP32.
