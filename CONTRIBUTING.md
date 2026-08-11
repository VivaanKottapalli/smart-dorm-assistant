# Contributing

## Setup

Use Python 3.11+ and Node 22. From a clean checkout:

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
Copy-Item .env.example .env
python -m alembic upgrade head

cd ..\frontend
npm ci
Copy-Item .env.example .env
```

Keep secrets in ignored `.env` and `esp32/secrets.h` files.

## Before a pull request

```powershell
cd backend
.\venv\Scripts\python.exe -m ruff check app tests
.\venv\Scripts\python.exe -m compileall -q app
.\venv\Scripts\python.exe -m pip_audit -r requirements.txt
.\venv\Scripts\python.exe -m pytest -q
.\venv\Scripts\python.exe -m alembic check

cd ..\frontend
npm run lint
npm test
npm run build
```

Run the native firmware policy tests described in
`esp32/tests/README.md`. A full Arduino build and physical checks are required
for firmware changes that touch hardware, networking, storage, or OTA.

## Change guidelines

- Preserve public endpoint and flashed-device compatibility unless a migration
  plan is included.
- Put transaction rules in services and HTTP concerns in routers.
- Add Alembic revisions for every persistent schema change.
- Add tests for ownership, failure paths, and idempotency—not implementation
  trivia.
- Respect `prefers-reduced-motion`, keyboard focus, and responsive layouts.
- Do not commit generated builds, firmware binaries, databases, credentials,
  or copied API keys.

Keep pull requests focused and explain any physical verification that remains.
