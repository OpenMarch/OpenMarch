/**
 * Which direction changes the 3D View builds, and when (fork #1682): nearest
 * the playhead first, more ahead while playing, and a full pool making room
 * from the change used furthest away, never one a performer is in.
 */
import { describe, expect, it } from "vitest";
import type { AnimationClip } from "three";
import type { LiveSite, MarcherPlan } from "@/view3d/core/marchers/planner";
import { buildCountClock } from "@/view3d/core/marchers/countClock";
import { SILK_MEMORY_S } from "@/view3d/core/instruments/silkSprings";
import { STEP_AHEAD } from "../marchers/marcherMotion";
import {
    AHEAD_PLAYING,
    LiveScheduler,
    LiveSiteIndex,
    NO_POOL,
    siteDistance,
    silkMemory,
    type LivePoolLike,
} from "../marchers/liveSites";

/** A plan with a change at each [row, from] (one count long). */
const planWith = (changes: [string, number][]): MarcherPlan =>
    ({
        events: [],
        counts: 100,
        headings: new Float64Array(0),
        turnSpan: null,
        sites: changes.map(
            ([row, from]): LiveSite => ({
                clip: row,
                row,
                from,
                to: from + 1,
                at: 0,
                standIn: 0,
                live: [],
            }),
        ),
    }) as unknown as MarcherPlan;

class FakePool implements LivePoolLike {
    readonly rows = new Set<string>();
    constructor(readonly slots: number) {}
    get full() {
        return this.rows.size >= this.slots;
    }
    has(row: string) {
        return this.rows.has(row);
    }
    put(row: string) {
        if (this.full) return false;
        this.rows.add(row);
        return true;
    }
    putRows(row: string) {
        return this.put(row);
    }
    drop(row: string) {
        return this.rows.delete(row);
    }
    resident() {
        return this.rows.values();
    }
}

const scheduler = (
    plans: MarcherPlan[],
    slots: number,
    opts: {
        fails?: string[];
        locked?: string[];
        throws?: string[];
        pool?: LivePoolLike;
    } = {},
) => {
    const index = new LiveSiteIndex(plans);
    const pool = new FakePool(slots);
    const order: string[] = [];
    const s = new LiveScheduler({
        index,
        pool: opts.pool ?? pool,
        clipFor: (row) => {
            order.push(row);
            if (opts.throws?.includes(row)) throw new Error(`no ${row}`);
            return opts.fails?.includes(row)
                ? null
                : ({ name: row } as AnimationClip);
        },
        release: (row) => !opts.locked?.includes(row),
    });
    const run = (planC: number, playing: boolean, steps = 100) => {
        for (let i = 0; i < steps && s.step(planC, playing); i++);
    };
    return { s, pool, order, run, index };
};

describe("the changes' index", () => {
    const index = new LiveSiteIndex([
        planWith([
            ["a", 2],
            ["b", 10],
        ]),
        planWith([
            ["a", 5],
            ["c", 10.5],
        ]),
    ]);

    it("finds the changes meeting a window", () => {
        expect([...index.rowsTouching(0, 3)]).toEqual(["a"]);
        expect([...index.rowsTouching(9, 11)].sort()).toEqual(["b", "c"]);
        expect(index.rows).toBe(3);
    });

    it("knows the most rows any window meets", () => {
        expect(index.peak(1)).toBe(2);
        expect(index.peak(100)).toBe(3);
    });

    it("counts a window that starts partway through a change", () => {
        // [0, 1) and [6.5, 7.5): no window starting at a change meets both in
        // 6 counts, but [0.9, 6.9) does
        const two = new LiveSiteIndex([
            planWith([
                ["a", 0],
                ["b", 6.5],
            ]),
        ]);
        expect(two.peak(6)).toBe(2);
        expect(two.peak(5.4)).toBe(1);
    });
});

describe("the changes a flag's silk still shows", () => {
    /** 24 counts at 120, then 24 at 160. */
    const clock = buildCountClock(
        Array.from({ length: 48 }, (_, k) => ({
            timestamp: k < 24 ? k * 0.5 : 12 + (k - 24) * 0.375,
            duration: k < 24 ? 0.5 : 0.375,
        })),
    );
    const until = silkMemory(clock, new Set([1]));

    it("last as long after their end as the silk reads back, at any tempo", () => {
        expect(until(0, 10)).toBe(10);
        expect(until(1, 10)).toBeCloseTo(10 + SILK_MEMORY_S / 0.5, 6);
        expect(until(1, 30)).toBeCloseTo(30 + SILK_MEMORY_S / 0.375, 6);
        // to the show's end and past it
        expect(until(1, 46)).toBeGreaterThan(clock.counts + STEP_AHEAD);
    });

    it("are built for an export frame, counted in its room, and kept", () => {
        const plans = [
            planWith([
                ["gone", 3],
                ["ahead", 11],
            ]),
            planWith([
                ["shown", 5],
                ["next", 11],
            ]),
        ];
        const index = new LiveSiteIndex(plans, until);
        expect([...index.rowsTouching(9, 13)].sort()).toEqual([
            "ahead",
            "next",
            "shown",
        ]);
        expect(index.peak(4)).toBe(3);
        expect(new LiveSiteIndex(plans).peak(4)).toBe(2);
    });
});

describe("what to build first", () => {
    it("builds ahead of the performers while playing, nearest first, nothing they're in", () => {
        const { order, run } = scheduler(
            [
                planWith([
                    ["behind", 3],
                    ["in", 9.5],
                    ["far", 40],
                    ["near", 13],
                    ["beyond", 10 + AHEAD_PLAYING + 5],
                ]),
            ],
            10,
        );
        run(10, true);
        expect(order).toEqual(["near", "far"]);
    });

    it("builds around the playhead when paused, ahead before behind", () => {
        const { order, run } = scheduler(
            [
                planWith([
                    ["behind", 6],
                    ["in", 9.5],
                    ["ahead", 13],
                ]),
            ],
            10,
        );
        run(10, false);
        expect(order).toEqual(["in", "ahead", "behind"]);
    });

    it("counts a change behind as further than one as far ahead", () => {
        expect(siteDistance({ from: 6, to: 7 }, 10, false)).toBeGreaterThan(
            siteDistance({ from: 13, to: 14 }, 10, false),
        );
        expect(siteDistance({ from: 9, to: 10.5 }, 10, true)).toBe(Infinity);
    });

    it("doesn't try a change again once it didn't build", () => {
        const { s, order, run } = scheduler([planWith([["bad", 12]])], 4, {
            fails: ["bad"],
        });
        run(10, true);
        run(10.5, true);
        expect(order).toEqual(["bad"]);
        expect(s.failed.has("bad")).toBe(true);
        expect(s.progress(10, true).failed).toBe(1);
    });
});

describe("a full pool", () => {
    it("makes room from the change used furthest away, or already passed", () => {
        const { s, pool, run } = scheduler(
            [
                planWith([
                    ["passed", 3],
                    ["soon", 12],
                    ["later", 30],
                ]),
            ],
            2,
        );
        pool.rows.add("passed");
        pool.rows.add("later");
        run(10, true);
        expect([...pool.rows].sort()).toEqual(["later", "soon"]);
        expect(s.dropped).toBe(1);
    });

    it("keeps a change nearer than the one it would build, and one a performer is in", () => {
        const { pool, run, s } = scheduler(
            [
                planWith([
                    ["soon", 12],
                    ["next", 14],
                    ["later", 30],
                ]),
            ],
            2,
            { locked: ["playing"] },
        );
        pool.rows.add("soon");
        pool.rows.add("next");
        run(10, true);
        // "later" is further than both: no room for it
        expect([...pool.rows].sort()).toEqual(["next", "soon"]);
        expect(s.progress(10, true).noRoom).toBe(1);

        const locked = scheduler([planWith([["soon", 12]])], 1, {
            locked: ["playing"],
        });
        locked.pool.rows.add("playing");
        locked.run(10, true);
        expect([...locked.pool.rows]).toEqual(["playing"]);
    });
});

describe("an export frame", () => {
    it("builds every change it and the next counts play, and never drops one of them", () => {
        const { s, pool } = scheduler(
            [
                planWith([
                    ["a", 10],
                    ["b", 11],
                    ["c", 30],
                ]),
            ],
            2,
        );
        pool.rows.add("c");
        expect(s.ensure(9, 13, 10)).toEqual({ left: 0, noRoom: [] });
        expect([...pool.rows].sort()).toEqual(["a", "b"]);
        // a third the frame needs has no room: listed, the other two kept
        const tight = scheduler(
            [
                planWith([
                    ["a", 10],
                    ["b", 11],
                    ["c", 12],
                ]),
            ],
            2,
        );
        expect(tight.s.ensure(9, 13, 10).noRoom).toEqual(["c"]);
        expect([...tight.pool.rows].sort()).toEqual(["a", "b"]);
    });
});

describe("an export frame owns the pool", () => {
    it("stops the scheduler building around the playhead, so the frame's changes stay", () => {
        const { s, pool } = scheduler(
            [
                planWith([
                    ["a", 10],
                    ["b", 11],
                    ["c", 16],
                ]),
            ],
            2,
        );
        expect(s.ensure(9, 13, 10).left).toBe(0);
        expect([...pool.rows].sort()).toEqual(["a", "b"]);
        // playing on at 10.5: "a" is under way (the scheduler would drop it
        // first), and "c" is ahead, yet nothing changes
        expect(s.step(10.5, true)).toBe(false);
        expect([...pool.rows].sort()).toEqual(["a", "b"]);
    });
});

describe("a bake with no room for a pool", () => {
    it("refuses every change for room: nothing waits, and an export frame doesn't wait", () => {
        const { s, order } = scheduler(
            [
                planWith([
                    ["a", 10],
                    ["b", 11],
                ]),
            ],
            0,
            { pool: NO_POOL },
        );
        expect(s.step(10, false)).toBe(false);
        expect(s.progress(10, false)).toEqual({
            built: 0,
            waiting: 0,
            failed: 0,
            noRoom: 2,
        });
        expect(s.ensure(9, 13, 10)).toEqual({ left: 0, noRoom: ["a", "b"] });
        expect(order).toEqual([]);
    });
});

describe("a change that throws while building", () => {
    it("swaps, and the rest still build", () => {
        const { s, order, run, pool } = scheduler(
            [
                planWith([
                    ["bad", 12],
                    ["good", 13],
                ]),
            ],
            4,
            { throws: ["bad"] },
        );
        run(10, true);
        expect(order).toEqual(["bad", "good"]);
        expect(s.failed.has("bad")).toBe(true);
        expect([...pool.rows]).toEqual(["good"]);
    });
});

describe("the progress the overlay shows", () => {
    it("leaves out, while playing, a change the performers are already in", () => {
        const { s, run } = scheduler(
            [
                planWith([
                    ["under-way", 10.8],
                    ["ahead", 14],
                ]),
            ],
            4,
        );
        run(10.5, true);
        // the one starting now keeps its swap to its end: not "still building"
        expect(s.progress(10.5, true)).toEqual({
            built: 1,
            waiting: 0,
            failed: 0,
            noRoom: 0,
        });
    });

    it("counts a change as having no room only near when it was refused", () => {
        const { s, run, pool } = scheduler(
            [
                planWith([
                    ["soon", 12],
                    ["later", 30],
                ]),
            ],
            1,
        );
        pool.rows.add("soon");
        run(10, true);
        expect(s.progress(10, true).noRoom).toBe(1);
        // counts on, not tried again yet: still building, not "no room"
        pool.rows.delete("soon");
        pool.rows.add("x");
        expect(s.progress(13, true)).toMatchObject({ noRoom: 0, waiting: 1 });
    });
});
