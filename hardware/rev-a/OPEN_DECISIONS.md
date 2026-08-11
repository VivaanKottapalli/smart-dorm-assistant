# Revision A Open Decisions

Status: **Blocking**

Reply with the values below, or explicitly approve a proposed choice. These
inputs materially change the schematic, PCB, BOM, firmware compatibility, or
enclosure and therefore cannot be guessed.

## A. Required before schematic capture

1. **CAD version**
   - Required by request: KiCad 9
   - Installed locally: KiCad 10.0.5 only
   - Decision: install/use KiCad 9, or approve KiCad 10 as the deliverable format.

2. **Exact ESP32-S3 module ordering code**
   - Confirm flash size, PSRAM size, temperature grade, and PCB antenna versus
     external antenna.
   - Proposed direction: PCB-antenna ESP32-S3-WROOM-1 with 8 MB flash.

3. **USB architecture**
   - Option A (proposed): USB-C + CP2102N-class bridge to UART0, preserving the
     current `Serial` Web Serial behavior.
   - Option B: native ESP32-S3 USB only, requiring firmware/build validation.

4. **Temperature/humidity hardware**
   - Supply the exact DHT11 part/module and pinout used by the prototype.
   - Confirm whether it must be onboard or connected by cable/header.

5. **Ambient-light sensor**
   - Supply the exact current part/module if one exists physically.
   - Otherwise approve selection of a new I2C ambient-light sensor and the small
     firmware driver addition that would be required to use it.

6. **Noise sensor and measurement goal**
   - Supply the exact current part/module if one exists physically.
   - Define relative noise level or calibrated dBA, measurement range, and whether
     an audio-capable digital microphone is acceptable.

7. **OLED mechanics**
   - Exact module part/link/drawing
   - Connector type and pin order
   - Integrated versus cabled
   - Display window and mounting coordinates

8. **Three UI button GPIOs**
   - None exist in the current configuration.
   - Confirm that assigning new safe ESP32-S3 GPIOs and updating only the pin
     constants is allowed.
   - Clarify Button 3 behavior: UI Select during normal operation; factory reset
     only on a documented long hold is the proposed behavior.

9. **RGB LED**
   - Addressable single-wire RGB or conventional three-channel RGB
   - Desired power-up behavior and brightness
   - Confirm that a firmware driver/pin assignment may be added.

10. **Battery header**
    - Chemistry, cell count, min/nominal/max voltage
    - Connector and polarity
    - Onboard charging required or not
    - Protected pack or board-provided protection
    - Required operating time
    - Until answered, the battery path remains electrically isolated.

## B. Required before placement and routing

11. **Board/enclosure dimensions**
    - Maximum PCB X/Y dimensions and target corner radius
    - Enclosure CAD or dimensioned drawing
    - Maximum component height on each side

12. **Mounting**
    - Hole diameter, screw type, standoff diameter, and coordinates
    - Grounded versus isolated mounting hardware

13. **Connector and control locations**
    - USB-C edge and orientation
    - OLED cable exit/window
    - Button edge/face and spacing
    - Sensor vents, light window, and acoustic port

14. **Logo**
    - Supply vector artwork or approve the `LOGO TBD` silkscreen placeholder.

15. **Operating environment**
    - Temperature/humidity range
    - Indoor-only confirmation
    - Expected ESD exposure and cable lengths
    - Regulatory/EMC target markets

## C. Required before manufacturing release

16. **Pilot quantity and assembly model**
    - Prototype count, pilot count, and expected annual volume
    - JLCPCB assembly one-side/two-side preference
    - Consigned versus JLC/LCSC-sourced parts

17. **Cost target**
    - Target assembled BOM at the intended quantity
    - Currency and shipping region for estimates

18. **Production programming/test**
    - Tag-Connect versus exposed header versus pogo pads only
    - Firmware encryption/secure-boot provisioning requirements
    - Required serial number/QR label format

19. **Approvals**
    - Approved parts/alternates list
    - Final schematic review sign-off
    - Mechanical fit-check sign-off
    - DFM/assembly quote review

## Suggested response format

```text
CAD: KiCad 9 / KiCad 10 approved
ESP32-S3 module: ...
USB: CP2102N bridge / native USB
DHT11 part or module link: ...
Light sensor: ...
Noise sensor + metric: ...
OLED part/link + pin order: ...
New button GPIO constants allowed: yes/no
RGB type: ...
Battery: ...
PCB/enclosure dimensions or drawing: ...
Mounting: ...
Connector/control locations: ...
Logo file: ...
Environment/market: ...
Pilot quantity/cost target: ...
Programming/test preference: ...
```
