# Smart Dorm Assistant

React/Vite dashboard, FastAPI API, PostgreSQL storage, and ESP32 sensor ingestion.

The authenticated dashboard uses a device-scoped WebSocket for immediate
updates and keeps HTTP polling as a fallback and periodic reconciliation path.

## Local setup (PowerShell)

Start a local PostgreSQL service and create an empty `smart_dorm` database.

Backend:

```powershell
cd backend
Copy-Item .env.example .env
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m alembic upgrade head
uvicorn main:app --reload --host 0.0.0.0 --port 8010
```

The API intentionally does not create or change tables at startup. Alembic owns
schema changes.

Frontend (a second terminal):

```powershell
cd frontend
Copy-Item .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`. Vite may use port 5174 when 5173 is occupied.

## Frontend routes

| Route | Purpose |
| --- | --- |
| `/` | Public cinematic product landing page |
| `/login` | Existing JWT sign-in flow |
| `/register` | Existing account registration flow |
| `/dashboard` | Authenticated live monitoring dashboard |

Public calls to action preserve authentication state: signed-out visitors are
sent to registration or sign-in, while signed-in visitors go directly to the
dashboard. Direct dashboard visits without a token redirect to `/login`.

## Landing-page architecture

The landing page lives in `frontend/src/pages/LandingPage.jsx`. Its reusable
sections are in `frontend/src/components/landing/`:

- `Navbar.jsx` — fixed navigation, section links, auth routes, and mobile menu
- `HeroSection.jsx` and `ProductVisual.jsx` — editorial hero and CSS-built device
- `ImpactSection.jsx` — light editorial chapter explaining why combined signals matter
- `ScrollStory.jsx` plus the stage components — pinned four-stage hardware-to-intelligence story
- `DashboardPreview.jsx` — public sample preview; the authenticated dashboard
  continues to use live API data in `App.jsx`
- `InsideDeviceSection.jsx` — exploded sensor and ESP32 hardware view
- `ArchitectureSection.jsx` — curved, animated room-to-dashboard data journey
- `AnalyticsStorySection.jsx` — full-width historical pattern visualization
- `FinalCTA.jsx`, `Footer.jsx`, and `Primitives.jsx` — reusable closing UI

The visual tokens and responsive system are in
`frontend/src/styles/design-tokens.css` and
`frontend/src/styles/landing.css`. Authentication and every authenticated screen
share the same near-black visual system in `frontend/src/App.css`, with a
different composition for overview, analytics, devices, and settings.

## Animation system

- Framer Motion handles component entrances, one-time chart drawing, and card
  transitions.
- GSAP ScrollTrigger pins and scrubs the four-stage desktop hardware story.
- Lenis smooths wheel scrolling without hijacking navigation.
- Mobile and tablet layouts use a stacked version of the story instead of the
  desktop pinned scene.
- `prefers-reduced-motion` disables smooth scrolling and pinning, shortens CSS
  motion to a static presentation, and keeps every story stage readable.
- All animation effects and event listeners include cleanup on unmount.

The landing dependencies added for this system are `framer-motion`, `gsap`,
and `lenis`. A small History API router in `frontend/src/navigation.jsx` keeps
the four application routes lightweight. Recharts remains the chart library
for the authenticated dashboard.

## Validation

```powershell
cd backend
.\venv\Scripts\Activate.ps1
pytest -q
python -m alembic current

cd ..\frontend
npm test
npm run lint
npm run build
```

With the backend running, verify:

- `http://127.0.0.1:8010/health`
- `http://127.0.0.1:8010/ready`
- `http://127.0.0.1:8010/docs`

## Backend architecture

The compatibility entry point remains `backend/main.py`, so existing launch
commands keep working. Application code is organized under `backend/app/`:

```text
app/
  main.py            app creation, middleware, health, readiness
  config.py          validated environment settings
  database.py        engine and session factory
  dependencies.py    database and current-user dependencies
  security.py        password, JWT, and device-key primitives
  exceptions.py      normalized API errors
  models/            Users, devices, readings, alerts, firmware releases/updates
  schemas/           auth, device, and reading contracts
  routers/           HTTP endpoints
  services/          transactions and business rules
  utils/             UTC and validation helpers
```

`User.devices` and `Device.readings` are bidirectional relationships. Both
foreign keys use deliberate delete cascades. Passwords use bcrypt. Device keys
contain high-entropy random data, but PostgreSQL stores only their SHA-256
digest and a non-secret short prefix.

## Environment configuration

Copy `backend/.env.example` to `backend/.env`. Required values are
`DATABASE_URL` and `JWT_SECRET_KEY`. Other settings control JWT lifetime,
CORS origins, environment, log level, and the online threshold. Production
startup rejects a short JWT secret or missing explicit CORS origins.

## Migrations

Fresh empty database:

```powershell
cd backend
python -m alembic upgrade head
```

This repository originally created its development tables without Alembic. For
an existing pre-Alembic database only, preserve the data with this one-time
baseline:

```powershell
# Apply the idempotent compatibility SQL with your PostgreSQL client.
psql "<database-url>" -f migration.sql
python -m alembic stamp 0002_phase2_device_fields
python -m alembic upgrade head
```

Use `python -m alembic current` to inspect the current revision. Never stamp an
empty database; run `upgrade head` instead. The normalization migration can
automatically backfill legacy unowned readings only when one existing device is
unambiguous. Otherwise set `LEGACY_READING_DEVICE_ID` to the intended existing
device ID and rerun the upgrade.

## Reading APIs

- `GET /devices/{id}/readings` supports `limit` (default 100, maximum 500),
  `offset`, `from`, `to`, and `order=asc|desc`.
- `GET /devices/{id}/readings/latest` returns one reading or `null`.
- `GET /devices/{id}/readings/summary` uses SQL aggregation for latest,
  averages, minimums, maximums, and count.
- The existing `/history` and `/stats` routes remain compatible with the
  dashboard.
- `POST /devices/{id}/ws-ticket` issues a short-lived ticket after normal JWT
  authentication and ownership checks.
- `WS /ws/devices/{id}` streams committed readings only to authorized
  subscribers for that device.
- `POST /api/device/telemetry/batch` ingests up to 25 device-authenticated,
  idempotent buffered readings and reports each result independently.

`from` and `to` accept ISO-8601 timestamps. Every route verifies ownership
before querying and no history route returns an unlimited result set.

## Real-time transport

The browser never places its long-lived access token, device API key, or
short-lived ticket in the WebSocket URL. It first requests a 30-second,
device-scoped ticket over the authenticated HTTP API, then sends that ticket in
the WebSocket subprotocol handshake. Reconnects use
exponential backoff with jitter, from roughly one second up to 30 seconds.
While live, the dashboard performs a 90-second reconciliation poll; while
disconnected, it polls every 7.5 seconds. Reading IDs prevent duplicates across
both paths.

The Phase 4 connection manager is process-local. Run one backend worker for live
broadcasting; a future multi-instance deployment will need shared pub/sub.

## Alerts and firmware updates

The authenticated dashboard includes a live alert bell/panel, unread state,
active/resolved filters, acknowledgement, per-device thresholds, duration,
cooldown, hysteresis, and explicit opt-in browser notifications. Browser
notifications work while the page is open; no service-worker background push
is claimed.

Device cards show the installed/current release, release notes, availability,
update confirmation, state/progress, failures, and the last attempt. Firmware
files are registered only by the trusted local CLI. Owners approve an update;
the device then downloads only its approved release using device-key
authentication and reports validated state transitions.

Operational details, default alert rules, release commands, recovery, and
security limitations are in
[`backend/OPERATIONS.md`](backend/OPERATIONS.md).

## Error responses

API failures use one shape:

```json
{
  "error": {
    "code": "DEVICE_NOT_FOUND",
    "message": "The requested device could not be found.",
    "details": null
  }
}
```

Validation errors keep safe field locations and messages without echoing
passwords, tokens, or device keys. `/health` checks the application process;
`/ready` additionally checks database connectivity.

## ESP32

Create a device using authenticated `POST /devices`. Copy the returned
`api_key` immediately; only its SHA-256 hash is stored. Set the firmware URL to
`http://<computer-lan-ip>:8010/api/device/readings`, add the key as
`X-Device-API-Key`, and never
commit Wi-Fi credentials or the device key.

Human routes use `Authorization: Bearer <JWT>`. ESP32 ingestion uses only
`X-Device-API-Key`; it does not use a human JWT. The legacy `/ingest` route and
`X-Device-Key` header remain available for already-flashed devices.

The ESP32 now runs sensor collection, Wi-Fi maintenance, persistent telemetry,
secure OTA, OLED rendering, buttons, and heartbeat tracking as independent
FreeRTOS tasks. Its
monochrome SSD1306 UI includes Boot, Home, Environment, Score, Device, Alerts,
Setup, and Quick Actions screens. See [`esp32/README.md`](esp32/README.md) for
the queue format and loss policy, retry/idempotency behavior, OTA partition and
recovery design, screen mockups, configuration, build command, and physical
verification checklist.
