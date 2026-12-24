---
"@openmarch/core": minor
---

The Silk default is a plain silk in the uniform's color, not the section's 2D
color (ADR 0015, amendment 2026-12-08). The cue module is not in a released
version yet. `CueShowDefaults.uniformColor` gives
that color; `CueSection.color` is gone. The default's trace source
`section_color` becomes `uniform_color` and no longer names a section.
