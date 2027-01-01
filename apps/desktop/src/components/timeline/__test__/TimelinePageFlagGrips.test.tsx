import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Beat from "@/global/classes/Beat";
import type Page from "@/global/classes/Page";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { Timeline } from "../Timeline";
import { pagesWithFlagMoves } from "../TimelinePageFlagGrips";
import type { TimelinePageFlagLimits } from "../TimelineViewModel";
import { describePageFlagBlock } from "../TimelineModePanel";

/**
 * Page flag grips (docs/timeline/research/move-page-flag). The show: home, then pages "1" over
 * spec beats [1, 9) and "2" over [9, 17), so their flags are at spec beats 9 and 17. The timeline
 * hides the zero-length beat 0, so they're drawn at view beats 8 and 16, 10px a beat here
 * (jsdom puts the surface at x = 0).
 */

afterEach(cleanup);
beforeEach(() => useTimelineSelectionStore.getState().reset());

const appBeats = (count: number): Beat[] =>
    Array.from({ length: count + 1 }, (_, index) => ({
        id: index + 1,
        position: index,
        duration: index === 0 ? 0 : 0.5,
        includeInMeasure: true,
        notes: null,
        index,
        timestamp: index === 0 ? 0 : (index - 1) * 0.5,
    }));

const BEATS = appBeats(24);

const page = (id: number, name: string, beats: Beat[]): Page =>
    ({
        id,
        name,
        counts: id === 1 ? 0 : beats.length,
        notes: null,
        order: id - 1,
        nextPageId: id < 3 ? id + 1 : null,
        previousPageId: id === 1 ? null : id - 1,
        isSubset: false,
        duration: beats.length * 0.5,
        beats,
        measures: null,
        measureBeatToStartOn: null,
        measureBeatToEndOn: null,
        timestamp: beats[0]!.timestamp,
    }) as unknown as Page;
const PAGES = [
    page(1, "0", [BEATS[0]!]),
    page(2, "1", BEATS.slice(1, 9)),
    page(3, "2", BEATS.slice(9, 17)),
];

/** Page "1"'s flag (id 2), in spec beats: the neighbors' limits unless given others */
const LIMITS: TimelinePageFlagLimits = {
    flag: 9,
    min: 2,
    max: 16,
    minReason: "Page 0's flag",
    maxReason: "Page 2's flag",
};

const show = ({
    limits = LIMITS,
    isPlaying = false,
    withMove = true,
}: {
    limits?: TimelinePageFlagLimits;
    isPlaying?: boolean;
    withMove?: boolean;
} = {}) => {
    const commit = vi.fn();
    const step = vi.fn();
    const onSelectionChange = vi.fn();
    const limitsOf = vi.fn(async () => limits);
    render(
        <Timeline
            mode="expanded"
            beats={BEATS}
            pages={PAGES}
            measures={[]}
            timelines={[]}
            showTransport={false}
            pixelsPerBeat={10}
            playback={{ positionBeat: 3, isPlaying }}
            selection={null}
            onSelectionChange={onSelectionChange}
            pageFlagMove={
                withMove ? { limits: limitsOf, commit, step } : undefined
            }
        />,
    );
    return { commit, step, onSelectionChange, limitsOf };
};

const grips = () => screen.queryAllByTestId("timeline-page-flag-grip");
const grip = (pageId: number) =>
    grips().find((g) => g.getAttribute("data-page-id") === String(pageId))!;

const pointer = (
    target: Element,
    type: string,
    clientX: number,
    altKey = false,
) =>
    fireEvent(
        target,
        new MouseEvent(type, { bubbles: true, button: 0, clientX, altKey }),
    );

/** Lets the limits promise answer */
const settle = () => act(async () => {});

const readout = () => screen.queryByTestId("timeline-page-flag-readout");

describe("page flags dropped again before the last drop is saved", () => {
    /** Pages 1 and 2 with page 1's flag at spec beat `flag` */
    const pagesAt = (flag: number) => [
        PAGES[0]!,
        page(2, "1", BEATS.slice(1, flag)),
        page(3, "2", BEATS.slice(flag, 17)),
    ];
    /** A timeline whose drops are saved, or refused, when the test says */
    const showSaving = () => {
        const saves: (() => void)[] = [];
        const commit = vi.fn(
            () => new Promise<void>((resolve) => saves.push(resolve)),
        );
        const step = vi.fn((..._: unknown[]) => new Promise<void>(() => {}));
        const draw = (at: number | Page[], isPlaying = false) => (
            <Timeline
                mode="expanded"
                beats={BEATS}
                pages={typeof at === "number" ? pagesAt(at) : at}
                measures={[]}
                timelines={[]}
                showTransport={false}
                pixelsPerBeat={10}
                playback={{ positionBeat: 3, isPlaying }}
                selection={null}
                onSelectionChange={vi.fn()}
                // Asked behind the drops before it, so a quick drop never hears back
                pageFlagMove={{
                    limits: () => new Promise(() => {}),
                    commit,
                    step,
                }}
            />
        );
        const { rerender } = render(draw(9));
        return {
            commit,
            step,
            play: (isPlaying = true) => rerender(draw(9, isPlaying)),
            /** Another edit's pages arrive */
            showPages: (pages: Page[]) => rerender(draw(pages)),
            /** Drop `n` finishes, with the flag at `flag` */
            finish: async (n: number, flag: number) => {
                rerender(draw(flag));
                await act(async () => saves[n]!());
            },
        };
    };
    const drag = (pageId: number, from: number, to: number) => {
        pointer(grip(pageId), "pointerdown", from);
        pointer(grip(pageId), "pointermove", to);
        pointer(grip(pageId), "pointerup", to);
    };

    it("puts a flag back where it was before the last drop", async () => {
        const { commit, finish } = showSaving();
        drag(2, 80, 100);
        expect(grip(2).style.left).toBe("100px");
        drag(2, 100, 80);
        expect(commit.mock.calls).toEqual([
            [2, 11],
            [2, 9],
        ]);
        expect(grip(2).style.left).toBe("80px");
        // The first drop's pages arriving don't draw it back either
        await finish(0, 11);
        expect(grip(2).style.left).toBe("80px");
        await finish(1, 9);
        expect(grip(2).style.left).toBe("80px");
    });

    it("keeps the latest drop drawn while an earlier one finishes", async () => {
        const { commit, finish } = showSaving();
        drag(2, 80, 100);
        drag(2, 100, 120);
        await finish(0, 11);
        expect(grip(2).style.left).toBe("120px");
        drag(2, 120, 140);
        expect(commit.mock.calls).toEqual([
            [2, 11],
            [2, 13],
            [2, 15],
        ]);
        await finish(1, 13);
        await finish(2, 15);
        expect(grip(2).style.left).toBe("140px");
    });

    it("writes nothing for a flag put back where it was picked up while a move is saved", async () => {
        const { commit, finish } = showSaving();
        drag(2, 80, 100);
        drag(2, 100, 100);
        pointer(grip(2), "pointerdown", 100);
        pointer(grip(2), "pointermove", 90);
        pointer(grip(2), "pointermove", 100);
        pointer(grip(2), "pointerup", 100);
        // The same with the move over before it's put back
        pointer(grip(2), "pointerdown", 100);
        await finish(0, 9);
        pointer(grip(2), "pointermove", 90);
        pointer(grip(2), "pointermove", 100);
        pointer(grip(2), "pointerup", 100);
        expect(commit.mock.calls).toEqual([[2, 11]]);
    });

    it("lets a flag use the room the last drop made", () => {
        const { commit } = showSaving();
        // Page 2's flag goes from 17 to 21, then page 1's to 19
        drag(3, 160, 200);
        drag(2, 80, 180);
        expect(commit.mock.calls).toEqual([
            [3, 21],
            [2, 19],
        ]);
    });

    it("sends a step and a drop at once, so starting playback loses neither", () => {
        const { commit, step, play } = showSaving();
        fireEvent.keyDown(grip(2), { key: "ArrowRight" });
        drag(2, 80, 120);
        play();
        expect(step.mock.calls).toEqual([[2, 1, expect.any(Function)]]);
        expect(commit.mock.calls).toEqual([[2, 13]]);
        play(false);
        expect(grip(2).style.left).toBe("120px");
    });

    it("draws every flag where it was let go, not only the last", async () => {
        const { commit, finish } = showSaving();
        drag(3, 160, 200);
        drag(2, 80, 100);
        expect(grip(3).style.left).toBe("200px");
        expect(grip(2).style.left).toBe("100px");
        // Back where it's stored: a drop like any other
        drag(3, 200, 160);
        expect(grip(3).style.left).toBe("160px");
        expect(commit.mock.calls).toEqual([
            [3, 21],
            [2, 11],
            [3, 17],
        ]);
        await finish(0, 9);
        expect(grip(3).style.left).toBe("160px");
        expect(grip(2).style.left).toBe("100px");
    });

    it("counts pages with the drops being saved while a flag is dragged into their room", () => {
        showSaving();
        drag(3, 160, 200);
        pointer(grip(2), "pointerdown", 80);
        pointer(grip(2), "pointermove", 180);
        expect(readout()!.textContent).toContain("Page 1: 8 → 18 counts");
        expect(readout()!.textContent).toContain("Page 2: 12 → 2 counts");
        const box = screen.getByRole("button", { name: "Page 2" });
        // 180px, after home's 40px box
        expect([box.style.left, box.style.width]).toEqual(["220px", "20px"]);
    });

    it("lands where it's drawn when the drop that made room is refused", async () => {
        const { commit, finish } = showSaving();
        drag(3, 160, 200);
        pointer(grip(2), "pointerdown", 80);
        pointer(grip(2), "pointermove", 180);
        await finish(0, 9);
        expect(grip(2).style.left).toBe("150px");
        pointer(grip(2), "pointerup", 180);
        expect(commit).toHaveBeenLastCalledWith(2, 16);
        expect(grip(2).style.left).toBe("150px");
    });

    it("a drop that finishes after playback leaves the next drag drawn", async () => {
        const { play, finish } = showSaving();
        drag(2, 80, 100);
        play();
        play(false);
        pointer(grip(3), "pointerdown", 160);
        pointer(grip(3), "pointermove", 190);
        await finish(0, 11);
        expect(grip(2).style.left).toBe("100px");
        expect(grip(3).style.left).toBe("190px");
        expect(readout()!.textContent).toContain("Page 2: 6 → 9 counts");
        pointer(grip(3), "pointerup", 190);
    });

    it("keeps to the neighbors of its own page when a page is added before it", () => {
        const { commit, showPages } = showSaving();
        pointer(grip(3), "pointerdown", 160);
        pointer(grip(3), "pointermove", 180);
        // A flag at beat 5 splits page 1, so page 3 is one further along
        showPages([
            PAGES[0]!,
            page(2, "1", BEATS.slice(1, 5)),
            page(9, "2", BEATS.slice(5, 9)),
            page(3, "3", BEATS.slice(9, 17)),
        ]);
        pointer(grip(3), "pointermove", 20);
        expect(grip(3).style.left).toBe("90px");
        expect(readout()!.textContent).toContain("Page 2's flag");
        pointer(grip(3), "pointerup", 20);
        expect(commit.mock.calls).toEqual([[3, 10]]);
    });

    it("ends a drag whose page is deleted, for good", () => {
        const { commit, step, showPages } = showSaving();
        const added = page(9, "2", BEATS.slice(9, 13));
        const before = [
            ...pagesAt(9).slice(0, 2),
            added,
            page(3, "3", BEATS.slice(13, 17)),
        ];
        showPages(before);
        pointer(grip(9), "pointerdown", 120);
        pointer(grip(9), "pointermove", 140);
        expect(grip(9).style.left).toBe("140px");
        showPages(pagesAt(9));
        expect(readout()).toBeNull();
        expect(screen.queryByTestId("timeline-page-flag-drag-line")).toBeNull();
        // Undo brings the page back where it was, and the grips take keys again
        showPages(before);
        expect(grip(9).style.left).toBe("120px");
        fireEvent.keyDown(grip(9), { key: "ArrowRight" });
        expect(step).toHaveBeenCalledTimes(1);
        expect(commit).not.toHaveBeenCalled();
    });

    it("draws a step once it has landed, and not before", async () => {
        const { step, finish } = showSaving();
        fireEvent.keyDown(grip(2), { key: "ArrowRight" });
        drag(3, 160, 180);
        expect(grip(2).style.left).toBe("80px");
        // Over a beat it can't land on
        const landed = step.mock.calls[0]![2] as (beat: number) => void;
        act(() => landed(11));
        expect(grip(2).style.left).toBe("100px");
        await finish(0, 11);
        expect(grip(2).style.left).toBe("100px");
    });

    it("Esc draws the flag where the last drop left it", async () => {
        const { commit, finish } = showSaving();
        drag(2, 80, 100);
        pointer(grip(2), "pointerdown", 100);
        pointer(grip(2), "pointermove", 130);
        fireEvent.keyDown(grip(2), { key: "Escape" });
        expect(grip(2).style.left).toBe("100px");
        expect(commit).toHaveBeenCalledTimes(1);
        await finish(0, 11);
        expect(grip(2).style.left).toBe("100px");
    });
});

describe("pagesWithFlagMoves", () => {
    /** Pages by id over `[start, end)` */
    const markers = (...pages: [id: number, start: number, end: number][]) => [
        { id: 1, label: "0", atBeat: 0, isInitial: true },
        ...pages.map(([id, atBeat, endBeat]) => ({
            id,
            label: String(id),
            atBeat,
            endBeat,
            isInitial: false,
        })),
    ];
    const pages = markers([2, 1, 9], [3, 9, 21], [4, 21, 37], [5, 37, 45]);
    const move = (pageId: number, beat: number) => ({ pageId, beat });

    it("leaves the other pages alone when the page is gone", () => {
        // Page 3 was deleted while its drop waited: page 2 took its counts
        const after = markers([2, 1, 21], [4, 21, 37], [5, 37, 45]);
        expect(pagesWithFlagMoves(after, [move(3, 17)])).toBe(after);
        expect(pagesWithFlagMoves(after, [move(3, 47)])).toBe(after);
    });

    it("applies the moves in the order they were made", () => {
        // Each makes room for the next, then the last two move once more
        const moves = [
            move(5, 51),
            move(4, 49),
            move(3, 47),
            move(4, 48),
            move(5, 50),
        ];
        expect(pagesWithFlagMoves(pages, moves)).toEqual(
            markers([2, 1, 9], [3, 9, 47], [4, 47, 48], [5, 48, 50]),
        );
    });

    it("doesn't draw a move the write would refuse", () => {
        // The drop that made the room was refused, so this one will be too
        expect(pagesWithFlagMoves(pages, [move(3, 40)])).toBe(pages);
        expect(pagesWithFlagMoves(pages, [move(3, 9)])).toBe(pages);
    });

    it("finds the neighbors in show order, whatever order the pages come in", () => {
        const [home, a, b, c, d] = pages;
        expect(
            pagesWithFlagMoves([d!, b!, home!, a!, c!], [move(3, 30)]),
        ).toEqual(expect.arrayContaining(markers([3, 9, 30], [4, 30, 37])));
    });
});

describe("page flag grips", () => {
    it("sit on every flag but home's, and only while flags can move", () => {
        show();
        expect(grips().map((g) => g.getAttribute("data-page-id"))).toEqual([
            "2",
            "3",
        ]);
        expect(grip(2).style.left).toBe("80px");
        expect(grip(3).style.left).toBe("160px");
        cleanup();
        show({ isPlaying: true });
        expect(grips()).toEqual([]);
        cleanup();
        show({ withMove: false });
        expect(grips()).toEqual([]);
    });

    it("drags a flag: the boxes and counts follow, and the release writes once, in spec beats", async () => {
        const { commit, limitsOf } = show();
        pointer(grip(2), "pointerdown", 80);
        await settle();
        expect(limitsOf).toHaveBeenCalledWith(2);
        pointer(grip(2), "pointermove", 112);
        expect(readout()!.textContent).toContain("Page 1: 8 → 11 counts");
        expect(readout()!.textContent).toContain("Page 2: 8 → 5 counts");
        expect(screen.getByRole("button", { name: "Page 1" }).style.width).toBe(
            "110px",
        );
        expect(commit).not.toHaveBeenCalled();
        pointer(grip(2), "pointerup", 112);
        expect(commit).toHaveBeenCalledTimes(1);
        // View beat 11 is spec beat 12
        expect(commit).toHaveBeenCalledWith(2, 12);
    });

    it("the grip is the page line through the page-box row only (owner)", async () => {
        const { commit } = show();
        // Under the 14px headroom strip, which the flags' tops have to themselves (UI-20)
        expect(grip(2).style.top).toBe("14px");
        expect(grip(2).style.height).toBe("28px");
        expect(screen.queryAllByTestId("timeline-page-flag-grip-rows")).toEqual(
            [],
        );
        pointer(grip(2), "pointerdown", 80);
        await settle();
        pointer(grip(2), "pointermove", 112);
        pointer(grip(2), "pointerup", 112);
        expect(commit).toHaveBeenCalledWith(2, 12);
    });

    it("stops where the limits say, and says why", async () => {
        const { commit } = show({
            limits: {
                ...LIMITS,
                min: 7,
                max: 12,
                maxReason: '"Breakaway" is in the way',
            },
        });
        pointer(grip(2), "pointerdown", 80);
        await settle();
        pointer(grip(2), "pointermove", 150);
        expect(readout()!.textContent).toContain('"Breakaway" is in the way');
        expect(
            screen.getByTestId("timeline-page-flag-drag-line").style.left,
        ).toBe("110px");
        pointer(grip(2), "pointerup", 150);
        expect(commit).toHaveBeenCalledWith(2, 12);
    });

    it("passes over a hole and lands just before it, saying why", async () => {
        const { commit } = show({
            limits: {
                ...LIMITS,
                holes: [
                    {
                        beat: 12,
                        reason: '"Breakaway" already has these counts',
                    },
                ],
            },
        });
        pointer(grip(2), "pointerdown", 80);
        await settle();
        // View 11 is spec 12, the hole: back to view 10 (spec 11)
        pointer(grip(2), "pointermove", 110);
        expect(readout()!.textContent).toContain("already has these counts");
        pointer(grip(2), "pointerup", 110);
        expect(commit).toHaveBeenLastCalledWith(2, 11);
        await settle();
        // Past it, it lands
        pointer(grip(2), "pointerdown", 80);
        await settle();
        pointer(grip(2), "pointermove", 120);
        pointer(grip(2), "pointerup", 120);
        expect(commit).toHaveBeenLastCalledWith(2, 13);
    });

    it("snaps to the playhead near it, and Alt turns that off", async () => {
        // The playhead is at spec beat 3, view beat 2
        const { commit } = show();
        pointer(grip(2), "pointerdown", 80);
        await settle();
        pointer(grip(2), "pointermove", 25);
        pointer(grip(2), "pointerup", 25);
        expect(commit).toHaveBeenLastCalledWith(2, 3);
        await settle();
        pointer(grip(2), "pointerdown", 80);
        await settle();
        pointer(grip(2), "pointermove", 25, true);
        // Alt: the nearest whole beat, 2.5 → 3 (view), spec 4
        pointer(grip(2), "pointerup", 25, true);
        expect(commit).toHaveBeenLastCalledWith(2, 4);
    });

    it("writes nothing for Esc, a lost capture, or a drag brought back", async () => {
        const { commit } = show();
        pointer(grip(2), "pointerdown", 80);
        await settle();
        pointer(grip(2), "pointermove", 112);
        fireEvent.keyDown(grip(2), { key: "Escape" });
        expect(readout()).toBeNull();
        pointer(grip(2), "pointerup", 112);

        pointer(grip(2), "pointerdown", 80);
        pointer(grip(2), "pointermove", 112);
        fireEvent(
            grip(2),
            new MouseEvent("lostpointercapture", { bubbles: true }),
        );
        pointer(grip(2), "pointerup", 112);

        pointer(grip(2), "pointerdown", 80);
        await settle();
        pointer(grip(2), "pointermove", 112);
        pointer(grip(2), "pointermove", 81);
        pointer(grip(2), "pointerup", 81);
        await settle();
        expect(commit).not.toHaveBeenCalled();
    });

    it("a press that doesn't move is a click on the box on that side", () => {
        const { commit, onSelectionChange } = show();
        const target = grip(2);
        target.getBoundingClientRect = () =>
            ({ left: 74, width: 12 }) as DOMRect;
        pointer(target, "pointerdown", 78);
        pointer(target, "pointerup", 78);
        expect(onSelectionChange).toHaveBeenLastCalledWith({
            kind: "range",
            range: { startBeatIndex: 1, endBeatIndex: 9 },
            via: "page",
        });
        pointer(target, "pointerdown", 82);
        pointer(target, "pointerup", 82);
        expect(onSelectionChange).toHaveBeenLastCalledWith({
            kind: "range",
            range: { startBeatIndex: 9, endBeatIndex: 17 },
            via: "page",
        });
        expect(commit).not.toHaveBeenCalled();
    });

    it("arrow keys step a focused flag one beat", () => {
        const { step, commit } = show();
        fireEvent.keyDown(grip(2), { key: "ArrowLeft" });
        fireEvent.keyDown(grip(2), { key: "ArrowRight" });
        expect(step.mock.calls).toEqual([
            [2, -1, expect.any(Function)],
            [2, 1, expect.any(Function)],
        ]);
        expect(commit).not.toHaveBeenCalled();
    });
});

describe("followPageFlagMove (case 14)", () => {
    const boxes = [
        { start: 1, end: 9 },
        { start: 9, end: 17 },
        { start: 17, end: 25 },
    ];
    beforeEach(() => useTimelineSelectionStore.getState().setPageBoxes(boxes));

    it("takes the playhead on the moved flag with it, so the page stays selected", () => {
        const store = useTimelineSelectionStore.getState();
        store.selectRange(9, 17);
        store.followPageFlagMove(17, 20);
        const s = useTimelineSelectionStore.getState();
        expect(s.selection).toEqual({ kind: "range", start: 9, end: 20 });
        expect(s.playheadBeat).toBe(20);
        expect(s.startBeat).toBe(9);
        expect(s.pageBoxes[1]).toEqual({ start: 9, end: 20 });
        expect(s.pageBoxes[2]).toEqual({ start: 20, end: 25 });
    });

    it("takes a start flag on it too, and leaves a playhead elsewhere", () => {
        const store = useTimelineSelectionStore.getState();
        store.selectRange(17, 25);
        store.followPageFlagMove(17, 14);
        const s = useTimelineSelectionStore.getState();
        expect(s.selection).toEqual({ kind: "range", start: 14, end: 25 });
        expect(s.playheadBeat).toBe(25);
    });
});

describe("describePageFlagBlock", () => {
    const pages = [
        { id: 1, name: "0", beats: [{ index: 0 }] },
        { id: 2, name: "1", beats: [1, 2, 3, 4].map((index) => ({ index })) },
        { id: 3, name: "2", beats: [5, 6, 7, 8].map((index) => ({ index })) },
    ];
    const tracks = [
        {
            linkId: 4,
            label: "Timeline 4",
            unnamed: true,
            startBeatIndex: 1,
            endBeatIndex: 5,
        },
        {
            linkId: 5,
            label: "Timeline 5",
            unnamed: true,
            startBeatIndex: 2,
            endBeatIndex: 7,
        },
        { linkId: 6, label: "Breakaway", startBeatIndex: 3, endBeatIndex: 7 },
    ];
    it("names the flag or the move", () => {
        expect(
            describePageFlagBlock({ kind: "flag", pageId: 3 }, pages, tracks),
        ).toBe("Page 2's flag");
        expect(
            describePageFlagBlock({ kind: "flag", pageId: 1 }, pages, tracks),
        ).toBe("Home");
        // The last flag past every move (endless counts): nothing to say
        expect(describePageFlagBlock({ kind: "open" }, pages, tracks)).toBe("");
        expect(
            describePageFlagBlock(
                {
                    kind: "move",
                    timelineId: 4,
                    reason: "inTheWay",
                    message: "E-A3 …",
                },
                pages,
                tracks,
            ),
        ).toBe("Page 1's move is in the way");
        expect(
            describePageFlagBlock(
                {
                    kind: "move",
                    timelineId: 6,
                    reason: "sharesRange",
                    message: "two moves would share beats [3, 7)",
                },
                pages,
                tracks,
            ),
        ).toBe('"Breakaway" already has these counts');
        expect(
            describePageFlagBlock(
                {
                    kind: "move",
                    timelineId: 5,
                    reason: "leftBehind",
                    message: "a move on the flag would be left behind",
                },
                pages,
                tracks,
            ),
        ).toBe("A move starts or ends on this flag");
    });
});

describe("page flag grips on a tablet (3.3)", () => {
    const finger = (target: Element, type: string, clientX: number) => {
        const event = new MouseEvent(type, {
            bubbles: true,
            button: 0,
            clientX,
        });
        Object.defineProperty(event, "pointerType", { value: "touch" });
        fireEvent(target, event);
    };

    it("a finger that grabbed a grip off its line keeps that offset", async () => {
        const { commit } = show();
        // 18px right of the line at 80px, then 32px further
        finger(grip(2), "pointerdown", 98);
        await settle();
        finger(grip(2), "pointermove", 130);
        finger(grip(2), "pointerup", 130);
        // The line moved 32px, to 112px (view beat 11, spec beat 12)
        expect(commit).toHaveBeenCalledWith(2, 12);
    });

    it("a mouse still drags the line to the pointer", async () => {
        const { commit } = show();
        pointer(grip(2), "pointerdown", 82);
        await settle();
        pointer(grip(2), "pointermove", 112);
        pointer(grip(2), "pointerup", 112);
        expect(commit).toHaveBeenCalledWith(2, 12);
    });

    it("the selected page's grips are marked selected, and a grip under the start flag has no hit area", () => {
        render(
            <Timeline
                mode="expanded"
                beats={BEATS}
                pages={PAGES}
                measures={[]}
                timelines={[]}
                showTransport={false}
                pixelsPerBeat={10}
                playback={{ positionBeat: 3, isPlaying: false }}
                selection={{
                    kind: "range",
                    range: { startBeatIndex: 9, endBeatIndex: 17 },
                }}
                onSelectionChange={() => {}}
                pageFlagMove={{
                    limits: async () => LIMITS,
                    commit: vi.fn(),
                    step: vi.fn(),
                }}
            />,
        );
        const hits = grips().map((g) =>
            g
                .querySelector("[data-touch-hit]")
                ?.hasAttribute("data-touch-selected"),
        );
        // Page 2 (spec beats 9–17) is selected: its end grip is selected. Its start grip
        // (page 1's flag) has the start flag on it, where the line wins: no hit area
        expect(hits).toEqual([undefined, true]);
    });

    describe("the selected page's own flag, with the playhead parked on it (#1468)", () => {
        /** Page "1" selected as its box does: the start flag on home's flag, the playhead on its own */
        const selected = () => {
            const onSelectionChange = vi.fn();
            const commit = vi.fn();
            render(
                <Timeline
                    mode="expanded"
                    beats={BEATS}
                    pages={PAGES}
                    measures={[]}
                    timelines={[]}
                    showTransport={false}
                    pixelsPerBeat={10}
                    playback={{ positionBeat: 9, isPlaying: false }}
                    selection={{
                        kind: "range",
                        range: { startBeatIndex: 1, endBeatIndex: 9 },
                    }}
                    onSelectionChange={onSelectionChange}
                    pageFlagMove={{
                        limits: async () => LIMITS,
                        commit,
                        step: vi.fn(),
                    }}
                />,
            );
            return { onSelectionChange, commit };
        };

        it("takes presses from the line, for a mouse and a finger; no other flag does", () => {
            selected();
            expect(
                grips().map((g) => g.hasAttribute("data-selected-edge")),
            ).toEqual([true, false]);
            expect(
                grips().map(
                    (g) => g.querySelector("[data-touch-over-lines]") !== null,
                ),
            ).toEqual([true, false]);
        });

        it("a click on the line there selects nothing, just beside it the box on that side", () => {
            const { onSelectionChange, commit } = selected();
            const flag = grips()[0]!;
            flag.getBoundingClientRect = () => new DOMRect(74, 0, 12, 26);
            pointer(flag, "pointerdown", 81);
            pointer(flag, "pointerup", 81);
            expect(onSelectionChange).not.toHaveBeenCalled();
            // A finger's hit area reaches past the line, over the next page's box
            pointer(flag, "pointerdown", 95);
            pointer(flag, "pointerup", 95);
            expect(onSelectionChange).toHaveBeenCalled();
            expect(commit).not.toHaveBeenCalled();
        });
    });
});
