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

## Example ESP32/fake sensor header
```python
headers = {"X-Device-API-Key": "YOUR_DEVICE_API_KEY"}
requests.post("http://localhost:8010/api/device/readings", json=payload, headers=headers)
```
