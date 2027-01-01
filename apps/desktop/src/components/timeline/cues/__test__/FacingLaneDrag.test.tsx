import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueEdit } from "@/hooks/queries/useCues";
import type Marcher from "@/global/classes/Marcher";
import { compileShowCues } from "@/cues/showCues";
import { facingLane } from "@/cues/facing";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    FacingLaneView,
    keyHitReach,
    keyStack,
    turnBarLabel,
} from "../FacingLane";
import { useInputModeStore } from "@/stores/InputModeStore";
import { useTouchModifierStore } from "@/stores/TouchModifierStore";
import { useTurnPopoverStore } from "@/cues/turnPopoverStore";
import { useFacingSplitStore } from "@/cues/facingSplit";
import { useFacingKeyStore } from "@/cues/facingKeys";
import { registerActionHandler } from "@/shortcuts/registry";
import ShortcutDispatcher from "@/shortcuts/ShortcutDispatcher";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import type { ShortcutOverrides } from "@/shortcuts/keymap";
import type { ActionArgs, ActionId } from "@/shortcuts/definitions";
import { whoName } from "@/cues/whoName";
import { setActiveFieldEditor } from "@/field/editor/activeFieldEditor";
import type { FieldEditor } from "@/field/editor/fieldEditor";
import { useTimelinePointer } from "../../TimelinePrimitives";
import type { TimelineBeatRange } from "../../TimelineViewModel";

// The edits a drag writes, instead of the database
const written: CueEdit[] = [];
vi.mock("@/hooks/queries/useCues", async (original) => ({
    ...(await original<typeof import("@/hooks/queries/useCues")>()),
    editCuesMutationOptions: () => ({
        mutationFn: async (edit: CueEdit) => {
            written.push(edit);
        },
    }),
}));

/**
 * The simulated users' timeline (fork #992 follow-up): 16 px a count, four counts a measure, page
 * flags every 8. Beat ids are 100 + count; spec beat 0 is home. Two guard members take rifles on
 * count 4 and flags on count 12.
 */
const PPB = 16;
const COUNTS = 48;
const beats = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: COUNTS }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const marchers = [1, 2].map(
    (id) =>
        ({
            id,
            section: "Color Guard",
            drill_prefix: "G",
            drill_order: id,
            name: "",
            type: "marcher",
        }) as unknown as Marcher,
);
const cue = (
    id: number,
    count: number,
    value: string,
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id,
    type: "facing",
    beatId: 100 + count,
    value: `builtin:facing.${value}`,
    settings: {},
    length: null,
    transition: null,
    marcherIds: [1, 2],
    label: null,
    notes: null,
    createdAt: `2026-11-24 10:00:0${id}`,
    updatedAt: "",
    ...extra,
});
/** Spec beat of a count: count c is spec beat c + 1 (spec beat 0 is home) */
const spec = (count: number) => count + 1;
const pageBeats = [0, spec(8), spec(16), spec(24), spec(32), spec(40)];
const downbeats = Array.from({ length: 12 }, (_, m) => spec(m * 4));

const snapBeats = [...new Set([...pageBeats, ...downbeats])];
/** The timeline's pointer surface around the lanes: its click and scrub, as on the audio lane */
function Surface({
    onSeek,
    children,
}: {
    onSeek: (beat: number) => void;
    children: ReactNode;
}) {
    const pointer = useTimelinePointer({
        onSeek,
        pixelsPerBeat: PPB,
        beatCount: beats.length,
        seekSnapBeats: snapBeats,
        snapBeats: pageBeats,
    });
    return (
        <div
            data-testid="timeline-pointer-surface"
            {...pointer.pointerHandlers}
        >
            {children}
        </div>
    );
}

function renderLane(
    cues: DatabaseCue[],
    timeline: {
        onSeek?: (beat: number) => void;
        onSelectRange?: (range: TimelineBeatRange) => void;
        /** Who's selected: the lane draws their rows (both guard members unless said) */
        selectedIds?: readonly number[];
        /** Whether the Facing tab is open, which shows the selection's rows (open unless said) */
        open?: boolean;
        /** Beside lanes with a names column, as in Animate (none unless said) */
        namesColumn?: boolean;
    } = {},
) {
    const compiled = compileShowCues(marchers, beats, cues);
    const show = { ...compiled, cues, marchers, propIds: new Set<number>() };
    const lane = facingLane({
        compiled: compiled.compiled,
        cues,
        marcherIds: [1, 2],
    });
    return render(
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={new QueryClient()}>
                <Surface onSeek={timeline.onSeek ?? (() => {})}>
                    <FacingLaneView
                        geometry={{
                            top: 0,
                            width: 2000,
                            pixelsPerBeat: PPB,
                            beatCount: beats.length,
                            snapBeats,
                            pageBeats,
                            downbeats,
                            leadingInset: 0,
                            onSeek: timeline.onSeek,
                            onSelectRange: timeline.onSelectRange,
                        }}
                        lane={lane}
                        show={show}
                        beats={beats}
                        selectedIds={timeline.selectedIds ?? [1, 2]}
                        open={timeline.open ?? true}
                        namesColumn={timeline.namesColumn}
                        namer={(ids, label) =>
                            whoName({
                                ids,
                                marchers,
                                label,
                                words: {
                                    performers: (count) =>
                                        count === 1
                                            ? "1 performer"
                                            : `${count} performers`,
                                },
                            })
                        }
                    />
                </Surface>
            </QueryClientProvider>
        </TolgeeProvider>,
    );
}

/** Drags `handle` sideways by `dx` px, as a mouse does, and lets go (the lane listens on the window). */
async function dragBy(handle: Element, dx: number) {
    const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
    await act(async () => {
        fireEvent.pointerDown(handle, { ...pointer, clientX: 500 });
    });
    await act(async () => {
        for (const x of [500 + dx / 2, 500 + dx])
            fireEvent.pointerMove(window, { ...pointer, clientX: x });
        fireEvent.pointerUp(window, { ...pointer, clientX: 500 + dx });
    });
}

const mouse = { pointerId: 1, pointerType: "mouse", button: 0 };
async function clickAt(target: Element, clientX: number) {
    await act(async () => {
        fireEvent.pointerDown(target, { ...mouse, clientX });
    });
    await act(async () => {
        fireEvent.pointerUp(target, { ...mouse, clientX });
        fireEvent.pointerUp(window, { ...mouse, clientX });
    });
}

beforeAll(async () => {
    await tolgee.run();
    HTMLElement.prototype.setPointerCapture ??= () => {};
    if (!("PointerEvent" in window)) {
        class PointerEventShim extends MouseEvent {
            readonly pointerId: number;
            readonly pointerType: string;
            constructor(type: string, init: PointerEventInit = {}) {
                super(type, init);
                this.pointerId = init.pointerId ?? 0;
                this.pointerType = init.pointerType ?? "mouse";
            }
        }
        Object.assign(window, { PointerEvent: PointerEventShim });
    }
});
beforeEach(() => {
    written.length = 0;
    useCueSelectionStore.getState().pick(null);
    useTimelineSelectionStore.setState({ playheadBeat: spec(8) });
});
afterEach(cleanup);

describe("the Facing lane (#993)", () => {
    const q = (container: HTMLElement, testId: string, cueId = 1) =>
        container.querySelector(
            `[data-cue-id="${cueId}"] [data-testid="${testId}"], [data-testid="${testId}"][data-cue-id="${cueId}"]`,
        )!;

    it("draws the turn as its own piece before the cue's diamond, with the length handle on the turn only", () => {
        const { container } = renderLane([
            cue(1, 12, "side2", { transition: 7 }),
        ]);
        const turn = q(container, "facing-lane-turn");
        const hold = q(container, "facing-lane-hold");
        // 6 counts at 16 px: "↺ 90° · 6 counts" doesn't fit, "↺ 90°" does
        expect(turn.textContent).toBe("↺ 90°");
        expect(turn.getAttribute("title")).toBe("↺ 90° · 6 counts");
        expect(hold.textContent).toContain("Side 2 · 90°");
        expect(
            turn.querySelector('[data-testid="facing-lane-turn-start"]'),
        ).not.toBeNull();
        expect(
            hold.querySelector('[data-testid="facing-lane-diamond"]'),
        ).not.toBeNull();
        // Nothing on the result changes the turn: no grip, and no tab while it has a turn
        expect(
            hold.querySelector('[data-testid="facing-lane-turn-start"]'),
        ).toBeNull();
        expect(
            hold.querySelector('[data-testid="facing-lane-turn-tab"]'),
        ).toBeNull();
    });

    it("gives an instant cue a tab that pulls a turn out, keeping the cue on its count", async () => {
        const { container } = renderLane([cue(1, 13, "side2")]);
        const tab = q(container, "facing-lane-turn-tab");
        expect(tab.getAttribute("aria-label")).toBe(
            "Drag to set the counts the turn takes",
        );
        await dragBy(tab, -32);
        // Two counts before count 13, stored inclusively as 3
        expect(written.at(-1)?.modifiedCues).toEqual([
            { id: 1, transition: 3 },
        ]);
    });

    it.each([
        ["facing-lane-turn-start", -16, 4],
        ["facing-lane-turn-start", 32, null],
        ["facing-lane-turn", 16, 2],
    ] as const)(
        "a 2-count turn dragged by its %s %i px (16 px a count) stores %s",
        async (testId, dx, transition) => {
            const { container } = renderLane([
                cue(1, 13, "side2", { transition: 3 }),
            ]);
            await dragBy(q(container, testId), dx);
            expect(written.at(-1)?.modifiedCues).toEqual([
                { id: 1, transition },
            ]);
        },
    );

    it("never starts the turn before the cue before it", async () => {
        const { container } = renderLane([
            cue(2, 5, "back"),
            cue(1, 13, "side2"),
        ]);
        await dragBy(q(container, "facing-lane-turn-tab"), -400);
        // From count 5 into count 13: 8 counts, stored as 9
        expect(written.at(-1)?.modifiedCues).toEqual([
            { id: 1, transition: 9 },
        ]);
    });

    it.each(["facing-lane-diamond", "facing-lane-hold"] as const)(
        "moves the cue, its turn with it, when its %s is dragged",
        async (testId) => {
            const { container } = renderLane([
                cue(1, 13, "back", { transition: 3 }),
            ]);
            await dragBy(q(container, testId), 32);
            expect(written.at(-1)?.modifiedCues).toEqual([
                { id: 1, beatId: 100 + 15 },
            ]);
        },
    );

    it("labels a turn by which way, how far and how long, shorter where it's narrow", () => {
        const words = {
            full: (icon: string, amount: string, counts: number) =>
                `${icon} ${amount} · ${counts} counts`,
            short: (icon: string, amount: string) => `${icon} ${amount}`,
        };
        // A positive turn goes to the performers' left: anticlockwise, as the dial draws it
        const piece = { from: 6, to: 8, fromDegrees: 0, degrees: 180 };
        expect(turnBarLabel(piece, 200, words)).toEqual({
            label: "↺ 180° · 2 counts",
            fullLabel: "↺ 180° · 2 counts",
        });
        expect(turnBarLabel(piece, 50, words).label).toBe("↺ 180°");
        expect(turnBarLabel(piece, 20, words)).toEqual({
            label: "↺",
            fullLabel: "↺ 180° · 2 counts",
        });
        expect(
            turnBarLabel({ ...piece, fromDegrees: 90, degrees: 0 }, 200, words)
                .label,
        ).toBe("↻ −90° · 2 counts");
    });

    it("picks a bar on a click and selects its turn and result; an empty-space click is the timeline's", async () => {
        const onSeek = vi.fn();
        const onSelectRange = vi.fn();
        const { container } = renderLane(
            [cue(1, 13, "back", { transition: 3 }), cue(2, 20, "front")],
            { onSeek, onSelectRange },
        );
        await clickAt(
            container.querySelector('[data-testid="facing-lane-turn"]')!,
            12 * PPB,
        );
        expect(useCueSelectionStore.getState().cueId).toBe(1);
        // From where its turn starts to the next Facing cue for its performers, in view beats
        expect(onSelectRange).toHaveBeenCalledWith({
            startBeatIndex: 11,
            endBeatIndex: 20,
        });
        expect(onSeek).not.toHaveBeenCalled();
        await clickAt(
            container.querySelector('[data-testid="facing-lane-row"]')!,
            30 * PPB,
        );
        expect(onSeek.mock.calls.at(-1)?.[0]).toBe(30);
    });

    // The simulated users' finding (#993): clicking the popover's fields moved the playhead, and an
    // instant turn's From showed where it ends
    it("keeps presses in the turn popover off the timeline, and shows an instant turn's start in From", async () => {
        const onSeek = vi.fn();
        useCueSelectionStore.getState().pick(null);
        const cues = [cue(1, 5, "side2"), cue(2, 13, "back")];
        const view = renderLane(cues, { onSeek });
        await act(async () => {
            useCueSelectionStore.getState().pick(cues[1]!);
            useTurnPopoverStore.getState().open(2);
        });
        const counts = await view.findByTestId("turn-counts");
        await clickAt(counts, 300);
        expect(onSeek).not.toHaveBeenCalled();
        // From side 2 (90°), the back is 180°
        expect(view.getByTestId("turn-from").textContent).toBe("90°");
        await act(async () => useTurnPopoverStore.getState().close());
    });

    // The simulated director's finding (#993, round 2): the double-click that opens the popover
    // began with a click that selected the bar's counts, throwing the playhead to the show's end
    it("leaves the playhead where it was when a double-click opens the popover", async () => {
        useTimelineSelectionStore.getState().selectRange(3, 9);
        // As the timeline does: a bar's click selects its counts
        const onSelectRange = vi.fn((range: TimelineBeatRange) =>
            useTimelineSelectionStore
                .getState()
                .selectRange(range.startBeatIndex, range.endBeatIndex),
        );
        const view = renderLane([cue(1, 13, "back", { transition: 3 })], {
            onSelectRange,
        });
        const turn = view.container.querySelector(
            '[data-testid="facing-lane-turn"]',
        )!;
        await clickAt(turn, 12 * PPB);
        expect(useTimelineSelectionStore.getState().playheadBeat).not.toBe(9);
        // A browser's double-click is two clicks, then the double-click (#1315: the second click
        // found the playhead the first had moved)
        await clickAt(turn, 12 * PPB);
        await act(async () => {
            fireEvent.doubleClick(turn);
        });
        expect(await view.findByTestId("turn-popover")).toBeTruthy();
        const { startBeat, playheadBeat } =
            useTimelineSelectionStore.getState();
        expect([startBeat, playheadBeat]).toEqual([3, 9]);
        await act(async () => useTurnPopoverStore.getState().close());
    });
});

describe("one row of keyframes (#1315)", () => {
    // G1 turns to side 2 over 4 counts and G2 faces the back at once, both on count 12
    const shared = () => [
        cue(1, 12, "side2", { marcherIds: [1], transition: 5 }),
        cue(2, 12, "back", { marcherIds: [2] }),
        cue(3, 20, "front", { marcherIds: [1] }),
    ];
    const select = vi.fn();
    beforeEach(() => {
        select.mockReset();
        setActiveFieldEditor({ select } as unknown as FieldEditor);
    });
    afterEach(() => setActiveFieldEditor(null));
    const keyAt = (container: HTMLElement, count: number) =>
        container.querySelector(
            `[data-testid="facing-lane-key"][data-count="${count}"]`,
        )!;

    it("draws one keyframe per count, shared by the cues on it, and no rows with nothing selected", () => {
        const { container } = renderLane(shared(), { selectedIds: [] });
        const keys = container.querySelectorAll(
            '[data-testid="facing-lane-key"]',
        );
        expect([...keys].map((k) => k.getAttribute("data-count"))).toEqual([
            "12",
            "20",
        ]);
        expect(keyAt(container, 12).getAttribute("data-cues")).toBe("1,2");
        // Drawn as a stack of two diamonds, with no number to read as "side 2" (#1382)
        expect(
            keyAt(container, 12)
                .querySelector('[data-testid="facing-lane-key-shared"]')
                ?.getAttribute("data-layers"),
        ).toBe("2");
        expect(
            keyAt(container, 12).querySelectorAll(
                '[data-testid="facing-lane-key-layer"]',
            ),
        ).toHaveLength(1);
        expect(keyAt(container, 12).textContent).toBe("");
        expect(
            keyAt(container, 20).querySelector(
                '[data-testid="facing-lane-key-shared"]',
            ),
        ).toBeNull();
        expect(
            keyAt(container, 20).querySelectorAll(
                '[data-testid="facing-lane-key-layer"]',
            ),
        ).toHaveLength(0);
        expect(keyAt(container, 12).getAttribute("aria-label")).toContain(
            "2 groups change facing here",
        );
        expect(
            container.querySelectorAll('[data-testid="facing-lane-row"]'),
        ).toHaveLength(0);
    });

    // Everyone faces the back on count 12, then G1 alone faces the front on count 20
    const wider = () => [
        cue(1, 12, "back"),
        cue(3, 20, "front", { marcherIds: [1] }),
    ];
    const keyCounts = (container: HTMLElement) =>
        [...container.querySelectorAll('[data-testid="facing-lane-key"]')].map(
            (k) => k.getAttribute("data-count"),
        );

    it("shows the changes and turns of the selection only (UI-31)", () => {
        const { container } = renderLane(shared(), { selectedIds: [2] });
        const rows = container.querySelectorAll(
            '[data-testid="facing-lane-row"]',
        );
        expect([...rows].map((r) => r.getAttribute("data-marchers"))).toEqual([
            "2",
        ]);
        // G1's change on count 20 isn't about the selection, so it isn't drawn; the diamond on
        // count 12 is G2's own cue alone, and solid
        expect(keyCounts(container)).toEqual(["12"]);
        expect(keyAt(container, 12).getAttribute("data-cues")).toBe("2");
        expect(keyAt(container, 12).hasAttribute("data-quiet")).toBe(false);
        expect(
            container.querySelector('[data-testid="facing-lane-who"]')
                ?.textContent,
        ).toContain("G2");
    });

    it("in a names column marks who with a dot and how many, and keeps the name for a screen reader (UI-41)", () => {
        const { container } = renderLane(shared(), {
            selectedIds: [2],
            namesColumn: true,
        });
        const who = container.querySelector('[data-testid="facing-lane-who"]')!;
        // The column has no room for "Facing · G2": the name is in the tip and unseen text
        expect(who.getAttribute("title")).toContain("G2");
        expect(who.querySelector(".sr-only")?.textContent).toContain("G2");
        expect(who.querySelector(".bg-accent")).not.toBeNull();
        expect(who.className).not.toContain("truncate");
        expect(who.querySelector(".truncate")).toBeNull();
    });

    it("draws a change made for more than the selection as a quiet diamond (UI-31)", () => {
        const { container } = renderLane(wider(), { selectedIds: [2] });
        expect(keyCounts(container)).toEqual(["12"]);
        expect(keyAt(container, 12).getAttribute("data-quiet")).toBe("true");
        cleanup();
        // The same cue is the selection's own once all of it is selected
        const all = renderLane(wider(), { selectedIds: [1, 2] });
        expect(keyAt(all.container, 12).hasAttribute("data-quiet")).toBe(false);
    });

    it("a click on a quiet diamond picks its cue, keeps the selection and goes to its count (UI-31)", async () => {
        const onSeek = vi.fn();
        const { container } = renderLane(wider(), {
            selectedIds: [2],
            onSeek,
        });
        select.mockClear();
        await clickAt(keyAt(container, 12), 500);
        // As a quiet Equipment bar: the cue is picked for who is selected, and the playhead rests
        // on it, so the switch says who a change is for
        expect(useCueSelectionStore.getState().cueId).toBe(1);
        expect(select).not.toHaveBeenCalled();
        // In view beats, as a bar's click selects its counts
        expect(onSeek).toHaveBeenLastCalledWith(12);
        expect(written).toEqual([]);
    });

    it("marks where only part of the selection changes, under the row (UI-31)", () => {
        const { container } = renderLane(wider(), { selectedIds: [1, 2] });
        // Count 12 is everyone's: a diamond. Count 20 is G1's alone: a mark
        expect(keyCounts(container)).toEqual(["12"]);
        expect(
            container
                .querySelector('[data-testid="facing-lane-marks"]')
                ?.getAttribute("data-counts"),
        ).toBe("20");
    });

    it("is the one row of diamonds with its tab closed, and says how many rows more (UI-31)", () => {
        const { container } = renderLane(shared(), {
            selectedIds: [1, 2],
            open: false,
        });
        expect(
            container.querySelectorAll('[data-testid="facing-lane-row"]'),
        ).toHaveLength(0);
        expect(
            container.querySelector('[data-testid="facing-lane-more"]')
                ?.textContent,
        ).toBe("+2");
        expect(
            container
                .querySelector('[data-testid="facing-lane-name"]')
                ?.getAttribute("aria-expanded"),
        ).toBe("false");
        cleanup();
        const opened = renderLane(shared(), { selectedIds: [1, 2] });
        expect(
            opened.container.querySelectorAll(
                '[data-testid="facing-lane-row"]',
            ),
        ).toHaveLength(2);
        expect(
            opened.container.querySelector('[data-testid="facing-lane-more"]'),
        ).toBeNull();
    });

    it("selects who changes on a keyframe when it's clicked, adding them with Shift", async () => {
        const { container } = renderLane(shared(), { selectedIds: [] });
        await clickAt(keyAt(container, 12), 500);
        expect(select).toHaveBeenLastCalledWith([1, 2]);
        // A keyframe with one cue picks it, so the cue commands act on it
        await clickAt(keyAt(container, 20), 500);
        expect(select).toHaveBeenLastCalledWith([1]);
        expect(useCueSelectionStore.getState().cueId).toBe(3);
        cleanup();
        // Shift on a quiet diamond adds the rest of who it was made for
        const view = renderLane(wider(), { selectedIds: [2] });
        await act(async () => {
            fireEvent.pointerDown(keyAt(view.container, 12), {
                ...mouse,
                clientX: 500,
                shiftKey: true,
            });
        });
        await act(async () => {
            fireEvent.pointerUp(window, { ...mouse, clientX: 500 });
        });
        expect(select).toHaveBeenLastCalledWith([2, 1]);
        expect(written).toEqual([]);
    });

    it("selects on a click with no pointer press first (a screen reader's)", async () => {
        const { container } = renderLane(shared(), { selectedIds: [] });
        await act(async () => {
            fireEvent.click(keyAt(container, 12), { detail: 0 });
        });
        expect(select).toHaveBeenLastCalledWith([1, 2]);
    });

    it("moves every cue on a keyframe's count when it's dragged, each keeping its turn", async () => {
        const { container } = renderLane(shared(), { selectedIds: [] });
        await dragBy(keyAt(container, 12), 32);
        expect(written.at(-1)?.modifiedCues).toEqual([
            { id: 1, beatId: 100 + 14 },
            { id: 2, beatId: 100 + 14 },
        ]);
        // A drag selects nobody
        expect(select).not.toHaveBeenCalled();
    });
});

describe("edits follow the selection (#1318)", () => {
    const select = vi.fn();
    beforeEach(() => {
        select.mockReset();
        setActiveFieldEditor({ select } as unknown as FieldEditor);
        useFacingSplitStore.setState({ follow: null, rest: null });
    });
    afterEach(() => setActiveFieldEditor(null));
    const hold = (container: HTMLElement, cueId: number) =>
        container.querySelector(
            `[data-testid="facing-lane-hold"][data-cue-id="${cueId}"]`,
        )!;

    it("says how many of a partly selected row are selected, and selects them all on a click", async () => {
        const { getByTestId } = renderLane([cue(1, 12, "side2")], {
            selectedIds: [1],
        });
        const name = getByTestId("facing-lane-row-name");
        expect(name.textContent).toContain("1 of 2");
        expect(name.getAttribute("title")).toBe("Select all 2");
        fireEvent.click(name);
        expect(select).toHaveBeenLastCalledWith([1, 2]);
    });

    it("moves only the selected performers when some of the cue's are selected", async () => {
        const { container } = renderLane([cue(1, 12, "side2")], {
            selectedIds: [1],
        });
        await dragBy(hold(container, 1), 32);
        const edit = written.at(-1)!;
        expect(edit.deletedCueIds).toEqual([]);
        expect(edit.modifiedCues).toEqual([
            expect.objectContaining({ id: 1, marcherIds: [2] }),
        ]);
        expect(edit.newCues).toEqual([
            expect.objectContaining({ beatId: 100 + 14, marcherIds: [1] }),
        ]);
        // The lane keeps the rest of the cue drawn, for this selection
        expect(useFacingSplitStore.getState().rest?.ids).toEqual([2]);
    });

    it("moves the whole cue when all of it is selected", async () => {
        const { container } = renderLane([cue(1, 12, "side2")], {
            selectedIds: [1, 2],
        });
        await dragBy(hold(container, 1), 32);
        expect(written.at(-1)).toEqual({
            deletedCueIds: [],
            modifiedCues: [{ id: 1, beatId: 100 + 14 }],
            newCues: [],
        });
        expect(useFacingSplitStore.getState().rest).toBeNull();
    });

    it("picks the split-off cue once its write lands, when the split stays on the cue's count", async () => {
        const turnStart = (container: HTMLElement) =>
            container.querySelector(
                '[data-cue-id="1"] [data-testid="facing-lane-turn-start"]',
            )!;
        const view = renderLane([cue(1, 13, "side2", { transition: 3 })], {
            selectedIds: [1],
        });
        await dragBy(turnStart(view.container), -16);
        expect(written.at(-1)!.newCues).toEqual([
            expect.objectContaining({ beatId: 100 + 13, marcherIds: [1] }),
        ]);
        // The old cue still holds them all on that count: wait for the write
        expect(useFacingSplitStore.getState().follow).toEqual(
            expect.objectContaining({ ids: [1], rest: [2] }),
        );
        cleanup();
        // The cues as written: the old cue keeps the rest, the new one has the selection
        renderLane(
            [
                cue(1, 13, "side2", { transition: 3, marcherIds: [2] }),
                cue(3, 13, "side2", { transition: 4, marcherIds: [1] }),
            ],
            { selectedIds: [1] },
        );
        await act(async () => {});
        expect(useCueSelectionStore.getState().cueId).toBe(3);
        expect(useFacingSplitStore.getState().follow).toBeNull();
    });

    it("draws a split's rest dimmed and read-only under the selection's row; its name selects them", async () => {
        const split = [
            cue(1, 12, "side2", { marcherIds: [2] }),
            cue(2, 14, "side2", { marcherIds: [1] }),
        ];
        useFacingSplitStore.setState({ rest: { ids: [2], selection: "1" } });
        const { container, getByTestId } = renderLane(split, {
            selectedIds: [1],
        });
        const rest = getByTestId("facing-lane-rest-row");
        expect(rest.getAttribute("data-marchers")).toBe("2");
        expect(
            rest.querySelector('[data-testid="facing-lane-turn-tab"]'),
        ).toBeNull();
        expect(
            container.querySelectorAll('[data-testid="facing-lane-row"]'),
        ).toHaveLength(1);
        // Its bars don't drag, but have their cue's menu, to add the selection back
        const restHold = rest.querySelector(
            '[data-testid="facing-lane-hold"]',
        )!;
        await dragBy(restHold, 32);
        expect(written).toEqual([]);
        await act(async () => {
            fireEvent.contextMenu(restHold, { clientX: 500, clientY: 10 });
        });
        expect(useCueSelectionStore.getState().cueId).toBe(1);
        fireEvent.click(getByTestId("facing-lane-rest-name"));
        expect(select).toHaveBeenLastCalledWith([2]);
        cleanup();
        // Another selection, and it's gone
        const other = renderLane(split, { selectedIds: [2] });
        expect(other.queryByTestId("facing-lane-rest-row")).toBeNull();
        expect(useFacingSplitStore.getState().rest).toBeNull();
    });
});

/** Page flags every 8 counts, as the timeline keeps them: page 1 runs to count 7's end */
const PAGE_BOXES = [0, 8, 16, 24, 32, 40].map((c, i) => ({
    start: i === 0 ? 0 : spec(c - 1),
    end: spec(c + 7),
    name: String(i + 1),
}));

/** Presses `handle`, moves the pointer `dx` px, and hands back the tag shown mid-drag before letting go */
async function readoutWhileDragging(handle: Element, dx: number) {
    await act(async () => {
        fireEvent.pointerDown(handle, { ...mouse, clientX: 500 });
    });
    await act(async () => {
        for (const x of [500 + dx / 2, 500 + dx])
            fireEvent.pointerMove(window, { ...mouse, clientX: x });
    });
    const tag = document.querySelector(
        '[data-testid="facing-lane-drag-readout"]',
    );
    const text = tag?.textContent ?? null;
    await act(async () => {
        fireEvent.pointerUp(window, { ...mouse, clientX: 500 + dx });
    });
    return text;
}

describe("a count readout while dragging (#1384)", () => {
    beforeEach(() => {
        useTimelineSelectionStore.setState({ pageBoxes: PAGE_BOXES });
    });
    afterEach(() => useTimelineSelectionStore.setState({ pageBoxes: [] }));
    const q = (container: HTMLElement, testId: string) =>
        container.querySelector(
            `[data-cue-id="1"] [data-testid="${testId}"], [data-testid="${testId}"][data-cue-id="1"]`,
        )!;

    it("says which count a dragged cue lands on, and goes away on release", async () => {
        const { container } = renderLane([
            cue(1, 13, "back", { transition: 3 }),
        ]);
        // Two counts later: count 15, Page 2's count 8
        expect(
            await readoutWhileDragging(q(container, "facing-lane-diamond"), 32),
        ).toBe("Page 2 count 8");
        expect(written.at(-1)?.modifiedCues).toEqual([
            { id: 1, beatId: 100 + 15 },
        ]);
        expect(
            container.querySelector('[data-testid="facing-lane-drag-readout"]'),
        ).toBeNull();
    });

    it("says where a dragged turn starts and how long it is, or that it's instant", async () => {
        const { container } = renderLane([
            cue(1, 13, "side2", { transition: 3 }),
        ]);
        // A 2-count turn into count 13, its start a count earlier: 3 counts from count 10
        expect(
            await readoutWhileDragging(
                q(container, "facing-lane-turn-start"),
                -16,
            ),
        ).toBe("Turn starts Page 2 count 3 · takes 3 counts");
        cleanup();
        const view = renderLane([cue(1, 13, "side2", { transition: 3 })]);
        expect(
            await readoutWhileDragging(
                q(view.container, "facing-lane-turn-start"),
                32,
            ),
        ).toBe("Instant turn on Page 2 count 6");
    });

    it("says which count a dragged keyframe lands on", async () => {
        const { container } = renderLane(
            [cue(1, 12, "side2", { marcherIds: [1] })],
            { selectedIds: [] },
        );
        const key = container.querySelector(
            '[data-testid="facing-lane-key"][data-count="12"]',
        )!;
        expect(await readoutWhileDragging(key, -48)).toBe("Page 2 count 2");
    });
});

describe("a shared keyframe's stack (#1382)", () => {
    it("draws one diamond per cue up to three, centred in the row", () => {
        expect(keyStack(1)).toEqual({ layers: 1, lift: 0, behind: [] });
        expect(keyStack(2)).toEqual({ layers: 2, lift: 2, behind: [4] });
        expect(keyStack(3)).toEqual({ layers: 3, lift: 4, behind: [4, 8] });
        // More than three still draws three: the tooltip says how many
        expect(keyStack(7)).toEqual(keyStack(3));
    });

    it("outlines every layer when one of its cues is picked, so the stack still shows", () => {
        const cues = [
            cue(1, 12, "side2", { marcherIds: [1] }),
            cue(2, 12, "back", { marcherIds: [2] }),
        ];
        useCueSelectionStore.getState().pick(cues[0]!);
        const { container } = renderLane(cues, { selectedIds: [] });
        const key = container.querySelector(
            '[data-testid="facing-lane-key"][data-count="12"]',
        )!;
        const layer = key.querySelector(
            '[data-testid="facing-lane-key-layer"]',
        )!;
        expect(layer.className).toContain("outline-accent");
        expect(
            key.querySelector('[data-testid="facing-lane-key-shared"]')!
                .className,
        ).toContain("outline-accent");
        useCueSelectionStore.getState().pick(null);
    });
});

describe("the keyframe's hit area and tooltip (#1384)", () => {
    const keys = (container: HTMLElement) => [
        ...container.querySelectorAll<HTMLElement>(
            '[data-testid="facing-lane-key"]',
        ),
    ];

    it("reaches 12 px each way, but never past halfway to its neighbor", () => {
        expect(keyHitReach([100], 0)).toEqual({ left: 12, right: 12 });
        // 16 px apart (a count at this zoom): each takes the half nearer it
        expect(keyHitReach([100, 116, 200], 1)).toEqual({ left: 8, right: 12 });
        expect(keyHitReach([100, 116, 200], 0)).toEqual({ left: 12, right: 8 });
    });

    it("is 24 px wide on its own, and splits the room with a neighbor a count away", () => {
        const { container } = renderLane(
            [
                cue(1, 12, "side2", { marcherIds: [1] }),
                cue(2, 13, "back", { marcherIds: [2] }),
                cue(3, 24, "front", { marcherIds: [1] }),
            ],
            { selectedIds: [] },
        );
        const [a, b, c] = keys(container);
        expect(a!.className).toContain("h-24");
        expect([a, b, c].map((k) => k!.style.width)).toEqual([
            "20px",
            "20px",
            "24px",
        ]);
        // They meet halfway between counts 12 and 13, and don't overlap
        const right = (k: HTMLElement) =>
            parseFloat(k.style.left) + parseFloat(k.style.width);
        expect(right(a!)).toBe(parseFloat(b!.style.left));
        expect(right(a!)).toBe(12 * PPB + 8);
    });

    it("explains Shift-click in the app's tooltip with a keycap, not in a title", async () => {
        const { container } = renderLane(
            [cue(1, 12, "side2", { marcherIds: [1] })],
            { selectedIds: [] },
        );
        const [key] = keys(container);
        expect(key!.hasAttribute("title")).toBe(false);
        await act(async () => {
            fireEvent.focus(key!);
        });
        const tip = document.querySelector('[role="tooltip"]')?.parentElement;
        expect(tip?.textContent).toContain("Click to select who changes here.");
        expect(tip?.textContent).toContain("adds them. Drag to move.");
        const cap = tip?.querySelector("kbd.shortcut");
        expect(cap?.textContent?.toLowerCase()).toContain("click");
        expect(cap?.textContent).toMatch(/Shift|⇧/);
    });
});

describe("the keyframe row with a finger (#1318 Tablet line)", () => {
    const finger = { pointerId: 7, pointerType: "touch", button: 0 };
    const select = vi.fn();
    // G1 turns to side 2 over 4 counts and G2 faces the back at once, both on count 12
    const shared = () => [
        cue(1, 12, "side2", { marcherIds: [1], transition: 5 }),
        cue(2, 12, "back", { marcherIds: [2] }),
        cue(3, 20, "front", { marcherIds: [1] }),
    ];
    const keyAt = (container: HTMLElement, count: number) =>
        container.querySelector(
            `[data-testid="facing-lane-key"][data-count="${count}"]`,
        )!;
    beforeEach(() => {
        select.mockReset();
        setActiveFieldEditor({ select } as unknown as FieldEditor);
    });
    afterEach(() => {
        setActiveFieldEditor(null);
        vi.useRealTimers();
        useInputModeStore.setState({ mode: "mouse" });
        useTouchModifierStore.setState((s) => ({
            latched: { ...s.latched, add: false },
        }));
        useFacingSplitStore.setState({ follow: null, rest: null });
    });
    /** A finger down on `target`, moved `dx` px, and lifted */
    async function fingerOn(target: Element, dx = 0) {
        await act(async () => {
            fireEvent.pointerDown(target, { ...finger, clientX: 500 });
        });
        await act(async () => {
            if (dx !== 0)
                fireEvent.pointerMove(window, {
                    ...finger,
                    clientX: 500 + dx,
                });
            fireEvent.pointerUp(target, { ...finger, clientX: 500 + dx });
            fireEvent.pointerUp(window, { ...finger, clientX: 500 + dx });
        });
    }
    /** A finger held still on `target` past the long press, then lifted */
    async function longPress(target: Element) {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await act(async () => {
            fireEvent.pointerDown(target, {
                ...finger,
                clientX: 500,
                clientY: 10,
            });
        });
        await act(async () => {
            vi.advanceTimersByTime(600);
        });
        vi.useRealTimers();
        await act(async () => {
            fireEvent.pointerUp(window, { ...finger, clientX: 500 });
        });
    }

    it("selects who changes on a keyframe when it's tapped", async () => {
        const { container } = renderLane(shared(), { selectedIds: [] });
        await fingerOn(keyAt(container, 12));
        expect(select).toHaveBeenLastCalledWith([1, 2]);
        expect(written).toEqual([]);
    });

    it("adds them with the touch pill's Add instead of Shift", async () => {
        useTouchModifierStore.setState((s) => ({
            latched: { ...s.latched, add: true },
        }));
        // Everyone faces the back on count 12: with G2 selected, a quiet diamond
        const { container } = renderLane([cue(1, 12, "back")], {
            selectedIds: [2],
        });
        await fingerOn(keyAt(container, 12));
        expect(select).toHaveBeenLastCalledWith([2, 1]);
    });

    it("takes a finger's drag slop before it drags: a small slide is still a tap", async () => {
        const { container } = renderLane(shared(), { selectedIds: [] });
        // 8 px: past a mouse's 3 px, short of a finger's 12 px
        await fingerOn(keyAt(container, 12), 8);
        expect(written).toEqual([]);
        expect(select).toHaveBeenLastCalledWith([1, 2]);
        select.mockReset();
        await fingerOn(keyAt(container, 12), 32);
        expect(written.at(-1)?.modifiedCues).toEqual([
            { id: 1, beatId: 100 + 14 },
            { id: 2, beatId: 100 + 14 },
        ]);
        expect(select).not.toHaveBeenCalled();
    });

    it("opens a shared keyframe's menu on a long press, with one entry per group to pick one", async () => {
        const view = renderLane(shared(), { selectedIds: [] });
        await longPress(keyAt(view.container, 12));
        const menu = await view.findByTestId("facing-key-menu");
        const groups = menu.querySelectorAll(
            '[data-testid="facing-key-menu-group"]',
        );
        expect([...groups].map((g) => g.getAttribute("data-cue-id"))).toEqual([
            "1",
            "2",
        ]);
        // The long press selected nobody by itself, nor did lifting the finger after it
        expect(select).not.toHaveBeenCalled();
        await act(async () => {
            fireEvent.click(groups[1]!);
        });
        expect(select).toHaveBeenLastCalledWith([2]);
        expect(useCueSelectionStore.getState().cueId).toBe(2);
    });

    it("opens a one-cue keyframe's own cue menu on a long press", async () => {
        const view = renderLane(shared(), { selectedIds: [] });
        await longPress(keyAt(view.container, 20));
        expect(await view.findByTestId("facing-menu")).toBeTruthy();
        expect(useCueSelectionStore.getState().cueId).toBe(3);
    });

    describe("says where it is in its header (#1399)", () => {
        beforeEach(() => {
            useTimelineSelectionStore.setState({ pageBoxes: PAGE_BOXES });
        });
        afterEach(() => useTimelineSelectionStore.setState({ pageBoxes: [] }));

        it("names the page, the count and how many groups change there on a shared diamond's menu", async () => {
            const view = renderLane(shared(), { selectedIds: [] });
            await longPress(keyAt(view.container, 12));
            expect(
                (await view.findByTestId("facing-key-menu-where")).textContent,
            ).toBe("Page 2 count 5 · 2 groups");
        });

        it("says the same on a one-group diamond's menu, in the singular", async () => {
            const view = renderLane(shared(), { selectedIds: [] });
            await longPress(keyAt(view.container, 20));
            expect(
                (await view.findByTestId("facing-menu-where")).textContent,
            ).toBe("Page 3 count 5 · 1 group");
        });

        it("says it on a group's bar menu too, counting every group on its count", async () => {
            const view = renderLane(shared(), { selectedIds: [1] });
            const hold = view.container.querySelector(
                '[data-testid="facing-lane-hold"][data-cue-id="1"]',
            )!;
            await longPress(hold);
            expect(
                (await view.findByTestId("facing-menu-where")).textContent,
            ).toBe("Page 2 count 5 · 2 groups");
        });
    });

    it("gives a keyframe a 44 px hit area around it in the touch layout", () => {
        useInputModeStore.setState({ mode: "touch" });
        const { container } = renderLane(
            [
                cue(1, 12, "side2", { marcherIds: [1] }),
                cue(2, 13, "back", { marcherIds: [2] }),
            ],
            { selectedIds: [] },
        );
        const key = keyAt(container, 12) as HTMLElement;
        expect(key.style.width).toBe("44px");
        expect(parseFloat(key.style.left)).toBe(12 * PPB - 22);
        expect(key.className).toContain("touch:h-44");
    });

    it("keeps the row names finger-sized, and opens the rest row's cue menu on a long press", async () => {
        useFacingSplitStore.setState({ rest: { ids: [2], selection: "1" } });
        const view = renderLane(
            [
                cue(1, 12, "side2", { marcherIds: [2] }),
                cue(2, 14, "side2", { marcherIds: [1] }),
            ],
            { selectedIds: [1] },
        );
        expect(view.getByTestId("facing-lane-row-name").className).toContain(
            "touch:before:-inset-y-12",
        );
        expect(view.getByTestId("facing-lane-rest-name").className).toContain(
            "touch:before:-inset-y-12",
        );
        const restHold = view
            .getByTestId("facing-lane-rest-row")
            .querySelector('[data-testid="facing-lane-hold"]')!;
        await longPress(restHold);
        expect(await view.findByTestId("facing-menu")).toBeTruthy();
        expect(useCueSelectionStore.getState().cueId).toBe(1);
        expect(written).toEqual([]);
    });
});

describe("the keyframe row from the keyboard (#1381)", () => {
    // G1 turns to side 2 over 4 counts and G2 faces the back at once, both on count 12; G1 faces
    // front on count 20
    const shared = () => [
        cue(1, 12, "side2", { marcherIds: [1], transition: 5 }),
        cue(2, 12, "back", { marcherIds: [2] }),
        cue(3, 20, "front", { marcherIds: [1] }),
    ];
    const select = vi.fn();
    const ran: { id: ActionId; args: ActionArgs | undefined }[] = [];
    let unregister: (() => void)[] = [];
    beforeEach(() => {
        select.mockReset();
        ran.length = 0;
        setActiveFieldEditor({ select } as unknown as FieldEditor);
        useFacingKeyStore.setState({
            cueIds: null,
            refs: null,
            moveOpen: false,
        });
        unregister = (
            ["cueMoveToCount", "cueMoveEarlier", "cueMoveLater"] as const
        ).map((id) =>
            registerActionHandler(id, {
                run: (args) => {
                    ran.push({ id, args });
                },
                isEnabled: () => true,
            }),
        );
    });
    afterEach(() => {
        setActiveFieldEditor(null);
        unregister.forEach((u) => u());
    });
    const keyAt = (container: HTMLElement, count: number) =>
        container.querySelector<HTMLElement>(
            `[data-testid="facing-lane-key"][data-count="${count}"]`,
        )!;
    const press = async (target: Element, key: string, extra = {}) => {
        await act(async () => {
            fireEvent.keyDown(target, { key, ...extra });
        });
    };

    it("is one Tab stop, a list of diamonds named by where they are and who changes there", () => {
        const { container } = renderLane(shared(), { selectedIds: [] });
        const row = container.querySelector(
            '[data-testid="facing-lane-keys"]',
        )!;
        expect(row.getAttribute("role")).toBe("listbox");
        expect(row.getAttribute("aria-label")).toBe("Facing changes");
        expect(keyAt(container, 12).getAttribute("tabindex")).toBe("0");
        expect(keyAt(container, 20).getAttribute("tabindex")).toBe("-1");
        expect(keyAt(container, 12).getAttribute("role")).toBe("option");
        const name = keyAt(container, 12).getAttribute("aria-label")!;
        expect(name).toMatch(/^Count 12: /);
        expect(name).toContain("2 groups change facing here");
        expect(keyAt(container, 20).getAttribute("aria-label")).toContain(
            "Front",
        );
    });

    it("says a diamond is selected when everyone who changes there is", () => {
        // Everyone faces the back on count 12, then G1 alone faces the front on count 20
        const { container } = renderLane(
            [cue(1, 12, "back"), cue(3, 20, "front", { marcherIds: [1] })],
            { selectedIds: [1] },
        );
        expect(keyAt(container, 20).getAttribute("aria-selected")).toBe("true");
        // The quiet diamond on count 12 changes G2 too, who isn't selected
        expect(keyAt(container, 12).getAttribute("aria-selected")).toBe(
            "false",
        );
        // The Tab stop starts on the first selected diamond
        expect(keyAt(container, 20).getAttribute("tabindex")).toBe("0");
    });

    it("goes along with the arrows, Home and End, selecting and writing nothing", async () => {
        const { container } = renderLane(shared(), { selectedIds: [] });
        keyAt(container, 12).focus();
        await press(keyAt(container, 12), "ArrowRight");
        expect(document.activeElement).toBe(keyAt(container, 20));
        // The diamond focused is the one the keyframe commands act on, and the Tab stop
        expect(useFacingKeyStore.getState().cueIds).toEqual([3]);
        expect(keyAt(container, 20).getAttribute("tabindex")).toBe("0");
        await press(keyAt(container, 20), "Home");
        expect(document.activeElement).toBe(keyAt(container, 12));
        await press(keyAt(container, 12), "End");
        expect(document.activeElement).toBe(keyAt(container, 20));
        expect(select).not.toHaveBeenCalled();
        expect(written).toEqual([]);
        expect(ran).toEqual([]);
    });

    it("keeps its arrows from the window's shortcuts (they'd nudge the selected marchers)", async () => {
        const { container } = renderLane(shared(), { selectedIds: [] });
        const onWindow = vi.fn();
        window.addEventListener("keydown", onWindow);
        for (const key of ["ArrowRight", "ArrowUp", "ArrowDown"])
            await press(keyAt(container, 12), key);
        window.removeEventListener("keydown", onWindow);
        expect(onWindow).not.toHaveBeenCalled();
    });

    it("selects with Enter (Shift+Enter adds), then opens Move to count on the selected diamond", async () => {
        const view = renderLane(shared(), { selectedIds: [] });
        await press(keyAt(view.container, 12), "Enter");
        expect(select).toHaveBeenLastCalledWith([1, 2]);
        expect(useFacingKeyStore.getState().moveOpen).toBe(false);
        cleanup();
        // Everyone faces the back on count 12: with G2 selected, a quiet diamond
        const selected = renderLane([cue(1, 12, "back")], {
            selectedIds: [2],
        });
        await press(keyAt(selected.container, 12), "Enter", { shiftKey: true });
        expect(select).toHaveBeenLastCalledWith([2, 1]);
        cleanup();
        // Enter on a quiet diamond picks its cue and keeps the selection; Enter again moves it
        useCueSelectionStore.getState().pick(null);
        const quiet = renderLane([cue(1, 12, "back")], { selectedIds: [2] });
        select.mockClear();
        await press(keyAt(quiet.container, 12), "Enter");
        expect(select).not.toHaveBeenCalled();
        expect(useCueSelectionStore.getState().cueId).toBe(1);
        expect(useFacingKeyStore.getState().moveOpen).toBe(false);
        await press(keyAt(quiet.container, 12), "Enter");
        expect(useFacingKeyStore.getState().moveOpen).toBe(true);
        useFacingKeyStore.getState().target(null);
        cleanup();
        const all = renderLane(shared(), { selectedIds: [1, 2] });
        await press(keyAt(all.container, 12), "Enter");
        expect(useFacingKeyStore.getState().moveOpen).toBe(true);
        expect(useFacingKeyStore.getState().cueIds).toEqual([1, 2]);
    });

    it("with only one of a count's groups selected, the diamond is theirs and Enter opens Move for them", async () => {
        const { container } = renderLane(shared(), { selectedIds: [1] });
        // G2's change on the same count isn't the selection's, so the diamond is G1's alone
        expect(keyAt(container, 12).getAttribute("data-cues")).toBe("1");
        await press(keyAt(container, 12), "Enter");
        expect(select).not.toHaveBeenCalled();
        expect(useFacingKeyStore.getState().moveOpen).toBe(true);
        expect(
            document.querySelector('[data-testid="facing-move-popover"]')
                ?.textContent,
        ).toContain("Move G1");
    });

    it("leaves Space to Play: it doesn't select", async () => {
        const { container } = renderLane(shared(), { selectedIds: [] });
        await press(keyAt(container, 12), " ");
        await act(async () => {
            fireEvent.keyUp(keyAt(container, 12), { key: " " });
        });
        expect(select).not.toHaveBeenCalled();
    });

    // A count earlier or later is the keyframe commands' own keys, in the cue lane's scope
    // (#1493): the app's shortcuts run them on a focused diamond, and Alt+arrows still nudge the
    // selected marchers everywhere else
    describe("a count earlier or later (#1493)", () => {
        let nudged: ActionId[] = [];
        let stopNudge: (() => void)[] = [];
        beforeEach(() => {
            nudged = [];
            stopNudge = (
                [
                    "moveSelectedMarchersLeftFree",
                    "moveSelectedMarchersRightFree",
                    "moveSelectedMarchersRightFine",
                ] as const
            ).map((id) =>
                registerActionHandler(id, {
                    run: () => {
                        nudged.push(id);
                    },
                    isEnabled: () => true,
                }),
            );
        });
        afterEach(() => stopNudge.forEach((u) => u()));
        afterEach(() => useShortcutOverridesStore.setState({ overrides: {} }));
        // The user's keys, as Settings saves them: the dispatcher and the lane both read them
        const withShortcuts = (overrides: ShortcutOverrides = {}) => {
            useShortcutOverridesStore.setState({ overrides });
            const lane = renderLane(shared(), { selectedIds: [] });
            render(<ShortcutDispatcher />);
            return lane;
        };
        const pressOn = async (
            target: HTMLElement,
            key: string,
            extra = {},
        ) => {
            target.focus();
            await press(target, key, extra);
        };

        it("moves the focused diamond with Alt+arrows, through the keyframe commands", async () => {
            const { container } = withShortcuts();
            await pressOn(keyAt(container, 12), "ArrowRight", {
                altKey: true,
            });
            expect(ran).toEqual([{ id: "cueMoveLater", args: undefined }]);
            expect(useFacingKeyStore.getState().cueIds).toEqual([1, 2]);
            await pressOn(keyAt(container, 20), "ArrowLeft", { altKey: true });
            expect(ran.at(-1)?.id).toBe("cueMoveEarlier");
            expect(useFacingKeyStore.getState().cueIds).toEqual([3]);
            // Never the marchers' nudge on the same keys
            expect(nudged).toEqual([]);
        });

        it("leaves Alt+arrows to the marchers' nudge off a diamond", async () => {
            withShortcuts();
            await press(document.body, "ArrowRight", { altKey: true });
            expect(nudged).toEqual(["moveSelectedMarchersRightFree"]);
            expect(ran).toEqual([]);
        });

        it("moves with the key it's rebound to; Alt+arrows then do nothing on a diamond", async () => {
            const { container } = withShortcuts({
                cueMoveLater: ["Shift+ArrowRight"],
            });
            await pressOn(keyAt(container, 12), "ArrowRight", {
                altKey: true,
            });
            expect(ran).toEqual([]);
            await pressOn(keyAt(container, 12), "ArrowRight", {
                shiftKey: true,
            });
            expect(ran).toEqual([{ id: "cueMoveLater", args: undefined }]);
            // The marchers' nudge keeps its own keys off a diamond
            expect(nudged).toEqual([]);
            keyAt(container, 12).blur();
            await press(document.body, "ArrowRight", { altKey: true });
            expect(nudged).toEqual(["moveSelectedMarchersRightFree"]);
        });
    });

    it("asks a count with F2, says where it lands as you type, and moves it on Enter", async () => {
        const { container } = renderLane(shared(), { selectedIds: [] });
        keyAt(container, 12).focus();
        await press(keyAt(container, 12), "F2");
        const input = document.querySelector<HTMLInputElement>(
            '[data-testid="facing-move-input"]',
        )!;
        expect(input).not.toBeNull();
        expect(document.activeElement).toBe(input);
        const status = () =>
            document.querySelector('[data-testid="facing-move-status"]')!
                .textContent;
        await act(async () => {
            fireEvent.change(input, { target: { value: "+2" } });
        });
        expect(status()).toBe("Lands on Count 14");
        await act(async () => {
            fireEvent.change(input, { target: { value: "99" } });
        });
        await press(input, "Enter");
        expect(status()).toBe("No such count in this show");
        expect(ran).toEqual([]);
        await act(async () => {
            fireEvent.change(input, { target: { value: "16" } });
        });
        await press(input, "Enter");
        expect(ran).toEqual([{ id: "cueMoveToCount", args: { count: 16 } }]);
        expect(useFacingKeyStore.getState().moveOpen).toBe(false);
    });

    it("names its keyframe on a click, and a group's bar names the picked cue instead", async () => {
        const { container } = renderLane(shared(), { selectedIds: [1] });
        await clickAt(keyAt(container, 12), 500);
        expect(useFacingKeyStore.getState().cueIds).toEqual([1]);
        await clickAt(
            container.querySelector(
                '[data-testid="facing-lane-hold"][data-cue-id="3"]',
            )!,
            500,
        );
        expect(useFacingKeyStore.getState().cueIds).toBeNull();
        expect(useCueSelectionStore.getState().cueId).toBe(3);
    });
});

describe("Move to count from a diamond's menu (#1381 review)", () => {
    const shared = () => [
        cue(1, 12, "side2", { marcherIds: [1], transition: 5 }),
        cue(2, 12, "back", { marcherIds: [2] }),
        cue(3, 20, "front", { marcherIds: [1] }),
    ];
    let unregister: (() => void)[] = [];
    beforeEach(() => {
        setActiveFieldEditor({ select: vi.fn() } as unknown as FieldEditor);
        useFacingKeyStore.setState({
            cueIds: null,
            refs: null,
            moveOpen: false,
        });
        unregister = [
            registerActionHandler("cueMoveToCount", {
                run: () => useFacingKeyStore.getState().openMove(),
                isEnabled: () => true,
            }),
        ];
    });
    afterEach(() => {
        setActiveFieldEditor(null);
        unregister.forEach((u) => u());
    });
    for (const [how, count, menu] of [
        ["one change", 20, "facing-menu"],
        ["a shared diamond", 12, "facing-key-menu"],
    ] as const)
        for (const fromKeys of [true, false])
            it(`keeps the field open and focused on ${how} (${fromKeys ? "Shift+F10" : "right-click"})`, async () => {
                const { container } = renderLane(shared(), {
                    selectedIds: [],
                });
                const key = container.querySelector<HTMLElement>(
                    `[data-testid="facing-lane-key"][data-count="${count}"]`,
                )!;
                key.focus();
                await act(async () => {
                    if (fromKeys)
                        fireEvent.keyDown(key, { key: "F10", shiftKey: true });
                    else
                        fireEvent.contextMenu(key, {
                            clientX: 300,
                            clientY: 10,
                        });
                });
                const item = document.querySelector<HTMLElement>(
                    `[data-testid="${menu}-cueMoveToCount"]`,
                );
                expect(item).not.toBeNull();
                await act(async () => {
                    fireEvent.click(item!);
                });
                await act(async () => {
                    await new Promise((r) => setTimeout(r, 100));
                });
                expect(useFacingKeyStore.getState().moveOpen).toBe(true);
                expect(
                    document.querySelector(
                        '[data-testid="facing-move-popover"]',
                    ),
                ).not.toBeNull();
                expect(
                    document.activeElement?.getAttribute("data-testid"),
                ).toBe("facing-move-input");
            });
});
