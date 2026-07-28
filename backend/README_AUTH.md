# Authentication setup

1. Copy `.env.example` to `.env` and set your real PostgreSQL URL and JWT secret.
2. For a new database, run `python -m alembic upgrade head`. For a pre-Alembic
   database, follow the baseline instructions in the root README.
3. Install packages: `pip install -r requirements.txt`
4. Start: `uvicorn main:app --reload --host 0.0.0.0 --port 8010`

## Flow
- `POST /auth/register` or `POST /auth/login` returns a bearer token.
- Send `Authorization: Bearer <token>` to dashboard endpoints and device-management endpoints.
- `POST /devices` creates a device and returns its API key once. Save it on the ESP32.
- ESP32 sends readings to `POST /api/device/readings` with
  `X-Device-API-Key: <device key>`.
- Reading endpoints only return devices owned by the signed-in user.
- `POST /devices/{id}/ws-ticket` returns a short-lived, device-scoped ticket
  for `WS /ws/devices/{id}`. The browser obtains it with the normal bearer
  token; the ticket travels in the WebSocket subprotocol handshake, and
  long-lived user tokens and device keys are never WebSocket credentials.

## Real-time delivery

Readings broadcast only after the database transaction commits. The server
sends `sensor_reading`, `device_status`, `connection_status`, and `heartbeat`
messages. Clients reply to heartbeats with a small `pong` message. The
connection manager is intentionally in-memory for Phase 4, so live broadcasts
support one backend process; HTTP polling remains the recovery and
reconciliation path.

## Example ESP32/fake sensor header
```python
headers = {"X-Device-API-Key": "YOUR_DEVICE_API_KEY"}
requests.post("http://localhost:8010/api/device/readings", json=payload, headers=headers)
```
