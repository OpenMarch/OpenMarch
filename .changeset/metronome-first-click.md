---
"@openmarch/metronome": patch
---

A beat that lasts no time no longer clicks, so count 1 of a show isn't doubled by its beat 0. Clicks
are always scaled to the same peak, half of full scale: the level the other counts already had.
