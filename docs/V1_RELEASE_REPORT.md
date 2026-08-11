# Smart Dorm Assistant v1.0-rc.1 release report

## Executive summary

Smart Dorm Assistant is a software-complete release candidate spanning ESP32
firmware, a FastAPI/PostgreSQL service, and a React application. Authentication,
device ownership and sharing, secure onboarding, idempotent telemetry, alerts,
WebSockets, OTA, offline recovery, migrations, and the production builds pass
their available automated gates.

The release intentionally distinguishes verified software behavior from work
that still requires a physical test matrix. No public endpoint was removed,
and the migration chain is non-destructive.

## Release surface

```text
backend/             FastAPI services, PostgreSQL models, migrations, tests
frontend/            Public product site and authenticated React workspace
esp32/               Production sketch, queue/provisioning/OTA policies, tests
hardware/rev-a/      PCB design inputs and explicit hardware design gates
docs/                Architecture, API, operations, deployment, release evidence
compose.yaml         PostgreSQL, API, and nginx-served web application
.github/workflows/   Python, web, dependency, policy, and ESP32 build gates
```

## Notable engineering improvements

- **Security:** context-bound JWTs, device-scoped WebSocket tickets, bounded
  authentication throttling, validated CORS, request limits, security headers,
  credential-redacting logs, and ownership checks across device resources.
- **Provisioning:** a real WPA2 setup AP/captive portal, network scanning,
  hidden SSIDs, one-use setup codes, authenticated server verification,
  two-slot CRC-protected NVS storage, reconfiguration, and factory reset.
- **Reliability:** a mutex-protected bounded LittleFS queue, temp/backup
  recovery, valid-record salvage, durable drop metrics, identity isolation,
  paced retry, and idempotent database ingestion.
- **Device lifecycle:** owner/viewer/manager roles, invitations, key rotation,
  disabling, deletion, and automatic return to setup after credential
  revocation.
- **OTA:** semantic-version and compatibility rules, downgrade prevention,
  checksum/size validation, monotonic progress, safe abort, and dual-image
  recovery partitions.
- **Frontend:** resilient API errors, live reconnect handling, lazy charts,
  accessible onboarding/alerts/sharing/firmware flows, responsive layouts,
  reduced motion, and persistent viewport reveals.
- **Delivery:** non-root backend image, nginx SPA/security/timeouts, migrated
  startup ordering, persistent volumes, health checks, CI caching, dependency
  audits, and a pinned ESP32 compile.

## Verification performed on 2026-08-11

| Gate | Result |
| --- | --- |
| Backend Ruff | Passed |
| Backend bytecode compile | Passed |
| Backend tests | 56 passed |
| Alembic current/check | `0007_onboarding_sharing (head)`; no drift |
| Python dependency consistency | Passed |
| Python vulnerability audit | No known vulnerabilities |
| Frontend tests | 27 passed across 8 files |
| Frontend ESLint | Passed |
| Frontend production build | Passed |
| npm audit | 0 vulnerabilities, including development dependencies |
| Native firmware policy tests | Telemetry, provisioning, and OTA passed with warnings treated as errors |
| ESP32 Arduino compile | Passed with ESP32 core 3.3.10; sketch 1,243,192 bytes |
| Firmware binary / OTA slot | 1,243,344 / 1,900,544 bytes; 657,200 bytes remain |
| Firmware static RAM | 54,456 / 327,680 bytes (16%) |

The automated tests use isolated data and verify authentication, ownership,
normal and duplicate readings, batch limits, alert lifecycles, secure
onboarding, sharing, WebSocket behavior, OTA policy, frontend error handling,
and persistent animation behavior. Generated binaries, local environment files,
runtime logs, and device secrets are ignored and are not release artifacts.

## Remaining physical and deployment gates

- Final sensor selection, PCB pin mapping, enclosure, power budget, and measured
  stack/heap high-water marks
- Captive portal behavior across phone and laptop clients, hidden networks,
  connection failures, power loss during NVS promotion, and factory reset
- LittleFS outage/reboot/corruption/capacity/idempotency matrix on hardware
- Approved, interrupted, incompatible, and rollback OTA scenarios
- Real sensor/offline-alert timing and browser-notification permission UX
- Docker Engine build/start, persistent-volume, health, and shutdown checks

## Known boundaries

- OTA images are authenticated and SHA-256 checked but not digitally signed.
- Multi-worker WebSockets and application throttles require shared pub/sub and a
  distributed limiter.
- Browser bearer tokens remain in local storage until the documented secure
  cookie, refresh, revocation, and CSRF migration.
- The repository owner must choose a license before declaring a final public
  v1.0 release.

Breaking changes: none.

Release decision: keep the `v1.0-rc.1` designation until the owner chooses a
license and the physical and Docker validation matrices are complete.
