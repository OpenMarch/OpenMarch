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
import { pageFlagCanLandOn } from "@/db-functions/pageFlags";
import type { GridPage } from "@/db-functions/timelineRipple";
import { Timeline } from "../Timeline";
import type { TimelinePageFlagMove } from "../TimelineViewModel";

/**
 * Page flags dropped, stepped and undone faster than they save, with pages deleted and added and
 * playback hiding the grips in between. The show here saves in order, one edit at a time, as the
 * app's edit lock does, but each save and each read of the pages takes a random time. After every
 * step the timeline must draw the pages it has with the moves still to come applied in order, by
 * the write's own rules (`pageFlagCanLandOn`), and end as if every edit had waited for the one
 * before it, with a message for each refused one.
 */

afterEach(cleanup);

/** A seeded random number in [0, 1) (mulberry32) */
const seededRandom = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const COUNT = 80;
/** The last flag's furthest beat: the end of the counts */
const END = COUNT + 1;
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

/** A page with its counts, in spec beats: its flag is at `end` */
type ShowPage = GridPage;
const HOME: ShowPage = { id: 1, start: 0, end: 1 };
const START: readonly ShowPage[] = [
    HOME,
    ...[9, 21, 33, 41, 53, 61, 77].map((end, i, ends) => ({
        id: i + 2,
        start: i === 0 ? 1 : ends[i - 1]!,
        end,
    })),
];

const pagesAt = (pages: readonly ShowPage[]): Page[] =>
    pages.map(
        ({ id, start, end }, i) =>
            ({
                id,
                name: String(i),
                counts: i === 0 ? 0 : end - start,
                notes: null,
                order: i,
                nextPageId: pages[i + 1]?.id ?? null,
                previousPageId: pages[i - 1]?.id ?? null,
                isSubset: false,
                duration: (end - start) * 0.5,
                beats: BEATS.slice(start, end),
                measures: null,
                measureBeatToStartOn: null,
                measureBeatToEndOn: null,
                timestamp: BEATS[start]!.timestamp,
            }) as unknown as Page,
    );

type Edit =
    | { kind: "drop"; pageId: number; beat: number }
    | { kind: "step"; pageId: number; by: number }
    | { kind: "delete"; pageId: number }
    | { kind: "add"; beat: number; id: number }
    | { kind: "undo" };

const NO_ROWS = { timelines: [], transitions: [], assignments: [] };
const BEAT_IDS = BEATS.map((beat) => beat.id);

/** `pages` with page `pageId`'s flag on `beat`, or null where the app's write would refuse it */
const moved = (
    pages: readonly ShowPage[],
    pageId: number,
    beat: number,
): readonly ShowPage[] | null => {
    const at = pages.findIndex((page) => page.id === pageId);
    const grid = { beatIds: BEAT_IDS, pages: [...pages] };
    if (at < 0 || !pageFlagCanLandOn(grid, NO_ROWS, at, beat)) return null;
    return pages.map((page, i) =>
        i === at
            ? { ...page, end: beat }
            : i === at + 1
              ? { ...page, start: beat }
              : page,
    );
};

/** What the app's writes do with one edit: the show after it, and whether it was refused */
class Show {
    refused: string[] = [];
    constructor(
        private readonly forbidden: ReadonlySet<number>,
        public pages = START,
        private earlier: (readonly ShowPage[])[] = [],
    ) {}
    copy = () => new Show(this.forbidden, this.pages, [...this.earlier]);

    apply(edit: Edit) {
        const { pages } = this;
        const write = (after: readonly ShowPage[]) => {
            this.earlier.push(pages);
            this.pages = after;
        };
        if (edit.kind === "undo") {
            this.pages = this.earlier.pop() ?? pages;
        } else if (edit.kind === "delete") {
            const at = pages.findIndex((page) => page.id === edit.pageId);
            if (at < 2 || at === pages.length - 1) return;
            // The page before takes its counts
            write(
                pages.flatMap((page, i) =>
                    i === at
                        ? []
                        : i === at - 1
                          ? { ...page, end: pages[at]!.end }
                          : page,
                ),
            );
        } else if (edit.kind === "add") {
            // A new flag inside a page: the new page starts at it, so the old one ends there
            write(
                pages.flatMap((page) =>
                    page.start < edit.beat && edit.beat < page.end
                        ? [
                              { ...page, end: edit.beat },
                              { id: edit.id, start: edit.beat, end: page.end },
                          ]
                        : page,
                ),
            );
        } else {
            const page = pages.find((p) => p.id === edit.pageId);
            let beat = edit.kind === "drop" ? edit.beat : 0;
            if (edit.kind === "step") {
                beat = (page?.end ?? 0) + edit.by;
                while (this.forbidden.has(beat)) beat += edit.by;
            }
            if (beat === page?.end) return;
            const after =
                beat <= END && !this.forbidden.has(beat)
                    ? moved(pages, edit.pageId, beat)
                    : null;
            if (after) write(after);
            // A step at its limit does nothing; a drop says why
            else if (edit.kind === "drop")
                this.refused.push(`${edit.pageId} to ${edit.beat}`);
        }
    }
}

const grips = () => screen.queryAllByTestId("timeline-page-flag-grip");
const grip = (pageId: number) =>
    grips().find((g) => g.getAttribute("data-page-id") === String(pageId));
const pointer = (pageId: number, type: string, clientX: number) => {
    const target = grip(pageId);
    if (!target) return false;
    fireEvent(
        target,
        // Alt: whole beats only, no snapping
        new MouseEvent(type, {
            bubbles: true,
            button: 0,
            clientX,
            altKey: true,
        }),
    );
    return true;
};
/** Where a flag is drawn, in spec beats */
const drawn = (pageId: number) => parseFloat(grip(pageId)!.style.left) / PX + 1;
const drawnFlags = () =>
    grips().map((g) => {
        const id = Number(g.getAttribute("data-page-id"));
        return [id, drawn(id)];
    });
const flagsOf = (pages: readonly ShowPage[]) =>
    pages.slice(1).map((page) => [page.id, page.end]);
/** The page boxes as drawn: name, first count and end, in spec beats */
const drawnBoxes = (n: number) =>
    Array.from({ length: n }, (_, i) => {
        const { left, width } = document.querySelector<HTMLElement>(
            `button[aria-label="Page ${i + 1}"]`,
        )!.style;
        const start = (parseFloat(left) - 40) / PX + 1;
        return [start, start + parseFloat(width) / PX];
    });

// eslint-disable-next-line max-lines-per-function
const run = async (seed: number) => {
    const random = seededRandom(seed);
    const int = (n: number) => Math.floor(random() * n);
    const forbidden = new Set([int(COUNT), int(COUNT)]);
    for (const page of START) forbidden.delete(page.end);
    const stored = new Show(forbidden);
    const asked = new Show(forbidden);
    const log: string[] = [];

    // The edit lock: one job at a time, in order. Each edit's pages are read as it leaves them,
    // and reach the timeline later, in order too
    let lock: { left: number; done: () => void; edit?: Edit }[] = [];
    let reads: { left: number; done: () => void; edit: Edit }[] = [];
    let shown = START;
    /** Flag moves the timeline knows the landing of and `shown` doesn't have, in order */
    let pending: { pageId: number; beat: number | null }[] = [];
    let rerenderShown = () => {};
    const save = (edit: Edit, landed?: (beat: number) => void) => {
        const move =
            edit.kind === "drop" || edit.kind === "step"
                ? {
                      pageId: edit.pageId,
                      beat: edit.kind === "drop" ? edit.beat : null,
                  }
                : null;
        if (move) pending.push(move);
        return new Promise<void>((resolve) =>
            lock.push({
                left: int(4),
                edit,
                done: () => {
                    const refused = stored.refused.length;
                    stored.apply(edit);
                    const { pages } = stored;
                    const finish = () => {
                        pending = pending.filter((m) => m !== move);
                        resolve();
                    };
                    // Refused: nothing to read
                    if (stored.refused.length > refused) return finish();
                    const at = pages.find((p) => p.id === move?.pageId)?.end;
                    if (move && at !== undefined) {
                        move.beat = at;
                        landed?.(at);
                    }
                    reads.push({
                        left: int(3),
                        edit,
                        done: () => {
                            shown = pages;
                            rerenderShown();
                            finish();
                        },
                    });
                },
            }),
        );
    };
    const send = (edit: Edit, landed?: (beat: number) => void) => {
        asked.apply(edit);
        return save(edit, landed);
    };
    const pageFlagMove: TimelinePageFlagMove = {
        limits: (pageId) =>
            new Promise((resolve) =>
                lock.push({
                    left: int(4),
                    done: () => {
                        const { pages } = stored;
                        const at = pages.findIndex((p) => p.id === pageId);
                        if (at < 0) return resolve(null);
                        const next = pages[at + 1];
                        resolve({
                            flag: pages[at]!.end,
                            min: pages[at]!.start + 1,
                            max: next ? next.end - 1 : END,
                            minReason: "",
                            maxReason: "",
                            holes: [...forbidden].map((beat) => ({
                                beat,
                                reason: "",
                            })),
                        });
                    },
                }),
            ),
        commit: (pageId, beat) =>
            send({ kind: "drop", pageId: Number(pageId), beat }),
        step: (pageId, by, landed) =>
            send({ kind: "step", pageId: Number(pageId), by }, landed),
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
            playback={{ positionBeat: 79, isPlaying }}
            selection={null}
            onSelectionChange={() => {}}
            pageFlagMove={isPlaying ? undefined : pageFlagMove}
        />
    );
    const { rerender } = render(draw());
    rerenderShown = () => rerender(draw());
    let dragging = false;
    const expectDrawn = () => {
        const where = log.join(", ");
        // The pages as they are now, with the moves they don't have yet applied in order
        const expected = pending.reduce(
            (pages, { pageId, beat }) =>
                (beat === null ? null : moved(pages, pageId, beat)) ?? pages,
            shown,
        );
        const boxes = drawnBoxes(expected.length - 1);
        for (const [i, [start, end]] of boxes.entries()) {
            expect(end, where).toBeGreaterThan(start!);
            if (i > 0) expect(start, where).toBe(boxes[i - 1]![1]);
        }
        const readout = screen.queryByTestId("timeline-page-flag-readout");
        expect(readout?.textContent ?? "", where).not.toMatch(/→ (-|0)/);
        if (dragging) return;
        expect(boxes, where).toEqual(
            expected.slice(1).map((page) => [page.start, page.end]),
        );
        if (!isPlaying) expect(drawnFlags(), where).toEqual(flagsOf(expected));
        // With only drops to come, that is exactly where the queue ends
        const waiting = lock.flatMap(({ edit }) => edit ?? []);
        const drop = (edit: Edit) => edit.kind === "drop";
        if (
            waiting.every(
                (edit) => edit.kind === "drop" && !forbidden.has(edit.beat),
            ) &&
            reads.every(({ edit }) => drop(edit) || edit.kind === "step")
        ) {
            const end = stored.copy();
            for (const edit of waiting) end.apply(edit);
            expect(boxes, `${where}: the queue's end`).toEqual(
                end.pages.slice(1).map((page) => [page.start, page.end]),
            );
        }
    };
    const tick = async () => {
        await act(async () => {
            if (lock[0] && lock[0].left-- <= 0) lock.shift()!.done();
        });
        expectDrawn();
        await act(async () => {
            if (reads[0] && reads[0].left-- <= 0) reads.shift()!.done();
        });
        expectDrawn();
    };
    const ticks = async (n: number) => {
        for (let i = 0; i < n; i++) await tick();
    };
    const dropFlag = async (pageId: number) => {
        const from = (drawn(pageId) - 1) * PX;
        const kept = stored.pages.find((page) => page.id === pageId)?.end;
        // Often back to where it's stored, the drop that is easiest to lose
        const to =
            random() < 0.3 && kept !== undefined
                ? (kept - 1) * PX
                : from + (int(21) - 10) * PX;
        dragging = true;
        // Nothing is dropped when the page is deleted under the drag
        pointer(pageId, "pointerdown", from);
        if (random() < 0.4) await ticks(int(3));
        pointer(pageId, "pointermove", from + 2 * PX);
        pointer(pageId, "pointermove", to);
        expectDrawn();
        if (random() < 0.4) await ticks(int(3));
        const beat = grip(pageId) && drawn(pageId);
        log.push(`drop ${pageId} ${beat}`);
        const sent = pending.length;
        pointer(pageId, "pointerup", to);
        dragging = false;
        // What was drawn is what was sent
        if (pending.length > sent) expect(pending.at(-1)!.beat).toBe(beat);
    };

    let nextId = 100;
    for (let i = 0; i < 18; i++) {
        const flags = shown.slice(1).map((page) => page.id);
        const pageId = flags[int(flags.length)]!;
        const what = random();
        if (isPlaying || what < 0.06) {
            isPlaying = !isPlaying;
            log.push(isPlaying ? "play" : "stop");
            rerender(draw());
        } else if (what < 0.2) {
            const by = random() < 0.5 ? -1 : 1;
            log.push(`step ${pageId} ${by}`);
            fireEvent.keyDown(grip(pageId)!, {
                key: by < 0 ? "ArrowLeft" : "ArrowRight",
            });
        } else if (what < 0.26) {
            log.push("undo");
            void send({ kind: "undo" });
        } else if (what < 0.34) {
            log.push(`delete ${pageId}`);
            void send({ kind: "delete", pageId });
        } else if (what < 0.4) {
            const beat = 2 + int(COUNT - 4);
            log.push(`add at ${beat}`);
            void send({ kind: "add", beat, id: nextId++ });
        } else if (what < 0.55) {
            // Up to five flags beside each other, dropped before any is saved
            const run = flags.slice(int(flags.length)).slice(0, 5);
            if (random() < 0.5) run.reverse();
            for (const id of [...run, ...run.slice(int(3))]) {
                if (grip(id)) await dropFlag(id);
                expectDrawn();
            }
        } else await dropFlag(pageId);
        await act(async () => {});
        expectDrawn();
        if (random() < 0.5) await ticks(int(6));
    }
    isPlaying = false;
    rerender(draw());
    while (lock.length + reads.length > 0) await tick();
    await tick();
    expect(
        { refused: stored.refused, drawn: drawnFlags() },
        log.join(", "),
    ).toEqual({ refused: asked.refused, drawn: flagsOf(asked.pages) });
    cleanup();
};

const seeds = Number(process.env.FLAG_MOVE_SEEDS ?? 40);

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
    60_000 + seeds * 3_000,
);
