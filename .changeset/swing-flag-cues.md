---
"@openmarch/core": minor
---

Swing flags have a carry of their own: `PerformerCarry` gains `"swing"`, and the swing flag and double swing flags items now give it instead of `"flag"`. Code that lists every carry has to handle it, and code that counts flags with `whoHolds` has to ask for both. The cue library adds Position values that fit it, `swing.*`: four positions, a circle each way, a low sweep, a sweep over the top and a toss of 1 or 2 turns. The 6 ft flag's Position values no longer fit a swing flag; silk still does. A momentary cue's transition no longer starts before the performer picks up the equipment that plays it.
