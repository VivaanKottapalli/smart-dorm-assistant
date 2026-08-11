# Changelog

All notable changes to this project are documented here.

## 1.0.0-rc.1 - 2026-08-11

### Added

- Authenticated device onboarding with one-time API keys
- Device-scoped idempotent telemetry, durable ESP32 buffering, and live
  WebSocket updates
- Configurable alert lifecycle and in-app/browser-open notifications
- Owner-approved OTA release management and device-side verification
- Real ESP32 setup AP, captive portal, Wi-Fi scan/hidden-network support, and
  versioned two-slot NVS credential storage
- Docker Compose deployment, health/readiness checks, contributor guides, and
  complete backend/frontend/firmware CI
- Recruiter-focused project documentation, an architecture walkthrough, and an
  engineering case study covering the major product and reliability decisions

### Hardened

- Context-bound JWTs, scoped WebSocket tickets, authentication throttling,
  request bounds, CORS, security headers, and credential redaction
- HTTPS/private-development HTTP transport policy shared by provisioning,
  telemetry, and OTA
- Semantic-version, compatibility, checksum, downgrade, progress, and OTA
  recovery rules
- LittleFS queue locking, bounded storage, three-file recovery, corruption
  salvage, and device-identity isolation
- Database query loading and frontend reconnect/render behavior
- Device revocation recovery: deleted or rejected monitors erase stale runtime
  credentials and return to the guided setup screen

### Compatibility

- Existing bearer-token clients, legacy device ingestion aliases, `X-Device-Key`
  header, backend entry point, and compiled `secrets.h` firmware configuration
  remain supported.
- No public endpoint was removed and no migration is destructive.
