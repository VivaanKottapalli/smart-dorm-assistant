# ESP32 firmware

The firmware uses the repository's existing hardware configuration:

- ESP32 Arduino core
- SSD1306 monochrome OLED, 128 x 64, I2C address `0x3C`
- I2C SDA GPIO 21 and SCL GPIO 22
- DHT11 on GPIO 4
- Adafruit GFX / SSD1306 and DHT libraries

`FirmwareConfig.h` is the single source of truth for pins, timing, units,
thresholds, task stacks, firmware version, and transport trust. Runtime
credentials are provisioned through the setup portal and stored in NVS.
The ignored `secrets.h` remains a backwards-compatible first-boot migration
source; copy `secrets.example.h` for a clean portal-first build.

## Task and state architecture

| Task | Responsibility | Shared-state fields written |
| --- | --- | --- |
| `sensorTask` | Validate and smooth DHT readings, calculate score and sensor alerts | readings, validity, score, limiting factor, sensor alert bits |
| `provisioningTask` | Own setup AP/portal, verified credential activation, and Wi-Fi reconnects | setup state, Wi-Fi state, RSSI, IP, reconnect count, offline alert |
| `telemetryTask` | Persist and upload readings oldest-first with bounded retry | HTTP status, queue health, last successful upload, failure count |
| `otaTask` | Poll approved releases, verify, install, and report OTA state | OTA state/progress and the highest-priority backend alert |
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
|v2.1.0   ... [=== ] |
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

Shows the highest-priority backend alert first, followed by local high
temperature, high humidity, excessive noise, low light, device offline, and
repeated upload failures. When empty it says `No active alerts`. A newly active
alert can interrupt normal rotation for six seconds, then the UI returns to the
prior page. Alert text is steady rather than flashing. Leaving this screen only
dismisses the local view; it does not acknowledge the backend alert.

### Setup

The provisioning state machine and renderer use these states:

- `UNCONFIGURED`: Starting setup
- `SETUP_AP_ACTIVE`: AP name and `192.168.4.1`
- `CONNECTING_WIFI`: Connecting to Wi-Fi
- `VERIFYING_SERVER`: Verifying device
- `CONFIGURED`: Setup complete
- `CONNECTION_ERROR`: Recoverable setup failure

On an unconfigured device, firmware starts a WPA2 setup AP named
`SmartDorm-<chip suffix>`. A random per-boot AP password appears on the OLED.
Connect to that AP and open `http://192.168.4.1`; wildcard DNS also redirects
ordinary captive-portal probes to the local form. First create the monitor with
**Add Monitor** in the dashboard. The form can scan visible networks or accept
a hidden SSID and asks only for:

- the dorm Wi-Fi SSID;
- its password; and
- the temporary dashboard setup code.

The API origin is deployment configuration compiled into the image, not a
per-user field. Plain HTTP is accepted only for localhost and RFC1918
addresses when `ALLOW_INSECURE_LOCAL_API` is enabled. Production requires
HTTPS plus `SERVER_ROOT_CA_PEM`; certificate validation is never silently
disabled.

Submitted Wi-Fi and temporary setup values remain in RAM while the ESP32
connects. The ESP32 exchanges the one-use code directly with FastAPI, receives
the permanent device key exactly once, and promotes it to the active NVS slot.
The browser, captive portal status API, QR code, and Web Serial channel never
receive that permanent key. The versioned record includes its size, revision,
device identity, and CRC32. Active/pending slots recover safely if power fails
during promotion. Passwords, setup codes, and raw device keys are omitted or
redacted from logs.

During setup the access point remains available long enough for the captive
page to poll safe `connecting`, `verifying`, and `configured` states. The
dashboard independently follows owner-authorized WebSocket events and a
three-second HTTP polling fallback. The AP stops after authenticated
configuration is safely stored.

Wi-Fi reconnects use exponential backoff with jitter. After three consecutive
connection failures the setup portal becomes available without deleting the
last verified configuration. The portal times out after ten minutes and
returns to that stored configuration. Activating a different verified device
identity resets the local telemetry queue so readings cannot cross device or
account boundaries.

## Navigation

No physical button pin was defined in the existing firmware, so all button pins
default to `-1` (disabled). Do not guess a pin on assembled hardware.

Configure buttons in `FirmwareConfig.h`:

- One button: set `ACTION_BUTTON_PIN`.
  - Short press: next page.
  - Long press (1.2 s): open the Quick Actions menu.
  - In the menu, short press changes selection and long press selects.
  - The Reconfigure action opens the setup AP without erasing the verified
    fallback configuration.
  - A deliberate 9 s hold erases provisioned credentials and restarts setup.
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

## Persistent telemetry queue

Each reading has a device-generated event ID
(`<persistent-device-instance>-<sequence>`),
a monotonic 64-bit sequence, four sensor values, schema version, retry count,
device uptime, and an optional trusted UTC capture time. NTP synchronization
starts after Wi-Fi connects but never blocks startup indefinitely. A wall-clock
timestamp is marked trusted only after the clock reaches a plausible 2020+
epoch. Uptime and sequence preserve capture order when UTC is unavailable.
The backend rejects implausibly future trusted timestamps.

LittleFS stores fixed-size binary records protected by a format version and
CRC32. Startup scans the file, ignores corrupted or truncated records, and
restores the valid queue after power loss. Compaction writes a temporary file,
validates it, and retains a backup before replacement. Sequence numbers are
reserved ahead in NVS blocks so a reset cannot reuse an already-issued
idempotency key.

Capacity is 256 records. When full, firmware first attempts safe compaction,
then drops exactly the oldest record, increments the durable dropped-reading
counter, and appends the new reading. This favors recent room state while making
loss visible on the OLED and in device health fields.

Uploads use the existing individual-reading endpoint. Paced individual writes
fit the current constrained device architecture; the secure batch endpoint
remains available to future firmware. A live reading uploads immediately only
when the queue is empty. Otherwise it is persisted and the queue drains
oldest-first, at most four records per cycle. Retryable transport errors,
timeouts, 408, 425, 429, and 5xx responses use exponential backoff with jitter.
Permanent validation failures are discarded with the dropped counter updated.
An HTTP `401` means the stored device identity has been revoked (for example,
the owner deleted the device or rotated its API key). The firmware clears that
identity and its old telemetry queue, starts the setup access point, and keeps
the OLED on the setup screen. An HTTP `403` disabled-device response remains a
non-destructive five-minute authentication pause, so re-enabling the device
restores service without reprovisioning or aggressive retries.
Unassigned monitors do not buffer readings; offline buffering begins only after
a verified device identity exists, preventing pre-ownership data from crossing
into the next account that provisions the hardware.

The Device OLED page exposes queue depth, oldest known buffered age, durable
dropped count, last successful upload age, and current retry state.

## Secure OTA updates

`FirmwareConfig.h` is the single firmware-version source. The device polls only
the authenticated pending-update endpoint. It never accepts an arbitrary
download URL from a user. Before writing, it checks hardware compatibility,
semantic version ordering, declared file size, free OTA slot space, Wi-Fi RSSI,
free heap, and an empty telemetry queue.

The download streams in bounded chunks directly to the inactive OTA partition
while computing SHA-256. A mismatch, truncated response, network interruption,
or write error aborts before the candidate is finalized. Durable NVS state
allows failure/reboot/success reporting after reconnect. On builds where the
ESP32 Arduino core enables bootloader rollback, the new image is marked valid
after a healthy boot; otherwise serial reflashing remains the recovery path.

Production firmware must use HTTPS and configure `SERVER_ROOT_CA_PEM`.
`ALLOW_INSECURE_LOCAL_API` exists only for development and permits plain HTTP
solely to localhost/RFC1918 addresses. It must be disabled for deployment.
SHA-256 detects corruption and binds the file to the trusted backend metadata;
signed-image verification remains a recommended future hardening step.

The device accepts only valid semantic versions, refuses downgrades and
same-version installs, honors a release's minimum-current-version constraint,
and rejects malformed checksums. Backend progress updates are monotonic.
Failures during verification or installation abort the candidate and preserve
the running partition. The code isolates manifest verification so a future
signature check can be added without changing the OTA state machine; this
release does not claim signed images.

The custom 4 MB partition table provides two `0x1D0000` (1,900,544-byte) app
slots, a 256 KiB LittleFS partition, NVS, OTA metadata, and a crash-dump
partition. Firmware release registration rejects images larger than 1,900,000
bytes, leaving a small safety margin below the physical slot.

## Build

The repository keeps its historical `SmartDormESP32.ino` filename inside the
`esp32` directory. Arduino CLI requires the sketch folder and primary `.ino`
name to match, so either open the file in Arduino IDE or build a temporary
folder named `SmartDormESP32`.

Use the board profile matching the physical ESP32. The local verification used
the generic installed profile:

```powershell
arduino-cli compile `
  --fqbn "esp32:esp32:esp32:PartitionScheme=custom" `
  --libraries "$env:USERPROFILE\Documents\Arduino\libraries" `
  SmartDormESP32
```

After building, also verify that `SmartDormESP32.ino.bin` is smaller than
1,900,544 bytes. The Arduino CLI may display the full flash size as its maximum
for a custom table; the CSV slot size is the authoritative OTA limit.

## Physical verification checklist

- Confirm the exact ESP32 board/FQBN and partition scheme.
- Confirm SSD1306 address `0x3C`, 128 x 64 geometry, SDA 21, and SCL 22.
- Confirm DHT11 data on GPIO 4 and validate displayed temperature units.
- Wire/configure buttons, then test debounce, short press, long press, and the
  9-second credential reset.
- Complete portal-first provisioning on a phone and laptop, including captive
  portal redirect, network scan, hidden SSID, invalid input, wrong Wi-Fi
  password, expired/regenerated/cancelled setup code, successful exchange,
  first reading, cancel, and portal timeout.
- Complete Web Serial provisioning in Chrome and Edge, including permission
  denial, wrong port, malformed message, disconnect/reconnect, and success.
- Cut power during NVS configuration promotion and confirm the last active or
  pending verified slot recovers without exposing credentials.
- Provision a different device identity and confirm buffered readings from the
  prior device are cleared rather than uploaded under the new owner.
- Confirm display responsiveness during Wi-Fi loss and recovery.
- Disconnect Wi-Fi for multiple reading intervals, reboot while offline, then
  reconnect and verify oldest-first upload with no duplicate database rows.
- Fill a test queue to capacity and verify only the oldest reading is dropped
  and the dropped counter survives reboot.
- Corrupt and truncate copied queue fixtures and verify valid records recover.
- Reject the device key and verify draining pauses rather than retrying rapidly.
- Confirm alert interruption returns to the previous screen after six seconds.
- Confirm the highest-priority active backend alert appears steadily on OLED
  and leaving Alerts does not acknowledge it.
- Install a valid approved OTA build over stable Wi-Fi and confirm
  `AVAILABLE -> DOWNLOADING -> VERIFYING -> INSTALLING -> REBOOTING -> SUCCESS`.
- Interrupt OTA Wi-Fi, serve a checksum-mismatched image, and attempt an
  incompatible build; confirm the running image remains bootable.
- Exercise boot rollback on the exact production board/core configuration and
  retain a tested serial-recovery procedure.
- Confirm no other I2C device accesses `Wire` without taking `i2cMutex`.
- Watch serial stack high-water marks under normal operation and reduce or
  increase task allocations only from measured hardware data.
