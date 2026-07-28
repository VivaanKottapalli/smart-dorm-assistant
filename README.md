# Smart Dorm Assistant

React/Vite dashboard, FastAPI API, PostgreSQL storage, and ESP32 sensor ingestion.

## Local setup (PowerShell)

Start PostgreSQL (example with Docker):

```powershell
docker run --name smart-dorm-postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=smart_dorm -p 5432:5432 -d postgres:16
```

Backend:

```powershell
cd backend
Copy-Item .env.example .env
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
psql "$env:DATABASE_URL" -f migration.sql
uvicorn main:app --reload --host 0.0.0.0 --port 8010
```

If `DATABASE_URL` is only stored in `backend/.env`, pass its value directly to
`psql` or run the SQL in your PostgreSQL client. New databases are also created
from the SQLAlchemy metadata at startup; existing databases must apply
`backend/migration.sql`.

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

cd ..\frontend
npm run lint
npm run build
```

With the backend running, verify:

- `http://127.0.0.1:8010/health`
- `http://127.0.0.1:8010/docs`

## ESP32

Create a device using authenticated `POST /devices`. Copy the returned
`api_key` immediately; only its SHA-256 hash is stored. Set the firmware URL to
`http://<computer-lan-ip>:8010/api/device/readings`, add the key as
`X-Device-API-Key`, and never
commit Wi-Fi credentials or the device key.

Human routes use `Authorization: Bearer <JWT>`. ESP32 ingestion uses only
`X-Device-API-Key`; it does not use a human JWT. The legacy `/ingest` route and
`X-Device-Key` header remain available for already-flashed devices.
