# Smart Dorm Assistant PCB Revision A — Hardware Specification

Status: **Design-input review — schematic and layout are intentionally blocked**

Target CAD format: **KiCad 9**

Product: **Smart Dorm Assistant environmental monitor**
Board marking: **Smart Dorm Assistant / Rev A**

This document is the required hardware specification and design gate for PCB
Revision A. It records facts found in the existing repository separately from
proposals and unresolved inputs. A proposal is not an approved net assignment or
part selection until its corresponding decision is closed in
[`OPEN_DECISIONS.md`](OPEN_DECISIONS.md).

## 1. Scope and design priorities

Revision A replaces the existing ESP32 breadboard/jumper-wire assembly with a
compact, low-volume-manufacturable PCB. It must preserve the current product
behavior: sensor acquisition, the SSD1306 OLED interface, captive-portal and Web
Serial provisioning, persistent telemetry buffering, and dual-image OTA.

Priority order:

1. Electrical and RF reliability
2. Firmware compatibility
3. Manufacturability and testability
4. Mechanical fit and sensor exposure
5. Expansion capability
6. Appearance

The black solder mask, white silkscreen, ENIG finish, rounded corners, and clean
branding are appearance requirements, not reasons to compromise antenna or
sensor performance.

## 2. Repository audit

### 2.1 Confirmed firmware interfaces

| Function | Repository source | Confirmed current value | Rev A implication |
|---|---|---:|---|
| Hardware target string | `esp32/FirmwareConfig.h` | `esp32-generic` | The firmware is not yet identified as an ESP32-S3 build. |
| OLED controller | `esp32/SmartDormESP32.ino` | SSD1306, 128 × 64 | Preserve an I2C SSD1306 interface. |
| OLED I2C address | `esp32/FirmwareConfig.h` | `0x3C` | Connector/module must support this address. |
| OLED reset | `esp32/FirmwareConfig.h` | Not connected (`-1`) | Do not allocate an OLED reset GPIO. |
| I2C SDA | `esp32/FirmwareConfig.h` | GPIO21 | Retain GPIO21 unless the S3 migration is explicitly allowed to change it. |
| I2C SCL | `esp32/FirmwareConfig.h` | GPIO22 | Retain GPIO22 unless the S3 migration is explicitly allowed to change it. |
| Temperature/humidity | `esp32/SmartDormESP32.ino` | DHT11 | DHT11 compatibility is required for a no-software-change board. |
| DHT data | `esp32/FirmwareConfig.h` | GPIO4 | Retain GPIO4 for the DHT11 data net. |
| Light sensor | `esp32/SmartDormESP32.ino` | No pin or device; value forced invalid | Exact part and interface are unresolved. |
| Noise sensor | `esp32/SmartDormESP32.ino` | No pin or device; value forced invalid | Exact part and interface are unresolved. |
| Action button | `esp32/FirmwareConfig.h` | Disabled (`-1`) | No existing firmware-compatible GPIO exists. |
| Next button | `esp32/FirmwareConfig.h` | Disabled (`-1`) | No existing firmware-compatible GPIO exists. |
| Previous button | `esp32/FirmwareConfig.h` | Disabled (`-1`) | No existing firmware-compatible GPIO exists. |
| Button electrical behavior | `esp32/ButtonInput.cpp` | Active-low, internal pull-up | Each UI button should short its GPIO to ground when pressed. |
| Serial interface | `esp32/SmartDormESP32.ino` | `Serial`, 115200 baud | The USB architecture must preserve this console/provisioning path. |
| Web Serial receive path | `esp32/ProvisioningManager.cpp` | Reads from `Serial` | A USB-UART bridge is the lowest-risk compatibility option. |
| Persistent queue | firmware README and source | LittleFS | Flash capacity and partitioning must preserve persistent storage. |
| OTA | `esp32/partitions.csv` | Two `0x1D0000` app slots | Minimum supported flash is 4 MB with the existing table. |
| OTA image limit | `esp32/FirmwareConfig.h` | 1,900,000 bytes | Any revised partition table must provide at least this per slot. |

### 2.2 Physical prototype observations

The development hardware shown during project testing exposes a CP2102 USB-to-
UART bridge as a Windows COM port. That establishes the behavior of the tested
prototype, but not the exact schematic or module variant. There is no existing
schematic, PCB, enclosure drawing, connector drawing, or sensor-module BOM in the
repository.

### 2.3 Toolchain audit

The workstation currently has KiCad CLI 10.0.5 installed. KiCad 9 is not present.
The final deliverable is required to be a KiCad 9 project, so project generation
and validation are blocked until KiCad 9 is installed or KiCad 10 is explicitly
accepted as the target.

## 3. System architecture

The intended electrical partitioning is:

```text
USB-C 5 V
   |
   +-- ESD / CC resistors / resettable fuse / input protection
   |
   +-- 3.3 V regulator --> ESP32-S3-WROOM-1
                         |-- I2C --> SSD1306 OLED
                         |        + future I2C sensor/expansion devices
                         |-- GPIO4 --> DHT11-compatible sensor
                         |-- UART0 <--> USB-UART bridge
                         |-- GPIO --> three active-low UI buttons
                         |-- GPIO --> status RGB LED
                         +-- test/program/expansion pads

Future battery input --> electrically isolated placeholder until battery
                         chemistry, voltage, polarity, and charging policy are set
```

## 4. MCU and memory

### 4.1 Required family

- ESP32-S3-WROOM-1 as requested.
- PCB-antenna module unless an external-antenna requirement is approved.
- At least 4 MB flash is electrically sufficient for the current partition
  table; 8 MB is proposed for Revision A manufacturing margin and future growth.
- PSRAM size is unresolved because no current firmware feature requires a known
  amount and the exact module ordering code has not been supplied.

### 4.2 Proposed module selection — approval required

Use an ESP32-S3-WROOM-1 variant with 8 MB flash, choosing the exact PSRAM and
temperature-grade ordering code before the schematic symbol is locked. The exact
ordering code must be copied from an approved distributor/manufacturer listing;
`ESP32-S3-WROOM-1` alone is not a complete purchasing specification.

### 4.3 RF placement

The module should be centered laterally for appearance, but its antenna end must
be placed at or beyond a board edge with the module manufacturer's full copper,
component, and enclosure keepout. The request to visually center the module does
not override RF clearance. No traces, planes, mounting hardware, display cable,
or conductive enclosure feature may enter the antenna keepout.

## 5. GPIO and interface allocation

### 5.1 Locked by the current firmware

| Net | ESP32 GPIO | Direction | Electrical notes |
|---|---:|---|---|
| `I2C_SDA` | 21 | Bidirectional | 3.3 V I2C; one controlled set of pull-ups on the main board. |
| `I2C_SCL` | 22 | Output/bidirectional | 3.3 V I2C; route with SDA away from switching nodes. |
| `DHT_DATA` | 4 | Bidirectional | 3.3 V pull-up near MCU/sensor; protect if routed off-board. |
| `OLED_RESET` | Not used | — | SSD1306 module must operate without a separate reset line. |

### 5.2 Unassigned — do not route yet

| Function | GPIO | Reason unresolved |
|---|---|---|
| Button 1 / cycle | TBD | Firmware currently has no assigned button pins. |
| Button 2 / menu | TBD | Firmware currently has no assigned button pins. |
| Button 3 / select | TBD | Firmware currently has no assigned button pins. |
| RGB LED data or channels | TBD | LED topology and active polarity are not defined. |
| Light sensor | TBD or I2C | No current sensor or pin exists. |
| Noise sensor | TBD / ADC / I2S | Sensor and measurement method are not defined. |
| Native USB D− / D+ | ESP32-S3 fixed-function pins if used | USB architecture is not approved. |
| UART0 TX/RX | Module-default UART0 mapping if bridge is used | Must be checked against the selected S3 variant and Arduino target. |
| Expansion GPIO | TBD | Allocate only after boot-strapping, flash/PSRAM, USB, and sensor nets are frozen. |

All proposed GPIOs must be reviewed against ESP32-S3 strapping pins, boot state,
USB pins, module-reserved pins, and power-up behavior before release. Button 3
must not be wired directly as both a normal UI input and reset without explicit
isolation/logic; doing so could reset the device during ordinary UI use.

## 6. Sensors

### 6.1 Temperature and humidity

Confirmed compatibility target: DHT11 on GPIO4.

Revision A no-software-change implementation:

- Provide a footprint for the exact approved DHT11 package or a keyed connector
  for the exact existing module—not both as mutually unknown options.
- Include the required data pull-up and local 100 nF decoupling.
- Place the sensing element at a ventilated board/enclosure edge, isolated from
  the ESP32 module, regulator, LEDs, and USB bridge heat.
- Add a silkscreen airflow/keep-clear region.

A modern digital temperature/humidity sensor is recommended for Revision B, but
changing from DHT11 now requires firmware driver work and is outside this PCB-only
scope.

### 6.2 Ambient light

No light sensor exists in the firmware hardware definition. An I2C ambient-light
sensor is the preferred architecture because it avoids an exposed high-impedance
ADC trace and can share the existing bus. The exact device, optical window,
address compatibility, measurement range, and firmware driver must be approved
before placement.

### 6.3 Noise

No noise sensor exists in the firmware hardware definition. “Noise level” is not
a sufficient electrical specification. The following must be defined first:

- relative amplitude versus calibrated sound-pressure level;
- measurement bandwidth and weighting;
- analog envelope output versus digital I2S microphone;
- expected acoustic port and enclosure geometry;
- privacy requirement (level-only processing versus audio-capable hardware).

The sensor must be kept away from the regulator, USB clocks, RGB LED switching,
and antenna feed region. Analog implementations require a quiet analog supply and
controlled return path; I2S implementations require dedicated clock/data GPIOs.

### 6.4 Future sensor expansion

Provide one keyed 3.3 V I2C expansion connector after the OLED connector standard
is chosen. Include 3.3 V, GND, SDA, and SCL, clear pin-1 marking, and an optional
series-resistor/DNP footprint strategy for bus isolation. Do not duplicate strong
pull-ups on every connector.

## 7. OLED

Electrical requirements confirmed by firmware:

- SSD1306-compatible 128 × 64 display
- I2C address `0x3C`
- 3.3 V signaling
- SDA GPIO21 and SCL GPIO22
- no separate reset line

Mechanical and connector requirements are unresolved: integrated module versus
cabled display, connector family/pitch, pin order, orientation, mounting-hole
pattern, cable length, and enclosure window. The schematic connector and PCB
placement cannot be finalized without the exact OLED module drawing.

## 8. Buttons and human interface

Required tactile controls:

1. Cycle OLED pages
2. Menu
3. Select; reset only when the firmware explicitly enters a reset mode

Electrical proposal:

- Normally-open tactile switches from GPIO to ground
- Firmware internal pull-ups retained; optional external pull-up footprints only
  if EMC testing shows a need
- Optional small RC/debounce footprints left DNP; firmware currently debounces
  at 35 ms
- ESD protection if any actuator is remotely mounted or user-accessible through
  a conductive path
- Separate dedicated `RESET/EN` and `BOOT/GPIO0` service buttons

The three UI GPIOs remain TBD. No schematic net assignment is authorized yet.

## 9. USB and programming

### 9.1 USB-C receptacle

USB-C is a 5 V sink/device interface only; no USB Power Delivery is required.
The final circuit should include:

- separate 5.1 kΩ pull-down resistors on CC1 and CC2;
- low-capacitance ESD protection on USB data lines;
- VBUS surge/transient protection appropriate to USB 2.0;
- resettable input fuse sized after the power budget is complete;
- input bulk and high-frequency bypass capacitance;
- shield connection strategy with chassis/ground option appropriate to the
  enclosure;
- controlled, short, length-matched USB 2.0 data routing with no stubs.

### 9.2 USB-UART recommendation — approval required

Populate a CP2102N-class USB-UART bridge connected to ESP32-S3 UART0. This best
preserves the current `Serial`-based Web Serial provisioning and console behavior.
Include DTR/RTS automatic boot/reset circuitry and dedicated BOOT and RESET
buttons. Exact bridge MPN, package, crystal requirements, USB VID/PID policy, and
driver validation must be locked before ordering.

Using only the ESP32-S3 native USB interface could reduce parts, but it changes
the firmware/build and recovery assumptions. Native USB should not replace the
tested UART path without an explicit firmware validation plan.

### 9.3 Service interfaces

- Clearly labeled UART programming/test header or Tag-Connect footprint
- Test pads for 5 V, 3.3 V, GND, EN, GPIO0, UART TX, and UART RX
- Native USB test pads only if those pins are reserved and reviewed
- All test pads accessible from one side for a low-cost pogo fixture where
  practical

## 10. Power architecture

### 10.1 Confirmed source

USB-C 5 V is the only confirmed production power source.

### 10.2 3.3 V rail requirements

The regulator must support ESP32-S3 Wi-Fi current transients plus sensors, OLED,
USB bridge, and LED load with at least 30% design margin. Final current rating,
transient response, thermal rise, and capacitor requirements will be calculated
after exact peripherals and LED topology are selected.

Proposed architecture: a synchronous 5 V-to-3.3 V buck regulator rated at no
less than 1 A, selected from an assembly-supported part family. A low-noise LDO
may be used only if the worst-case dissipation and thermal rise are demonstrated
acceptable.

### 10.3 Required protection and filtering

- USB VBUS resettable fuse
- USB VBUS TVS/transient protection
- Reverse-current protection between USB and any future battery source
- Input bulk capacitor near the connector/protection stage
- Regulator input/output capacitors per its manufacturer layout
- Local 100 nF decoupling at each IC supply pin/group
- Local bulk capacitance close to the ESP32 module supply pins
- Optional ferrite/quiet rail for an analog microphone only if that architecture
  is selected
- Continuous ground reference; do not split digital and analog ground planes in
  a way that forces return currents around gaps

### 10.4 Future battery header

The battery input is not electrically defined. No charger or live battery path
may be designed until chemistry, cell count, voltage range, connector/polarity,
charging source, protection ownership, and run-time target are confirmed. A
mechanical placeholder may be reserved, but its pins must remain unconnected or
isolated by a clearly marked DNP link in Revision A.

## 11. Indicators

- Power LED: low-current, with a resistor selected for professional indoor
  brightness rather than maximum brightness; placement away from the optical
  sensor.
- Status RGB LED: topology TBD (addressable versus three-channel). The choice
  determines GPIO count, power-up behavior, EMI, and firmware support.
- Both LEDs require silkscreen labels and must not thermally or optically bias
  sensors.

## 12. Expansion and reserved capability

- One keyed 3.3 V I2C connector
- One GPIO expansion connector exposing only reviewed, non-strapping GPIOs
- 3.3 V and GND on expansion connectors, with current limits documented
- DNP series resistors on fast/off-board digital signals where useful
- No 5 V-tolerant labeling unless level shifting is actually fitted
- Expansion pin table and safe boot states printed in assembly documentation

## 13. Mechanical requirements

The following remain TBD: board width/height, corner radius, mounting-hole
diameter and coordinates, keepout around fasteners, connector edge locations,
OLED location, enclosure material, wall thickness, vents/acoustic port/optical
window, component height, and cable strain relief.

Once supplied, the layout should use:

- symmetric mounting holes outside RF and sensor keepouts;
- rounded corners;
- edge-located USB-C with shell support tabs and enclosure access clearance;
- RF module antenna at the board edge;
- temperature/humidity, light, and microphone elements at suitable exposed edges;
- accessible buttons with unambiguous silkscreen;
- no components or copper in mounting-hole keepouts unless the holes are
  deliberately chassis-connected.

## 14. PCB stack-up and layout rules

Proposed low-volume stack-up: four layers.

1. Top: components and critical signals
2. Inner 1: uninterrupted ground plane
3. Inner 2: power distribution and slow signals where needed
4. Bottom: secondary components/signals and ground fill

Final impedance geometry must use the selected JLCPCB stack-up, not generic trace
width guesses. Layout rules:

- Place decoupling at the relevant supply pins before routing signals.
- Route USB differential pairs first over uninterrupted ground.
- Keep switching regulator current loops compact and away from sensors/RF.
- Keep the ESP32 antenna keepout free on every copper layer.
- Do not route high-current LED or regulator paths through the sensor return area.
- Use via stitching around board edges and noisy areas where it does not violate
  RF/antenna rules.
- Avoid vias in pads unless the selected assembly process supports filled/capped
  vias.
- Use consistent net classes sized from current and fabrication capability.
- Add readable reference designators and polarity/pin-1 markings without covering
  exposed pads or RF areas.

## 15. Testability and production

Required test points:

- USB VBUS after protection
- 3.3 V rail
- Ground (at least two fixture-friendly pads)
- EN/reset
- GPIO0/boot
- UART TX/RX
- I2C SDA/SCL
- DHT data
- Each new sensor interface after it is defined
- RGB/status control after it is defined

Proposed factory test flow:

1. Visual/AOI inspection
2. Power-off short/resistance check
3. Current-limited 5 V power-up and rail verification
4. USB-UART enumeration
5. Bootloader communication and firmware programming
6. Wi-Fi/BLE radio smoke test outside a shielded fixture obstruction
7. I2C scan and OLED test
8. Sensor sanity test against controlled references
9. Button and LED test
10. Provisioning/telemetry/OTA functional sample test

## 16. Manufacturing targets

- JLCPCB-compatible four-layer fabrication
- Black solder mask, white silkscreen, ENIG finish
- IPC-compatible footprints with courtyard, fabrication, assembly, and pin-1
  data
- Prefer a single assembly side where electrical/mechanical performance permits;
  do not force it if it harms RF or sensor placement
- Avoid unsupported or exotic packages when a robust assembly-supported package
  is available
- BOM must use complete manufacturer part numbers and approved alternates
- Pick-and-place origin, board rotation, and component rotations must be checked
  against JLCPCB import previews

The final manufacturing package must contain schematic PDF, native KiCad project,
Gerbers, Excellon drills, BOM, centroid/pick-and-place, fabrication drawing,
assembly drawings, stack-up/impedance notes, readme, and revision-controlled zip.

## 17. Appearance and silkscreen

Top silkscreen:

- `Smart Dorm Assistant`
- `Rev A`
- logo placeholder marked `LOGO TBD`
- connector names and pin 1
- button functions

Bottom silkscreen:

- board identifier and revision
- manufacturing/date-code field
- test-point labels or a fixture map reference
- regulatory marks only after authorization; do not add unearned compliance logos

## 18. Preliminary risk review

| Risk | Impact | Mitigation before release |
|---|---|---|
| S3 migration changes build/Serial behavior | Provisioning or OTA recovery may fail | Lock module and USB architecture; build and bench-test the exact target. |
| Undefined light/noise sensors | Wrong interface, GPIO, or enclosure | Approve exact parts and measurement requirements before schematic. |
| DHT11 self-heating/board heat bias | Incorrect room readings | Edge placement, thermal isolation, vents; characterize assembled board. |
| Undefined OLED mechanics | Reversed pinout or enclosure mismatch | Obtain exact module drawing and connector pinout. |
| Undefined battery source | Damage/fire/reverse current | Leave isolated until chemistry and protection strategy are approved. |
| Centered RF module | Poor antenna performance | Put antenna end at board edge and honor keepout. |
| RGB/power LEDs near sensors | Optical/thermal measurement error | Separate and baffle/limit current. |
| USB routing without stack-up | Signal-integrity risk | Calculate geometry from the selected fab stack-up. |
| Black mask/ENIG assumptions | Cost/lead-time variation | Verify in final fabrication quote. |
| KiCad version mismatch | Deliverable not openable in required version | Install and validate with KiCad 9, or approve KiCad 10. |

## 19. Revision B candidates

- Replace DHT11 with a production-grade digital temperature/humidity sensor after
  firmware driver validation.
- Add native USB as the primary service interface after recovery testing.
- Add a defined battery/charger/power-path subsystem.
- Add calibrated acoustic measurement if required.
- Add secure-element support if threat modeling justifies it.
- Add factory fixture fiducials or bed-of-nails features based on Rev A pilot data.

## 20. Release gate

Schematic capture, footprint lock, placement, routing, BOM pricing, and
manufacturing outputs must not begin until the blocking items in
[`OPEN_DECISIONS.md`](OPEN_DECISIONS.md) are answered. This is intentional: the
repository does not contain enough information to create a production-safe PCB
without guessing.
