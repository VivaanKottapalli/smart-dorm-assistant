<div align="center">
  <img src="frontend/src/assets/hero.png" alt="Smart Dorm Assistant device concept" width="220" />
  <h1>Smart Dorm Assistant</h1>
  <p><strong>A production-minded IoT platform that turns room telemetry into live context, resilient history, and actionable device health.</strong></p>

  [![CI](https://github.com/VivaanKottapalli/smart-dorm-assistant/actions/workflows/ci.yml/badge.svg)](https://github.com/VivaanKottapalli/smart-dorm-assistant/actions/workflows/ci.yml)
  ![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=061018)
  ![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?logo=fastapi&logoColor=white)
  ![ESP32](https://img.shields.io/badge/ESP32-Firmware-E7352C?logo=espressif&logoColor=white)
  ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
</div>

Smart Dorm Assistant is an end-to-end embedded and full-stack project built by
[Vivaan Kottapalli](https://github.com/VivaanKottapalli). An ESP32 measures the
room, preserves readings through network failures, and authenticates directly
to a FastAPI service. React presents the latest conditions, historical trends,
device health, alerts, sharing, onboarding, and firmware updates in one
responsive interface.

This repository is intentionally more than a dashboard demo: it includes the
firmware state machines, database migrations, ownership model, idempotent
ingestion, failure recovery, real-time transport, automated tests, CI, and
deployment documentation needed to explain how the system behaves when the
network, browser, backend, or physical device fails.

> **Status:** v1.0 release candidate. The current physical prototype measures
> temperature and humidity with a DHT11 and drives an SSD1306 OLED. Light and
> noise contracts are supported end to end, but their production sensor parts
> and GPIOs are deliberately not claimed as finalized. See the
> [release report](docs/V1_RELEASE_REPORT.md) and
> [Revision A hardware specification](hardware/rev-a/HARDWARE_SPEC.md).

## Product flow

1. A user registers and creates a monitor in the dashboard.
2. The dashboard generates a short-lived, one-use setup code.
3. The ESP32 exposes a password-protected setup network and captive portal.
4. The physical device—not React—exchanges the code for its permanent key.
5. Readings are buffered locally, ingested idempotently, stored in PostgreSQL,
   and broadcast to authorized dashboard sessions.
6. The user receives live conditions, historical context, device health,
   configurable alerts, and owner-approved OTA controls.

## What makes the project technically interesting

| Area | Engineering work |
| --- | --- |
| Secure onboarding | One-use hashed setup codes, hardware binding, atomic credential activation, NVS CRC protection, no permanent key exposure to the browser |
| Reliable telemetry | Bounded LittleFS queue, power-loss recovery, oldest-first replay, exponential backoff, device-generated event IDs, database idempotency |
| Real-time UX | Device-scoped WebSocket tickets, reconnect backoff with jitter, duplicate suppression, HTTP reconciliation fallback |
| Device lifecycle | Ownership and sharing roles, rename/disable/delete, key rotation, automatic return to setup when credentials are revoked |
| Actionable alerts | Duration gates, hysteresis, cooldown, acknowledgement/resolution lifecycle, offline detection, browser-open notifications |
| Safe OTA | Owner approval, semantic-version rules, hardware compatibility, SHA-256 and size verification, dual-image partitions, failure reporting |
| Product frontend | Cinematic public site, responsive authenticated workspace, reduced-motion support, accessible dialogs and controls |
| Delivery discipline | Alembic-only schema ownership, Docker Compose, health/readiness probes, security headers, CI across Python, React, and ESP32 builds |

## Architecture

```mermaid
flowchart LR
    Sensors["DHT11 + expansion sensors"] --> ESP["ESP32 firmware"]
    OLED["SSD1306 OLED"] <--> ESP
    ESP --> Queue["LittleFS durable queue"]
    Queue -->|"X-Device-API-Key + event_id"| API["FastAPI services"]
    API --> DB[("PostgreSQL")]
    API --> Rules["Alert evaluation"]
    API --> OTA["Firmware release service"]
    API -->|"scoped WebSocket"| UI["React dashboard"]
    DB --> UI
    Owner["Authenticated owner"] -->|"one-use setup code"| ESP
```

Human and device identities are deliberately separate. Users authenticate with
JWTs; ESP32 devices use high-entropy device keys. PostgreSQL stores only the
SHA-256 digest of each device key. Telemetry is committed before optional alert
evaluation and broadcasting, so a live-client failure cannot erase a reading.

Read the [architecture deep dive](docs/ARCHITECTURE.md) or the concise
[engineering case study](docs/ENGINEERING_CASE_STUDY.md).

## Features

### Firmware and hardware

- FreeRTOS tasks for sensing, provisioning, telemetry, OLED rendering, buttons,
  heartbeat, and OTA
- SSD1306 Boot, Home, Environment, Score, Device, Alerts, Setup, and Quick
  Actions screens
- Captive-portal and Chrome/Edge Web Serial provisioning
- Versioned, CRC-protected two-slot credentials in NVS
- Persistent, bounded telemetry buffering with corrupt-record recovery
- Non-aggressive retry classification and automatic revoked-device reset
- Dual-image OTA partition layout with recovery-oriented state reporting

### Backend

- FastAPI service layer with normalized errors and request IDs
- PostgreSQL models and seven Alembic migrations
- JWT authentication, device ownership, viewer/manager sharing, and invitations
- Device-key authentication with hashed-at-rest credentials
- Single and batch idempotent telemetry ingestion
- Historical queries, SQL summaries, device status, alerts, and firmware APIs
- Device-scoped WebSockets with short-lived handshake tickets
- CORS validation, payload limits, security headers, credential-safe logging,
  and bounded authentication throttling

### Frontend

- React/Vite landing page and authenticated workspace
- Overview, Analytics, Devices, and Settings experiences
- Guided monitor creation, QR/setup-code onboarding, and USB configuration
- Live readings, reconnect state, charts, recommendations, and device metadata
- Alert center, preferences, acknowledgement, and respectful notification opt-in
- Firmware controls and role-aware device sharing
- Responsive layouts, keyboard support, and `prefers-reduced-motion` behavior

## Technology

| Layer | Stack |
| --- | --- |
| Device | ESP32 Arduino core, C++17 policy helpers, FreeRTOS, LittleFS, NVS, SSD1306, DHT11 |
| API | Python, FastAPI, SQLAlchemy, Pydantic, Alembic, JWT/bcrypt |
| Data | PostgreSQL 17 |
| Web | React 19, Vite, Recharts, Framer Motion, GSAP, Lenis |
| Realtime | Native WebSockets with scoped tickets and HTTP reconciliation |
| Delivery | Docker Compose, nginx, GitHub Actions, Pytest, Vitest, Ruff, ESLint |

## Repository map

```text
smart-dorm-assistant/
├── backend/
│   ├── app/                 # routers, services, models, schemas, security
│   ├── alembic/             # versioned PostgreSQL migrations
│   ├── tests/               # API, security, alerts, OTA, onboarding tests
│   └── Dockerfile
├── frontend/
│   ├── src/components/      # onboarding, alerts, sharing, firmware controls
│   ├── src/pages/           # public landing experience
│   ├── src/hooks/           # WebSocket and viewport behavior
│   └── Dockerfile
├── esp32/                   # complete firmware, partitions, policy tests
├── hardware/rev-a/          # PCB specification and explicit design gates
├── docs/                    # architecture, API, deployment, release evidence
├── compose.yaml
└── .github/workflows/ci.yml
```

## Run locally

### Prerequisites

- Python 3.11+
- Node.js 22+
- PostgreSQL 15+
- Arduino IDE/CLI only when building or flashing firmware

### Backend

```powershell
cd backend
Copy-Item .env.example .env
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
python -m alembic upgrade head
uvicorn app.main:app --reload --host 0.0.0.0 --port 8010
```

Set a real `DATABASE_URL` and a random `JWT_SECRET_KEY` in `backend/.env`.
FastAPI never creates or changes tables at startup; Alembic owns the schema.

### Frontend

```powershell
cd frontend
Copy-Item .env.example .env
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). API documentation is
available at [http://localhost:8010/docs](http://localhost:8010/docs).

### Docker Compose

```powershell
Copy-Item .env.docker.example .env
# Replace the example database and JWT secrets first.
docker compose up --build
```

The production frontend is then served on `http://localhost:8080`. See
[deployment](docs/DEPLOYMENT.md) for TLS, LAN-device access, health checks,
volumes, and production boundaries.

### Firmware

The firmware build, partition-size check, wiring assumptions, serial setup,
flashing steps, screen behavior, and physical verification matrix are in the
[ESP32 guide](esp32/README.md). Never commit `esp32/secrets.h`.

## Quality gates

```powershell
cd backend
.\venv\Scripts\python.exe -m ruff check app tests
.\venv\Scripts\python.exe -m compileall -q app
.\venv\Scripts\python.exe -m pytest -q
.\venv\Scripts\python.exe -m alembic check

cd ..\frontend
npm run lint
npm test
npm run build
```

GitHub Actions additionally runs dependency audits, native C++ policy tests,
the complete pinned ESP32 build, and the OTA-slot size gate. Physical hardware
and Docker Engine checks remain explicitly separate from simulated or static
verification.

## Security and design boundaries

- Production requires HTTPS/WSS, an explicit CORS allowlist, strong independent
  secrets, and an edge rate limiter.
- The current WebSocket registry and application throttles are process-local;
  run one API worker until shared pub/sub and distributed limits are introduced.
- OTA binaries are authenticated and SHA-256 verified but are not yet digitally
  signed.
- Browser notifications work while the app is open; background push is not
  claimed.
- The current browser JWT uses local storage. A documented secure-cookie,
  refresh-token, revocation, and CSRF migration remains future hardening.
- The PCB Revision A directory is a specification and design-input gate, not a
  fabricated claim of a production board.

These boundaries are documented because engineering judgment includes knowing
what a system does **not** guarantee.

## Documentation

- [Engineering case study](docs/ENGINEERING_CASE_STUDY.md)
- [Architecture](docs/ARCHITECTURE.md)
- [API guide](docs/API.md)
- [Secure onboarding and sharing](docs/ONBOARDING_AND_SHARING.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Operations, alerts, and OTA](backend/OPERATIONS.md)
- [Firmware and physical verification](esp32/README.md)
- [Revision A hardware specification](hardware/rev-a/HARDWARE_SPEC.md)
- [Release checklist](docs/RELEASE.md)
- [Verification report](docs/V1_RELEASE_REPORT.md)
- [Security policy](SECURITY.md)
- [Contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)

## Author

Designed and implemented by
**[Vivaan Kottapalli](https://github.com/VivaanKottapalli)** as a portfolio-scale
embedded systems and full-stack engineering project.
