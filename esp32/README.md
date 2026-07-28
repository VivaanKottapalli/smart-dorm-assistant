# ESP32 firmware

The firmware uses the repository's existing hardware configuration:

- ESP32 Arduino core
- SSD1306 monochrome OLED, 128 x 64, I2C address `0x3C`
- I2C SDA GPIO 21 and SCL GPIO 22
- DHT11 on GPIO 4
- Adafruit GFX / SSD1306 and DHT libraries

`FirmwareConfig.h` is the single source of truth for pins, timing, units,
thresholds, task stacks, and firmware version. Credentials remain in the
ignored `secrets.h`; copy `secrets.example.h` when setting up a new checkout.

## Task and state architecture

| Task | Responsibility | Shared-state fields written |
| --- | --- | --- |
| `sensorTask` | Validate and smooth DHT readings, calculate score and sensor alerts | readings, validity, score, limiting factor, sensor alert bits |
| `networkTask` | Maintain Wi-Fi with exponential reconnect backoff | Wi-Fi state, RSSI, IP, reconnect count, offline alert |
| `telemetryTask` | Upload a copied snapshot to the existing ingestion endpoint | HTTP status, last successful upload, failure count |
| `displayTask` | Copy state, consume button events, render buffered OLED pages | none |
| `buttonTask` | Debounce configured buttons and publish short/long holds | button event queue only |
| `heartbeatTask` | Record uptime and free heap | uptime, free heap |

`DeviceStateStore` protects the shared `DeviceSnapshot` with a FreeRTOS mutex.
Every consumer copies the complete snapshot, releases the mutex, and then does
slow work. Network calls and OLED drawing therefore never occur while the state
mutex is held.

OLED drawing uses the SSD1306 RAM framebuffer. One `display.display()` call
flushes each finished frame, avoiding clear/write flicker. An independent I2C
mutex guards the hardware transfer so future I2C sensors can share the bus
safely. Rendering uses fixed-size character buffers and `snprintf`; it does not
construct heap-heavy `String` objects.

## Screens

Normal auto-rotation is: Home, Environment, Score, Device, and Alerts (when an
alert exists). Boot, setup instructions, action menu, and temporary critical
alert interruptions lock rotation.

### Boot

```text
+--------------------+
|   +--------------+ |
|   | SMART        | |
|   |     DORM     | |
|   +--------------+ |
|v2.0.0   ... [=== ] |
+--------------------+
```

Shows the product mark, firmware version, loading dots, and a nonblocking
progress animation before entering Home.

### Home

```text
|HOME              ||||
|----------------------|
| 72.4          F  46% |
|                      |
|----------------------|
|SCORE  91  Excellent !|
```

Temperature is the visual focal point. Humidity, environment score, connectivity,
and the restrained alert symbol remain secondary.

### Environment

```text
|ENVIRONMENT       ||||
|----------+-----------|
|TEMP      |HUM        |
|72.4F     |46%        |
|----------+-----------|
|LIGHT     |NOISE      |
|--lx      |--dB       |
```

Unavailable light and noise readings intentionally show `--`; the current
repository defines no physical sensors or pins for those values.

### Score

```text
|ENV SCORE         ||||
|----------------------|
| 91     Excellent     |
|        [========== ] |
|LIMITING              |
|Humidity              |
```

The score is 0-100. Labels are Excellent (90+), Good (75+), Fair (55+), or
Poor. The largest calculated penalty is shown as the limiting factor.

### Device

Shows Wi-Fi state, readable signal bars, IP address, human-readable uptime,
last successful upload age, and firmware version. Long values are safely
truncated.

### Alerts

Shows high temperature, high humidity, excessive noise, low light, device
offline, and repeated upload failures. When empty it says `No active alerts`.
A newly active alert can interrupt normal rotation for six seconds, then the UI
returns to the prior page. The leading warning marker blinks at a restrained
750 ms cadence; the entire screen never rapidly flashes.

### Setup

The renderer supports these provisioning states:

- `UNCONFIGURED`: Starting setup
- `SETUP_AP_ACTIVE`: AP name and `192.168.4.1`
- `CONNECTING_WIFI`: Connecting to Wi-Fi
- `VERIFYING_SERVER`: Verifying device
- `CONFIGURED`: Setup complete
- `CONNECTION_ERROR`: Recoverable setup failure

The prior provisioning implementation described in the task prompt is not
present in this checkout. The screen/state contract is ready for it, but this
change does not claim to provide a captive portal or NVS credential storage.

## Navigation

No physical button pin was defined in the existing firmware, so all button pins
default to `-1` (disabled). Do not guess a pin on assembled hardware.

Configure buttons in `FirmwareConfig.h`:

- One button: set `ACTION_BUTTON_PIN`.
  - Short press: next page.
  - Long press (1.2 s): open the Quick Actions menu.
  - In the menu, short press changes selection and long press selects.
  - Deliberate 9 s hold publishes the factory-reset event for a provisioning
    service to handle.
- Multiple buttons: set `NEXT_BUTTON_PIN`, `PREVIOUS_BUTTON_PIN`, and
  `ACTION_BUTTON_PIN` as available.

Manual navigation pauses rotation for 20 seconds. After 45 seconds without user
interaction, the display returns Home. Without buttons, auto-rotation makes all
normal pages visible.

## Units, intervals, and thresholds

Edit `FirmwareConfig.h`:

- `USE_FAHRENHEIT`: `true` for Fahrenheit, `false` for Celsius.
- `SENSOR_INTERVAL_MS`: DHT collection interval.
- `UPLOAD_INTERVAL_MS`: telemetry interval.
- `OLED_REFRESH_INTERVAL_MS`: display task cadence.
- `AUTO_ROTATE_INTERVAL_MS`: time on each automatic page.
- `MANUAL_ROTATION_PAUSE_MS`: pause after a button press.
- `RETURN_HOME_IDLE_MS`: idle time before returning Home.
- Alert constants control temperature, humidity, light, and noise thresholds.

## Build

The repository keeps its historical `SmartDormESP32.ino` filename inside the
`esp32` directory. Arduino CLI requires the sketch folder and primary `.ino`
name to match, so either open the file in Arduino IDE or build a temporary
folder named `SmartDormESP32`.

Use the board profile matching the physical ESP32. The local verification used
the generic installed profile:

```powershell
arduino-cli compile --fqbn esp32:esp32:esp32 --libraries "$HOME\Documents\Arduino\libraries" SmartDormESP32
```

## Physical verification checklist

- Confirm the exact ESP32 board/FQBN and partition scheme.
- Confirm SSD1306 address `0x3C`, 128 x 64 geometry, SDA 21, and SCL 22.
- Confirm DHT11 data on GPIO 4 and validate displayed temperature units.
- Wire/configure buttons, then test debounce, short press, long press, and the
  9-second reset event.
- Exercise each provisioning state once the missing provisioning service is
  restored or implemented.
- Confirm display responsiveness during Wi-Fi loss and recovery.
- Confirm alert interruption returns to the previous screen after six seconds.
- Confirm no other I2C device accesses `Wire` without taking `i2cMutex`.
- Watch serial stack high-water marks under normal operation and reduce or
  increase task allocations only from measured hardware data.
