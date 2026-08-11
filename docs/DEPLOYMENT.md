# Deployment

## Native local deployment

The native PowerShell flow in the root README is the recommended development
setup because Arduino IDE and serial flashing run directly on Windows.
PostgreSQL must be migrated before starting FastAPI.

For a LAN-connected ESP32, bind FastAPI to `0.0.0.0`, allow TCP port 8010 in
the host firewall, and configure firmware with the computer's stable LAN
address. `127.0.0.1` is never the computer from the ESP32's point of view.

## Docker Compose

Copy the example and replace both secrets:

```powershell
Copy-Item .env.docker.example .env
docker compose up --build
```

Compose starts PostgreSQL, runs Alembic as a one-shot dependency, starts the
non-root FastAPI container, and serves the built SPA through nginx on
`http://localhost:8080`. The API is exposed on port 8010. Database and firmware
artifacts use named volumes.

`PUBLIC_API_URL` is compiled into the Vite bundle. Set it to an address the
user's browser can reach, not the Compose service name. Set
`FRONTEND_ORIGINS` to the exact public frontend origins.

Important environment values:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | SQLAlchemy PostgreSQL connection string (native deployment) |
| `POSTGRES_*` | Compose database/bootstrap credentials |
| `JWT_SECRET_KEY` | Independent random signing secret, 32+ characters |
| `JWT_ISSUER`, `JWT_AUDIENCE` | Access-token context binding |
| `FRONTEND_ORIGINS` | Comma-separated exact HTTP(S) browser origins |
| `PUBLIC_API_URL` | Browser-reachable API origin compiled into Vite |
| `AUTH_*` | Process-local login/register window and attempt limits |
| `MAX_REQUEST_BYTES` | Declared request-body ceiling |
| `FIRMWARE_STORAGE_DIR` | Durable registered-firmware directory |
| `PROVISIONING_BASE_URL` | Browser/ESP32-reachable HTTPS API origin |
| `PROVISIONING_CODE_MINUTES` | Temporary code lifetime (default 10) |
| `PROVISIONING_MAX_ATTEMPTS` | Per-session failed-exchange budget |
| `PROVISIONING_ALLOW_INSECURE_LOCAL` | Private-address HTTP exception; development only |
| `SHARING_INVITATION_DAYS` | Pending invitation lifetime |

Stop containers without deleting data:

```powershell
docker compose down
```

Deleting volumes is destructive and is intentionally not part of the normal
workflow.

## Production boundary

- Terminate TLS at a trusted reverse proxy and use HTTPS/WSS externally.
- Generate independent, random database and JWT secrets; do not reuse example
  values.
- Back up the PostgreSQL and firmware volumes.
- Run Alembic once before rolling out the API.
- Keep one FastAPI worker until shared WebSocket pub/sub is introduced.
- Restrict `/docs` at the reverse proxy if public API discovery is undesirable.
- Configure an external request limiter at the reverse proxy. The application
  validates credentials and bounds payloads, but does not pretend that a
  process-local login throttle is distributed abuse protection.
- Configure HTTPS and a trusted root CA for production OTA. Plain local HTTP is
  a development-only firmware option.
- Production startup also requires an HTTPS `PROVISIONING_BASE_URL` and rejects
  `PROVISIONING_ALLOW_INSECURE_LOCAL=true`.
- Keep `SERVER_ROOT_CA_PEM` synchronized with the API's issuing CA before
  flashing production firmware; do not disable certificate verification.
- The application limiter is defense in depth. Configure edge rate limiting
  and a request-body limit at the public reverse proxy.
- The included nginx service supplies SPA fallback, bounded request bodies,
  upstream timeouts, and browser security headers. Review its CSP whenever new
  third-party assets are introduced.

Docker validation commands:

```powershell
docker compose --env-file .env.docker.example config
docker compose --env-file .env.docker.example build
docker compose --env-file .env.docker.example up -d
docker compose ps
```

The full build/run commands require a working Docker Engine. YAML parsing and
the repository's native test/build gates do not substitute for a real
container build.

## Health checks

- `/health` proves the API process can respond.
- `/ready` additionally executes a database query.
- The frontend container exposes `/healthz`.

Never use `/health` alone to decide that migrations or PostgreSQL are ready.
