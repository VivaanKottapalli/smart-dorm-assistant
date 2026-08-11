# API guide

Interactive OpenAPI documentation is available at `/docs` while the backend is
running. This document describes the authentication and compatibility rules
that are easiest to miss.

## Authentication

| Caller | Header | Purpose |
| --- | --- | --- |
| React/user | `Authorization: Bearer <JWT>` | Account and ownership routes |
| ESP32/device | `X-Device-API-Key: sda_...` | Telemetry, device alerts, OTA |

The legacy `X-Device-Key` header and ingestion aliases remain for previously
flashed devices. New firmware should use `X-Device-API-Key` and
`POST /api/device/readings`.

## Primary endpoints

| Method | Path | Result |
| --- | --- | --- |
| `POST` | `/auth/register` | Creates an account and returns a JWT |
| `POST` | `/auth/login` | Returns a JWT |
| `GET` | `/auth/me` | Returns the current account |
| `GET` / `POST` | `/devices` | Lists or creates owned devices |
| `POST` | `/devices/onboarding` | Creates a device plus temporary setup session; never returns a permanent key |
| `GET` / `POST` | `/devices/{id}/onboarding/*` | Restores, tests, regenerates, restarts, or cancels setup |
| `POST` | `/devices/{id}/onboarding/rotate-credential` | Starts secure physical reprovisioning; the old key remains valid until exchange |
| `POST` | `/device-provisioning/exchange` | One-use ESP32 credential exchange |
| `POST` | `/device-provisioning/progress` | Validated safe firmware setup progress |
| `GET` / `PATCH` / `DELETE` | `/devices/{id}` | Reads or manages one owned device |
| `POST` | `/devices/{id}/rotate-key` | Deprecated compatibility route; returns a new raw key once |
| `GET` | `/api/device/config` | Verifies a device key during provisioning |
| `POST` | `/api/device/readings` | Idempotent device telemetry ingestion |
| `POST` | `/api/device/telemetry/batch` | Up to 25 independently validated events |
| `GET` | `/devices/{id}/readings` | Paginated account-scoped history |
| `GET` | `/devices/{id}/readings/summary` | SQL-aggregated metrics |
| `POST` | `/devices/{id}/ws-ticket` | Short-lived WebSocket ticket |
| `WS` | `/ws/devices/{id}` | Device-scoped live updates |
| `GET` | `/alerts` | Account-scoped alerts |
| `GET` / `PUT` | `/devices/{id}/alert-preferences` | Alert rule configuration |
| `GET` / `POST` | `/api/devices/{id}/firmware-*` | Owner OTA controls |
| `GET` / `POST` | `/api/device/firmware/*` | Device OTA polling/reporting |
| `GET` / `POST` | `/devices/{id}/sharing` / `/devices/{id}/invitations` | Owner sharing controls |
| `GET` / `POST` | `/sharing/invitations` | Incoming and accepted invitations |

`POST /devices` is a deprecated compatibility endpoint and still returns a raw
key once for legacy clients. The product UI uses `/devices/onboarding`; its
responses, status responses, QR payloads, browser storage, and WebSocket events
never contain the permanent device credential. See
[Secure onboarding and sharing](ONBOARDING_AND_SHARING.md).

## Errors

All JSON API errors use:

```json
{
  "error": {
    "code": "DEVICE_NOT_FOUND",
    "message": "The requested device could not be found.",
    "details": null
  }
}
```

Validation details contain safe field locations and messages. Passwords,
tokens, device keys, firmware tickets, and request bodies are not logged.
Every HTTP response includes `X-Request-ID`; clients may supply one to
correlate a request with backend logs.

Authentication responses and one-time device-key responses use
`Cache-Control: no-store`. Login and registration have bounded, process-local
IP and normalized-identity sliding-window limits and return `Retry-After` with
HTTP 429. Production deployments still need an edge limiter for distributed
abuse protection. Requests with a declared body larger than the configured
limit receive HTTP 413 before application parsing.

## Pagination and time

`GET /devices/{id}/readings` accepts `limit`, `offset`, `from`, `to`, and
`order`. Limits are bounded server-side. Timestamps are ISO-8601 and should
include an offset. Trusted device capture times more than five minutes in the
future are rejected.
