# v1.0 release checklist

Use this checklist for the release candidate. Do not mark physical checks
complete from an emulator, native policy test, or successful firmware compile.

## Automated gates

- Backend Ruff, bytecode compilation, PostgreSQL tests, Alembic upgrade, and
  migration drift check
- Frontend unit tests, ESLint, production build, and production dependency
  audit
- Native telemetry, provisioning, and OTA policy tests
- Complete ESP32 Arduino compile with pinned core/libraries and OTA-slot size
  check
- Compose/YAML and nginx configuration validation
- Health, readiness, authentication, device ownership, telemetry, dashboard,
  and browser-console smoke checks

The GitHub Actions workflow enforces all platform-independent gates and performs
the real ESP32 compile on every pull request. A release operator must also run
Docker Engine validation and the physical matrix below.

## Physical release matrix

- Exact production board/FQBN, flash size, custom partition table, and serial
  recovery
- OLED, DHT11, I2C contention, configured buttons, and task stack high-water
  marks
- Captive portal behavior on phone/laptop, visible and hidden Wi-Fi, wrong
  credentials, reboot/power-loss recovery, reconfiguration, and factory reset
- Offline queue fill, reboot, corruption fixture, reconnect drain order,
  idempotency, authentication pause, and device-identity change
- Approved OTA success, interrupted download, checksum failure, incompatible
  hardware, downgrade refusal, insufficient resources, and boot rollback
- Sustained sensor/offline alert lifecycle and browser notification permission
  behavior with real reporting cadence

Detailed firmware cases are in `esp32/README.md`.

## Release procedure

1. Have the repository owner select and add the intended open-source license.
   No license is inferred or granted by this release checklist.
2. Start from a clean checkout and configure non-placeholder secrets.
3. Run every automated gate above against PostgreSQL.
4. Build and start the Compose stack with Docker Engine; verify all health
   checks and persistent volumes.
5. Complete the physical release matrix on the target hardware revision.
6. Register the exact tested firmware binary and record its SHA-256.
7. Tag `v1.0.0` only after the binary, migration head, and frontend build match
   the tested artifacts.

## Freeze boundary

After automated and physical gates pass, freeze application features. Continue
only security fixes, release blockers, documentation corrections, and changes
required by measured PCB/hardware behavior. Signed firmware and multi-instance
pub/sub are post-v1 architectural work, not hidden v1 claims.
