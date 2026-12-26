---
"@openmarch/core": minor
---

The built-in cue library has a full set of Position values for flag, rifle and sabre: positions, spins and numbered tosses. Some older ids were renamed; `CUE_VALUE_ALIASES` and `currentCueValueId` map a stored id to its new one, and `cueLibraryValue` accepts either. A cue value can now say the fewest counts it needs (`minLength`), a number setting can have a `min`, a `max` and `whole`, and `cueSettingNumber` reads a stored setting inside those limits.
