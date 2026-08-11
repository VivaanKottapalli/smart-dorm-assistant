# Firmware helper tests

The small C++ programs exercise platform-independent queue, provisioning, and
OTA policies:

- retry classification and exponential backoff
- queue capacity and monotonic ordering
- CRC sealing, fixed-record serialization, corruption, truncation, and format
  version rejection
- OTA checksum comparison, semantic-version ordering, and image size limits
- SSID/password/device-key validation, one-time setup-code validation,
  provisioning/telemetry URL normalization, API-origin extraction, and key
  redaction

They intentionally avoid Arduino, LittleFS, and hardware globals, so a native
C++17 compiler can build them:

```powershell
g++ -std=c++17 -I.. telemetry_policy_test.cpp ..\TelemetryPolicy.cpp -o telemetry_policy_test
.\telemetry_policy_test

g++ -std=c++17 -I.. ota_policy_test.cpp ..\OtaPolicy.cpp -o ota_policy_test
.\ota_policy_test

g++ -std=c++17 -I.. provisioning_policy_test.cpp ..\ProvisioningPolicy.cpp -o provisioning_policy_test
.\provisioning_policy_test
```

CI builds these with strict warnings and also compiles the complete sketch
against pinned ESP32 core and library versions. Power-loss, filesystem-rename
semantics, captive-portal behavior, real OTA boot selection, and rollback still
require the physical checklist in `../README.md`.
