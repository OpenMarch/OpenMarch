/** Test-only: small `.drl` shows for {@link writeDrl}. */
import type { SynthShow } from "./drlWriter";

/** Two trumpets over three sets (8 then 4 counts, 6 more after the last), with a sync lead-in. */
export const twoMarchersThreeSets = (): SynthShow => ({
    firstSetNumber: 10,
    performers: [
        {
            id: "7",
            label: "T1",
            instrument: "trumpet",
            keyframes: [
                { at: { x: 0, y: 0 } },
                { at: { x: 2, y: 0 } },
                { at: { x: 2, y: 2 } },
            ],
        },
        {
            id: "8",
            label: "T2",
            instrument: "altoSax",
            keyframes: [
                { at: { x: 1, y: 0 } },
                { at: { x: 3, y: 0 } },
                { at: { x: 3, y: 2 } },
            ],
        },
    ],
    sets: [
        { tempo: 120, subsets: [{ counts: 8, note: "Ms 1-2\nall hold" }] },
        { tempo: 150, subsets: [{ counts: 4 }] },
        { tempo: 150, subsets: [{ counts: 6 }] },
    ],
    setStartMs: [1000, 5000, 6600],
});
