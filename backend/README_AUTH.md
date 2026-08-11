# Authentication setup

1. Copy `.env.example` to `.env` and set your real PostgreSQL URL and JWT secret.
2. For a new database, run `python -m alembic upgrade head`. For a pre-Alembic
   database, follow the baseline instructions in the root README.
3. Install packages: `pip install -r requirements.txt`
4. Start: `uvicorn main:app --reload --host 0.0.0.0 --port 8010`

## Flow
- `POST /auth/register` or `POST /auth/login` returns a bearer token.
- Send `Authorization: Bearer <token>` to dashboard endpoints and device-management endpoints.
- `POST /devices/onboarding` creates a device and expiring one-time setup
  session without returning a permanent device key to the browser.
- The ESP32 exchanges that code at `POST /device-provisioning/exchange`,
  receives the permanent key once with `Cache-Control: no-store`, and persists
  it in NVS. Status and first-reading completion reuse the device WebSocket.
- `POST /devices` remains a deprecated raw-key compatibility route for older
  provisioning clients.
- `GET /api/device/config` remains available for existing provisioned devices
  to authenticate a candidate legacy key.
- ESP32 sends readings to `POST /api/device/readings` with
  `X-Device-API-Key: <device key>`.
- Reading endpoints return only owned or explicitly shared devices. Viewer,
  manager, and owner capabilities are enforced by backend services.
- `POST /devices/{id}/ws-ticket` returns a short-lived, device-scoped ticket
  for `WS /ws/devices/{id}`. The browser obtains it with the normal bearer
token; the ticket travels in the WebSocket subprotocol handshake, and
long-lived user tokens and device keys are never WebSocket credentials.

New access tokens bind issuer, audience, token use, issued/not-before time,
expiry, and a unique token ID. Pre-v1 bearer tokens without those new claims
remain accepted only for their original short lifetime. Login and registration
are protected by bounded process-local source/identity throttles; deploy an
edge limiter for internet exposure. See `../SECURITY.md` for the non-breaking
future secure-cookie/CSRF migration plan.

## Real-time delivery

Readings broadcast only after the database transaction commits. The server
sends `sensor_reading`, `device_status`, `connection_status`, and `heartbeat`
messages. Clients reply to heartbeats with a small `pong` message. The
connection manager is intentionally in-memory for Phase 4, so live broadcasts
support one backend process; HTTP polling remains the recovery and
reconciliation path.

## Device ingestion example
```python
headers = {"X-Device-API-Key": "YOUR_DEVICE_API_KEY"}
requests.post("http://localhost:8010/api/device/readings", json=payload, headers=headers)
```
