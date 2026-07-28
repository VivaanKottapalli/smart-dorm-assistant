# Firmware helper tests

The small C++ programs exercise platform-independent queue and OTA policies:

- retry classification and exponential backoff
- queue capacity and monotonic ordering
- CRC sealing, fixed-record serialization, corruption, truncation, and format
  version rejection
- OTA checksum comparison, semantic-version ordering, and image size limits

They intentionally avoid Arduino, LittleFS, and hardware globals, so a native
C++17 compiler can build them:

```powershell
g++ -std=c++17 -I.. telemetry_policy_test.cpp ..\TelemetryPolicy.cpp -o telemetry_policy_test
.\telemetry_policy_test

g++ -std=c++17 -I.. ota_policy_test.cpp ..\OtaPolicy.cpp -o ota_policy_test
.\ota_policy_test
```

The Arduino sketch build compiles the same production helpers. Power-loss,
filesystem-rename semantics, real OTA boot selection, and rollback still
require the physical checklist in `../README.md`.
