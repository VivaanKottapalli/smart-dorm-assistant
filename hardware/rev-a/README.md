# Smart Dorm Assistant PCB Revision A

Revision A is currently at the design-input gate.

- [`HARDWARE_SPEC.md`](HARDWARE_SPEC.md) records the firmware audit, confirmed
  electrical interfaces, proposed architecture, manufacturing targets, and
  preliminary risk review.
- [`OPEN_DECISIONS.md`](OPEN_DECISIONS.md) lists the inputs that must be confirmed
  before a production-safe schematic and PCB can be created.

No schematic, PCB layout, BOM, or manufacturing files are published yet. That is
intentional: current firmware defines no light sensor, noise sensor, RGB LED, or
button GPIOs; the OLED and enclosure mechanics are not supplied; the future
battery source is undefined; and KiCad 9 is not installed on the workstation.

## Planned deliverable structure after design-input approval

```text
hardware/rev-a/
├── SmartDormAssistant-RevA.kicad_pro
├── SmartDormAssistant-RevA.kicad_sch
├── SmartDormAssistant-RevA.kicad_pcb
├── symbols/
├── footprints/
├── 3dmodels/
├── manufacturing/
│   ├── gerbers/
│   ├── drill/
│   ├── bom/
│   ├── pick-and-place/
│   ├── drawings/
│   └── SmartDormAssistant-RevA-JLCPCB.zip
└── docs/
    ├── DESIGN_REVIEW.md
    ├── ASSEMBLY.md
    ├── FABRICATION_NOTES.md
    ├── COST_ESTIMATE.md
    └── REV_B_RECOMMENDATIONS.md
```

The project will move to schematic capture only after the blocking design inputs
are resolved.
