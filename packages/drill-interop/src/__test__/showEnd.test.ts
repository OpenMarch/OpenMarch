import { describe, expect, it } from "vitest";
import { parseDrillPackage } from "../package";
import {
    STEP,
    creepShow,
    straightShow,
    trailingHoldShow,
    trailingMoveShow,
} from "./threeDzShows";
import { writeThreeDz } from "./threeDzWriter";

const read = async (show: Parameters<typeof writeThreeDz>[0]) =>
    parseDrillPackage(await writeThreeDz(show));

describe("the show's end", () => {
    it("still frames after the last set are a closing hold, not a set", async () => {
        const show = await read(trailingHoldShow());
        expect(show.trailingCounts).toBe(8);
        expect(show.sets.map((s) => s.name)).toEqual(["1", "2"]);
        // Frames 0–16: the 8 counts of the hold are part of the show
        expect(show.totalCounts).toBe(17);
        expect(show.tracks!["1"]).toHaveLength(17);
    });

    it("a move after the last set becomes a set named END on the last frame anyone moves", async () => {
        const show = await read(trailingMoveShow());
        expect(show.sets.map((s) => s.name)).toEqual(["1", "2", "END"]);
        expect(show.sets.map((s) => s.added)).toEqual([
            undefined,
            undefined,
            true,
        ]);
        const end = show.sets[2]!;
        expect(end.startCount).toBe(16);
        expect(end.counts).toBe(8);
        // Lettered, as the closing hold is: the file has no number for it
        expect(end.isSubset).toBe(true);
        expect(end.coordinates["1"]).toEqual({ x: 16 * STEP, y: 0 });
        expect(end.coordinates["2"]).toEqual({ x: 0, y: 4 * STEP });
        // A straight, even walk gets no path
        expect(end.paths).toBeUndefined();
        expect(show.trailingCounts).toBe(4);
        expect(show.totalCounts).toBe(21);
    });

    it("a show that ends on its last set has no trailing counts", async () => {
        const show = await read(straightShow());
        expect(show.trailingCounts).toBeUndefined();
        expect(show.sets).toHaveLength(2);
    });

    it("creep that adds up past 0.1 step is a move: the hold starts within 0.1 step of the final spot", async () => {
        // 0.03 step a count for 8 counts (0.24 in all), then 4 still: counts 13–20 are within 0.1
        // step of the final spot (0.09 at count 13, 0.12 at count 12)
        const show = await read(creepShow(0.03, 8, 4));
        expect(show.sets.map((s) => s.name)).toEqual(["1", "2", "END"]);
        expect(show.sets[2]!.startCount).toBe(13);
        expect(show.sets[2]!.counts).toBe(5);
        expect(show.trailingCounts).toBe(7);
    });

    it("creep that stays within 0.1 step is part of the hold", async () => {
        // 0.005 step a count for 8 counts: 0.04 in all
        const show = await read(creepShow(0.005, 8, 0));
        expect(show.sets.map((s) => s.name)).toEqual(["1", "2"]);
        expect(show.trailingCounts).toBe(8);
    });

    it("a marker that only moves, or first appears, after the last set is kept as a prop", async () => {
        const base = straightShow();
        const hold = (c: number) => c <= 8;
        const show = await read({
            ...base,
            markers: [
                {
                    ...base.markers[0]!,
                    // T1 holds its last spot after the last set
                    track: Array.from(
                        { length: 17 },
                        (_, c) => base.markers[0]!.track[Math.min(c, 8)]!,
                    ),
                },
                {
                    // Still on the front sideline at the 50 (where reference ticks stand) through
                    // the last set, then walks 8 steps upfield
                    id: "101",
                    kind: "prop",
                    groupId: "a1",
                    track: Array.from({ length: 17 }, (_, c) => ({
                        x: 0,
                        y: 26.25 - (hold(c) ? 0 : (c - 8) * STEP),
                    })),
                },
                {
                    // Absent through the last set, then stands clear of every reference band
                    id: "102",
                    kind: "prop",
                    groupId: "a2",
                    track: Array.from({ length: 17 }, (_, c) =>
                        hold(c) ? null : { x: 15, y: 0 },
                    ),
                },
            ],
        });
        expect(show.props.map((p) => p.id).sort()).toEqual(["101", "102"]);
        expect(show.sets.at(-1)!.name).toBe("END");
    });

    describe("the closing hold ends where the file's count timing ends", () => {
        /** `SYNC` timestamps for counts 0 to `last`, half a second apart */
        const timed = (last: number) =>
            Array.from({ length: last + 1 }, (_, c) => c / 2);

        it("counts after the last SYNC timestamp are not part of the show", async () => {
            // Still from the last set (count 8) to frame 48; timing runs to count 12
            const show = await read({
                ...straightShow(),
                trailingFrames: 40,
                syncTimestamps: timed(12),
            });
            expect(show.trailingCounts).toBe(4);
            expect(show.sets.map((s) => s.name)).toEqual(["1", "2"]);
            // The frames are still all read
            expect(show.totalCounts).toBe(49);
        });

        it("keeps every still frame the timing covers", async () => {
            const show = await read({
                ...straightShow(),
                trailingFrames: 40,
                syncTimestamps: timed(48),
            });
            expect(show.trailingCounts).toBe(40);
        });

        it("with no SYNC at all, the hold is at most 8 counts", async () => {
            const show = await read({ ...straightShow(), trailingFrames: 40 });
            expect(show.trailingCounts).toBe(8);
        });

        it("a move after the last set keeps its END set, and only the still tail is cut", async () => {
            // T1 walks counts 9-16, then everyone stands to frame 48
            const moving = { ...trailingMoveShow(), trailingFrames: 40 };
            const noTiming = await read(moving);
            expect(noTiming.sets.map((s) => s.name)).toEqual(["1", "2", "END"]);
            expect(noTiming.sets[2]!.startCount).toBe(16);
            expect(noTiming.trailingCounts).toBe(8);
            // Timing that ends before the last move cuts the hold, never the move
            const short = await read({ ...moving, syncTimestamps: timed(12) });
            expect(short.sets.map((s) => s.name)).toEqual(["1", "2", "END"]);
            expect(short.sets[2]!.startCount).toBe(16);
            expect(short.trailingCounts).toBeUndefined();
            const longer = await read({ ...moving, syncTimestamps: timed(20) });
            expect(longer.trailingCounts).toBe(4);
        });
    });
});
