/**
 * Direction changes built on the motion worker, as the scheduler sees them:
 * a few asked at a time, nearest first, put in when they're back, and built
 * on the render thread once the worker refuses.
 */
import { describe, expect, it, vi } from "vitest";
import type { AnimationClip } from "three";
import type { MarcherPlan } from "@/view3d/core/marchers/planner";
import type { ManifestClip } from "@/view3d/render/step-blend.js";
import { LiveBuilder } from "../marchers/liveBuilder";
import {
    LiveScheduler,
    LiveSiteIndex,
    type LivePoolLike,
} from "../marchers/liveSites";
import type { MarcherAssets } from "../marchers/clipSet";
import type { RowReply, RowRequest } from "../marchers/motionProtocol";

const planWith = (changes: [string, number][]) =>
    ({
        events: [],
        sites: changes.map(([row, from]) => ({
            clip: row,
            row,
            from,
            to: from + 1,
        })),
    }) as unknown as MarcherPlan;

function setup(changes: [string, number][], slots = 10) {
    const asked: {
        row: string;
        answer: (r: RowReply) => void;
        refuse: () => void;
    }[] = [];
    const adopt = vi.fn();
    const onBack = vi.fn();
    const builder = new LiveBuilder(
        {
            row: ({ row }: RowRequest) =>
                new Promise((answer, reject) =>
                    asked.push({
                        row,
                        answer,
                        refuse: () => reject(new Error("crashed")),
                    }),
                ),
        },
        { spec: {}, live: { adopt } } as unknown as MarcherAssets,
        17,
        onBack,
    );
    const inPool = new Map<string, "here" | "worker">();
    const pool: LivePoolLike = {
        slots,
        get full() {
            return inPool.size >= slots;
        },
        has: (row) => inPool.has(row),
        put: (row) => !!inPool.set(row, "here"),
        putRows: (row) => !!inPool.set(row, "worker"),
        drop: (row) => inPool.delete(row),
        resident: () => inPool.keys(),
    };
    const scheduler = new LiveScheduler({
        index: new LiveSiteIndex([planWith(changes)]),
        pool,
        clipFor: (row) => ({ name: row }) as AnimationClip,
        release: () => true,
        remote: builder.remote,
    });
    const back = async (row: string, built = true) => {
        asked
            .find((a) => a.row === row)!
            .answer({
                rows: built ? { frames: 16, rows: new Float32Array(1) } : null,
                entries: [{ name: row } as ManifestClip],
            });
        await Promise.resolve();
        await Promise.resolve();
    };
    return { builder, scheduler, inPool, asked, back, adopt, onBack };
}

const FIVE: [string, number][] = ["a", "b", "c", "d", "e"].map((r, i) => [
    r,
    5 + i,
]);

describe("changes built on the motion worker", () => {
    it("asks for the nearest few and puts each in once it's back", async () => {
        const t = setup(FIVE);
        expect(t.scheduler.step(0, true)).toBe(false);
        expect(t.asked.map((a) => a.row)).toEqual(["a", "b", "c"]);
        expect(t.inPool.size).toBe(0);
        // still to come, not failed: performers play the swap meanwhile
        expect(t.scheduler.progress(0, true).waiting).toBe(5);

        await t.back("b");
        expect(t.onBack).toHaveBeenCalledTimes(1);
        expect(t.adopt).toHaveBeenCalledWith({ name: "b" });
        expect(t.scheduler.step(0, true)).toBe(true);
        expect([...t.inPool]).toEqual([["b", "worker"]]);
        expect(t.scheduler.step(0, true)).toBe(false);
        expect(t.asked.map((a) => a.row)).toEqual(["a", "b", "c", "d"]);
    });

    it("builds the rest of a paused show there too, never on the render thread", async () => {
        const t = setup([
            ["near", 5],
            ["later", 60],
            ["last", 200],
        ]);
        expect(t.scheduler.step(0, false)).toBe(false);
        expect(t.scheduler.stepRest(0)).toBe(false);
        expect(t.asked.map((a) => a.row)).toEqual(["near", "later", "last"]);
        await t.back("last");
        expect(t.scheduler.step(0, false)).toBe(false);
        expect(t.scheduler.stepRest(0)).toBe(true);
        expect([...t.inPool]).toEqual([["last", "worker"]]);
        await t.back("near");
        expect(t.scheduler.step(0, false)).toBe(true);
        await t.back("later", false);
        expect(t.scheduler.stepRest(0)).toBe(true);
        expect([...t.scheduler.failed]).toEqual(["later"]);
        expect(t.scheduler.stepRest(0)).toBe(false);
        expect(t.asked).toHaveLength(3);
        expect([...t.inPool.values()]).toEqual(["worker", "worker"]);
    });

    it("asks for none of the rest once the pool is full of the show's changes", async () => {
        const t = setup(
            [
                ["near", 5],
                ["later", 60],
            ],
            1,
        );
        t.scheduler.step(0, false);
        await t.back("near");
        t.scheduler.step(0, false);
        expect(t.scheduler.stepRest(0)).toBe(false);
        expect(t.asked.map((a) => a.row)).toEqual(["near"]);
    });

    it("leaves a change that doesn't hold up to its swap", async () => {
        const t = setup(FIVE.slice(0, 1));
        t.scheduler.step(0, true);
        await t.back("a", false);
        expect(t.scheduler.step(0, true)).toBe(true);
        expect([...t.scheduler.failed]).toEqual(["a"]);
        expect(t.inPool.size).toBe(0);
        t.scheduler.step(0, true);
        expect(t.asked).toHaveLength(1);
    });

    it("builds on the render thread once the worker refuses", async () => {
        const warn = vi.spyOn(console, "warn").mockReturnValue();
        const t = setup(FIVE);
        t.scheduler.step(0, true);
        for (const a of t.asked) a.refuse();
        await vi.waitFor(() => expect(t.onBack).toHaveBeenCalledTimes(3));
        while (t.scheduler.step(0, true));
        expect([...t.inPool.values()]).toEqual(Array(5).fill("here"));
        expect(t.scheduler.failed.size).toBe(0);
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });

    it("asks for nothing that has no room", async () => {
        const t = setup(FIVE, 1);
        t.scheduler.step(0, true);
        await t.back("a");
        t.scheduler.step(0, true);
        const before = t.asked.length;
        // the rest are further than the one in the pool
        expect(t.scheduler.step(0, true)).toBe(false);
        expect(t.asked).toHaveLength(before);
        expect(t.scheduler.progress(0, true).noRoom).toBe(1);
    });

    it("drops what comes back after it was cleared", async () => {
        const t = setup(FIVE);
        t.scheduler.step(0, true);
        t.builder.clear();
        await t.back("a");
        expect(t.onBack).not.toHaveBeenCalled();
        expect(t.adopt).not.toHaveBeenCalled();
        // and it can go on: a view opened again asks again
        t.scheduler.step(0, true);
        expect(t.asked.map((a) => a.row)).toEqual([
            "a",
            "b",
            "c",
            "a",
            "b",
            "c",
        ]);
    });

    it("never asks the worker for an export's frames", () => {
        const t = setup(FIVE);
        expect(t.scheduler.ensure(0, 20, 0)).toEqual({ left: 0, noRoom: [] });
        expect(t.asked).toHaveLength(0);
        expect([...t.inPool.values()]).toEqual(Array(5).fill("here"));
    });
});
