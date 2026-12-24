import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type Beat from "@/global/classes/Beat";
import type Page from "@/global/classes/Page";
import { Timeline } from "../Timeline";
import type { TimelinePageFlagMove } from "../TimelineViewModel";

/**
 * Page flags dropped, stepped and undone faster than they save, with playback hiding the grips in
 * between. The show here saves in order, one edit at a time, as the app's edit lock does, but each
 * save and each read of the pages takes a random time. Whatever the timing, the flags must end as
 * if every move had waited for the one before it, with a message for each refused one.
 */

afterEach(cleanup);

/** A seeded random number in [0, 1) (mulberry32) */
const seededRandom = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const COUNT = 48;
const PX = 10;
const BEATS = Array.from({ length: COUNT + 1 }, (_, index) => ({
    id: index + 1,
    position: index,
    duration: index === 0 ? 0 : 0.5,
    includeInMeasure: true,
    notes: null,
    index,
    timestamp: index === 0 ? 0 : (index - 1) * 0.5,
})) as Beat[];

/** The flags of pages 2 to 4, in spec beats */
type Flags = readonly number[];
const START: Flags = [9, 21, 33];

const pagesAt = (flags: Flags): Page[] =>
    [0, 1, ...flags].slice(0, -1).map((start, i) => {
        const end = i === 0 ? 1 : flags[i - 1]!;
        return {
            id: i + 1,
            name: String(i),
            counts: i === 0 ? 0 : end - start,
            notes: null,
            order: i,
            nextPageId: i < flags.length ? i + 2 : null,
            previousPageId: i === 0 ? null : i,
            isSubset: false,
            duration: (end - start) * 0.5,
            beats: BEATS.slice(start, end),
            measures: null,
            measureBeatToStartOn: null,
            measureBeatToEndOn: null,
            timestamp: BEATS[start]!.timestamp,
        } as unknown as Page;
    });

const room = (flags: Flags, i: number) => ({
    min: (i === 0 ? 1 : flags[i - 1]!) + 1,
    max: i === flags.length - 1 ? COUNT : flags[i + 1]! - 1,
});

type Move =
    | { kind: "drop"; pageId: number; beat: number }
    | { kind: "step"; pageId: number; by: number }
    | { kind: "undo" };

/** What the app's writes do with one move: the show after it, and whether it was refused */
class Show {
    flags = START;
    refused: number[] = [];
    private earlier: Flags[] = [];
    constructor(private readonly forbidden: ReadonlySet<number>) {}

    apply(move: Move) {
        if (move.kind === "undo") {
            this.flags = this.earlier.pop() ?? this.flags;
            return;
        }
        const i = move.pageId - 2;
        const { min, max } = room(this.flags, i);
        let beat = move.kind === "drop" ? move.beat : this.flags[i]! + move.by;
        if (move.kind === "step")
            while (this.forbidden.has(beat)) beat += move.by;
        if (beat === this.flags[i]) return;
        if (beat < min || beat > max || this.forbidden.has(beat)) {
            // A step at its limit does nothing; a drop says why
            if (move.kind === "drop") this.refused.push(beat);
            return;
        }
        this.earlier.push(this.flags);
        this.flags = this.flags.map((f, at) => (at === i ? beat : f));
    }
}

const grip = (pageId: number) =>
    screen
        .queryAllByTestId("timeline-page-flag-grip")
        .find((g) => g.getAttribute("data-page-id") === String(pageId));
const pointer = (pageId: number, type: string, clientX: number) =>
    fireEvent(
        grip(pageId)!,
        // Alt: whole beats only, no snapping
        new MouseEvent(type, {
            bubbles: true,
            button: 0,
            clientX,
            altKey: true,
        }),
    );
/** Where a flag is drawn, in spec beats */
const drawn = (pageId: number) => parseFloat(grip(pageId)!.style.left) / PX + 1;

// eslint-disable-next-line max-lines-per-function
const run = async (seed: number) => {
    const random = seededRandom(seed);
    const int = (n: number) => Math.floor(random() * n);
    const forbidden = new Set([int(COUNT), int(COUNT)]);
    for (const flag of START) forbidden.delete(flag);
    const stored = new Show(forbidden);
    const asked = new Show(forbidden);
    const log: string[] = [];

    // The edit lock: one job at a time, in order. Then the pages are read again
    let lock: { left: number; done: () => void }[] = [];
    let reads: { left: number; done: () => void }[] = [];
    const inLock = <T,>(job: () => T) =>
        new Promise<T>((resolve) =>
            lock.push({ left: int(4), done: () => resolve(job()) }),
        );
    let shown = START;
    const save = async (move: Move) => {
        await inLock(() => stored.apply(move));
        await new Promise<void>((resolve) =>
            reads.push({
                left: int(3),
                done: () => {
                    shown = stored.flags;
                    resolve();
                },
            }),
        );
    };
    const lastDrop = new Map<number, number>();
    const pageFlagMove: TimelinePageFlagMove = {
        limits: (pageId) =>
            inLock(() => ({
                flag: stored.flags[Number(pageId) - 2]!,
                ...room(stored.flags, Number(pageId) - 2),
                minReason: "",
                maxReason: "",
                holes: [...forbidden].map((beat) => ({ beat, reason: "" })),
            })),
        commit: async (pageId, beat) => {
            await save({ kind: "drop", pageId: Number(pageId), beat });
            if (lastDrop.get(Number(pageId)) === beat)
                lastDrop.delete(Number(pageId));
        },
        step: async (pageId, by) =>
            await save({ kind: "step", pageId: Number(pageId), by }),
    };
    let isPlaying = false;
    const draw = () => (
        <Timeline
            mode="expanded"
            beats={BEATS}
            pages={pagesAt(shown)}
            measures={[]}
            timelines={[]}
            showTransport={false}
            pixelsPerBeat={PX}
            playback={{ positionBeat: 47, isPlaying }}
            selection={null}
            onSelectionChange={() => {}}
            pageFlagMove={isPlaying ? undefined : pageFlagMove}
        />
    );
    const { rerender } = render(draw());
    /** The flags stay in order and every page keeps a count, whatever is still being saved */
    const expectOrder = () => {
        if (!grip(2)) return;
        const at = [1, ...[2, 3, 4].map(drawn)];
        for (let i = 1; i < at.length; i++)
            expect(at[i], `${log.join(", ")}: ${at}`).toBeGreaterThan(
                at[i - 1]!,
            );
        const readout = screen.queryByTestId("timeline-page-flag-readout");
        expect(readout?.textContent ?? "", log.join(", ")).not.toMatch(
            /→ (-|0)/,
        );
        // The boxes are drawn in the same order
        const lefts = ["1", "2", "3"].map((name) =>
            parseFloat(
                document.querySelector<HTMLElement>(
                    `button[aria-label="Page ${name}"]`,
                )!.style.left,
            ),
        );
        expect(lefts, log.join(", ")).toEqual([...lefts].sort((a, b) => a - b));
    };
    const tick = async () => {
        await act(async () => {
            if (lock[0] && lock[0].left-- <= 0) lock.shift()!.done();
        });
        await act(async () => {
            if (reads[0] && reads[0].left-- <= 0) reads.shift()!.done();
        });
        rerender(draw());
        expectOrder();
    };
    const ticks = async (n: number) => {
        for (let i = 0; i < n; i++) await tick();
    };

    for (let i = 0; i < 14; i++) {
        const pageId = 2 + int(3);
        const what = random();
        if (isPlaying || what < 0.1) {
            isPlaying = !isPlaying;
            log.push(isPlaying ? "play" : "stop");
            rerender(draw());
        } else if (what < 0.3) {
            const by = random() < 0.5 ? -1 : 1;
            asked.apply({ kind: "step", pageId, by });
            lastDrop.delete(pageId);
            log.push(`step ${pageId} ${by}`);
            fireEvent.keyDown(grip(pageId)!, {
                key: by < 0 ? "ArrowLeft" : "ArrowRight",
            });
        } else if (what < 0.4) {
            asked.apply({ kind: "undo" });
            lastDrop.clear();
            log.push("undo");
            void save({ kind: "undo" });
        } else {
            const from = (drawn(pageId) - 1) * PX;
            // Often back to where it's stored, the drop that is easiest to lose
            const to =
                random() < 0.3
                    ? (stored.flags[pageId - 2]! - 1) * PX
                    : from + (int(13) - 6) * PX;
            pointer(pageId, "pointerdown", from);
            await ticks(int(3));
            pointer(pageId, "pointermove", from + 2 * PX);
            pointer(pageId, "pointermove", to);
            expectOrder();
            await ticks(int(3));
            const beat = drawn(pageId);
            pointer(pageId, "pointerup", to);
            log.push(`drop ${pageId} ${beat}`);
            asked.apply({ kind: "drop", pageId, beat });
            lastDrop.set(pageId, beat);
            if (grip(pageId))
                for (const [id, at] of lastDrop) {
                    // A step or an undo since may have left no room for it
                    const { min, max } = room([2, 3, 4].map(drawn), id - 2);
                    if (at >= min && at <= max)
                        expect(drawn(id), `${log.join(", ")}: page ${id}`).toBe(
                            at,
                        );
                }
        }
        if (random() < 0.5) await ticks(int(6));
    }
    isPlaying = false;
    while (lock.length + reads.length > 0) await tick();
    await tick();
    expect(
        {
            flags: stored.flags,
            refused: stored.refused,
            drawn: [2, 3, 4].map(drawn),
        },
        log.join(", "),
    ).toEqual({
        flags: asked.flags,
        refused: asked.refused,
        drawn: asked.flags,
    });
    cleanup();
};

const seeds = Number(process.env.FLAG_MOVE_SEEDS ?? 60);

it(
    "flags end where asked, in order, however long each save takes",
    async () => {
        const failed: string[] = [];
        for (let seed = 1; seed <= seeds; seed++)
            try {
                await run(seed);
            } catch (error) {
                failed.push(`seed ${seed}: ${(error as Error).message}`);
                cleanup();
            }
        expect(failed.length, failed.slice(0, 3).join("\n\n")).toBe(0);
    },
    60_000 + seeds * 500,
);
