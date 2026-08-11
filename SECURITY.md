# Security policy

## Reporting a vulnerability

Do not publish credentials, device keys, exploit details, or user data in a
public issue. Use the repository host's private security-advisory channel when
available, or contact the maintainer privately. Include the affected endpoint
or component, impact, reproduction steps, and a safe proof of concept.

## Supported version

Security fixes target the latest revision of the main branch. This is a
hardware-backed project rather than a versioned hosted service; older firmware
images should be upgraded after a fix is verified on the target board.

## Security model

- Human routes require a signed JWT and enforce ownership or an explicit
  viewer/manager membership on every device-scoped operation.
- Device routes require a high-entropy device key whose SHA-256 digest is
  stored in PostgreSQL.
- Normal onboarding returns the raw permanent key only to the physical ESP32's
  successful one-time exchange. It never appears in a frontend response, QR
  code, browser store, WebSocket event, or Web Serial message. The deprecated
  legacy creation/rotation routes still return a key once and use `no-store`.
- Setup codes use secure randomness, are stored as HMAC-SHA256 digests, expire
  after ten minutes, have a bounded attempt budget, are invalidated on
  regeneration/cancellation, and are consumed under a database row lock.
- A stable hardware identifier prevents accidental double binding but never
  authenticates a device by itself.
- Telemetry payloads are bounded and validated before persistence.
- OTA downloads are restricted to the approved device/release pair and checked
  for size and SHA-256.
- CORS is origin allowlisted; production refuses a missing explicit allowlist
  or short JWT secret.
- New access tokens carry issuer, audience, use, issued/not-before times, and a
  unique ID. Existing short-lived pre-v1 tokens remain accepted until expiry;
  WebSocket tickets require the complete scoped claim set and cannot be used as
  access tokens.
- Login and registration have bounded process-local sliding-window limits by
  source address and hashed normalized identity. Logs redact bearer tokens,
  WebSocket tickets, and device keys.
- API responses send restrictive framing, content-type, referrer, permissions,
  opener, resource, and content-security policies. HSTS is emitted for
  production HTTPS requests.

## Known deployment requirements

- Put internet-facing deployments behind TLS and a mature reverse-proxy rate
  limiter.
- The current browser JWT is stored in local storage, so preventing script
  injection and reviewing dependencies remain important.
- Migrating to `HttpOnly`, `Secure`, `SameSite` cookies is intentionally
  deferred because it changes the authentication contract. A compatible
  migration should add a short-lived access cookie plus rotating refresh
  cookie, a CSRF token/header on state-changing routes, server-side refresh
  revocation, and a transition window that continues accepting bearer tokens.
- WebSocket subscriptions and firmware polling limits are process-local; use
  one API worker.
- SHA-256 protects OTA integrity, but signed firmware images are not yet
  implemented.
- Browser notifications work only while the application is open; there is no
  background push service.
- Production provisioning requires HTTPS. Private-address HTTP exists only
  behind the explicit local-development flag.
