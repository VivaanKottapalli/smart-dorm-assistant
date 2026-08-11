# Engineering case study

## The problem

Room conditions influence sleep, focus, and comfort, but a raw temperature
number is not very useful by itself. Smart Dorm Assistant explores how a small
physical monitor can reliably turn environmental signals into personal context
without treating the device, network, backend, and browser as if they are
always available at the same time.

The implementation spans embedded firmware, API and database design, real-time
delivery, security, product UI, operations, and hardware planning. The goal was
not merely to make a graph move; it was to make the complete ownership and data
path understandable and recoverable.

## Constraints

- The physical prototype is a resource-constrained ESP32 with a small OLED and
  intermittent Wi-Fi.
- Device credentials must survive reboots but must not be exposed to React.
- A reading may be retried after the backend committed it but before the device
  received the response.
- Users must see current state quickly without losing history during a live
  connection failure.
- Device deletion, disabling, sharing, and key rotation need different security
  behavior.
- Firmware updates must preserve a recoverable image and reject incompatible or
  corrupted candidates.
- Local development must remain practical on a private LAN without weakening
  the production transport policy.

## Key decisions

### Separate human and device identities

Human requests use JWTs and explicit ownership/membership checks. The ESP32
uses a high-entropy device key that is returned only during a physical,
one-time exchange. PostgreSQL stores its SHA-256 digest, while the ESP32 stores
the credential in a versioned, CRC-protected NVS record.

This avoids placing a human token in firmware and prevents the browser from
becoming a permanent device-secret transport.

### Make retries safe instead of pretending they do not happen

Every reading has a stable device-generated event ID. PostgreSQL enforces
uniqueness per device, so a retry returns a safe duplicate result rather than
creating a second row. The firmware queue drains oldest first and classifies
retryable, rejected, disabled, and revoked responses differently.

When a device credential is revoked—such as after ownership deletion—the
firmware clears the identity and old queue and returns to setup. A disabled
device retains its credentials and pauses, allowing the owner to restore it
without physical reprovisioning.

### Commit before broadcasting

Telemetry is stored before alert evaluation and WebSocket publication. A
failed browser connection therefore cannot roll back or erase a physical
reading. The frontend merges reading IDs from WebSocket and HTTP paths, and
periodically reconciles with the API after reconnects.

### Treat provisioning as a state machine

The ESP32 owns Wi-Fi connection, temporary setup, credential verification,
promotion, cancellation, recovery, and reset states. The captive portal and
Web Serial interfaces submit temporary setup data, but only the ESP32 performs
the permanent-key exchange.

Power loss during promotion is handled with active and pending NVS slots. A
change in verified identity resets buffered telemetry so data cannot cross
account boundaries.

### Make alerting stateful

An alert is not created for every threshold crossing. Rules support minimum
violation duration, hysteresis, cooldown, acknowledgement, and resolution.
Offline state uses expected reporting cadence rather than a single missed
packet.

### Preserve a recovery path for OTA

The firmware uses two application slots. Update selection checks semantic
versions, hardware compatibility, image size, and SHA-256 before finalizing the
candidate. Progress is monotonic, failures are reported when connectivity
returns, and the existing image remains the recovery path.

## Failure modes deliberately handled

| Failure | System behavior |
| --- | --- |
| Wi-Fi/backend outage | Persist readings locally and retry with bounded exponential backoff |
| Duplicate device retry | Return a duplicate result without another database row or broadcast |
| Browser WebSocket loss | Keep current data visible, reconnect with jitter, reconcile over HTTP |
| Invalid/revoked device key | Clear old identity and queue; return the monitor to setup |
| Temporarily disabled device | Pause without deleting credentials |
| Power loss during credential update | Recover the last valid active/pending NVS record |
| Corrupt telemetry record/file | Validate CRCs, salvage valid records, compact safely |
| Bad OTA candidate | Reject or abort without replacing the running image |
| User without ownership | Reject device-scoped API and WebSocket access |

## Verification strategy

The repository separates deterministic automated gates from physical claims:

- Pytest covers authentication, ownership, telemetry, alerts, onboarding,
  sharing, security, and OTA services.
- Vitest and Testing Library cover API error behavior, dashboard utilities,
  onboarding, sharing, firmware controls, WebSocket lifecycle, and persistent
  viewport reveals.
- Native C++ tests exercise telemetry, provisioning, and OTA policies with
  strict compiler warnings.
- CI compiles the complete ESP32 sketch with pinned dependencies and rejects an
  image that exceeds the inactive OTA slot.
- Alembic upgrade and drift checks enforce explicit schema ownership.
- A separate physical matrix covers real Wi-Fi, OLED/sensors, serial recovery,
  power loss, queue recovery, and OTA behavior.

The latest evidence and remaining manual gates are recorded in the
[verification report](V1_RELEASE_REPORT.md).

## What I would build next

1. Finalize the light/noise sensor choices and ESP32-S3 PCB Revision A inputs.
2. Add digitally signed firmware verification and secure-boot provisioning.
3. Move browser authentication to short-lived secure cookies with refresh
   rotation, revocation, and CSRF protection.
4. Add shared pub/sub and a distributed limiter for multi-worker deployment.
5. Complete a Docker Engine deployment and a measured physical release matrix.

## Interview discussion points

- Why device identity is distinct from a user session
- How idempotency handles ambiguous network outcomes
- Why a disabled device and a deleted device should behave differently
- Where transaction boundaries belong in telemetry ingestion
- How the queue protects both durability and ownership isolation
- Why real-time delivery still needs reconciliation
- What SHA-256 does and does not guarantee for OTA security
- Which guarantees require physical testing instead of unit tests
