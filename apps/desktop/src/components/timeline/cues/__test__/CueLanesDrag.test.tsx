import { useMemo, type ReactNode } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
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
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { buildRowTree } from "@/cues/rows/rowTree";
import { useKindHistory } from "@/cues/rows/useKindHistory";
import { compileShowCues } from "@/cues/showCues";
import type { EditorCues } from "@/cues/useShowCues";
import { flagCueValues, type ShowFlag } from "@/showAssets/flags";
import {
    notifyActionHandlersChanged,
    registerActionHandler,
} from "@/shortcuts/registry";
import { useCueRowsStore } from "@/stores/CueRowsStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useTimelinePointer } from "../../TimelinePrimitives";
import type { TimelineBeatRange } from "../../TimelineViewModel";
import {
    CueLanesHost,
    laneModel,
    rosterFor,
    type ValueLaneKind,
} from "../CueLanes";

/**
 * Pressing and dragging a block backed by one cue (docs/timeline/ui.md, UI-30, UI-36, UI-39,
 * UI-43): a press picks it, and once picked it is moved and its start, end and lead-in dragged. 16 px a
 * count, four counts a measure, page flags every 8; beat ids are 100 + count.
 */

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
const marcher = (id: number, section: string, prefix: string) =>
    ({
        id,
        section,
        drill_prefix: prefix,
        drill_order: id,
        name: "",
        type: "marcher",
    }) as unknown as Marcher;
const MARCHERS = [
    marcher(1, "Trumpet", "T"),
    marcher(2, "Trumpet", "T"),
    marcher(3, "Color Guard", "G"),
    marcher(4, "Color Guard", "G"),
];
const TRUMPETS = [1, 2];
const GUARD = [3, 4];
const cue = (
    id: number,
    count: number,
    value: string,
    marcherIds: number[],
    over: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id,
    type: "position",
    beatId: 100 + count,
    value: `builtin:${value}`,
    settings: {},
    length: null,
    transition: null,
    marcherIds,
    label: null,
    notes: null,
    createdAt: `2026-11-24 10:00:0${id}`,
    updatedAt: "",
    ...over,
});
/**
 * An Equipment cue for the guard. A Sabre, not a Flag, is what follows the Rifle here: the flag
 * is the guard's own, and a cue back to it is a quiet mark, not a block.
 */
const carry = (id: number, count: number, value: string) =>
    cue(id, count, `equipment.${value}`, GUARD, { type: "equipment" });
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

interface LaneOptions {
    selectedIds?: readonly number[];
    flags?: ShowFlag[];
    onSeek?: (beat: number) => void;
    onSelectRange?: (range: TimelineBeatRange) => void;
}

/** One lane, its tab closed: one row about the selection */
function Lane({
    kind,
    show,
    selectedIds,
    onSelectRange,
}: {
    kind: ValueLaneKind;
    show: EditorCues;
    selectedIds: readonly number[];
    onSelectRange?: (range: TimelineBeatRange) => void;
}) {
    const history = useKindHistory(kind, show);
    const roster = useMemo(() => rosterFor(show.marchers, []), [show.marchers]);
    const tree = useMemo(() => buildRowTree(roster), [roster]);
    const model = useMemo(
        () =>
            laneModel({
                kind,
                shown: true,
                open: false,
                view: "rows",
                empty: false,
                history,
                roster,
                tree,
                opened: {},
                selectedIds,
                list: undefined,
                room: 8,
                map: true,
            }),
        [kind, history, roster, tree, selectedIds],
    );
    return (
        <CueLanesHost
            geometry={{
                top: 0,
                width: 2000,
                pixelsPerBeat: PPB,
                beatCount: beats.length,
                // What the timeline hands the lanes: page flags and downbeats together
                snapBeats,
                pageBeats,
                downbeats,
                leadingInset: 0,
                onSelectRange,
            }}
            lanes={[model]}
            tops={[0]}
            facing={() => null}
            show={show}
            beats={beats}
        />
    );
}

function renderLane(
    kind: ValueLaneKind,
    cues: DatabaseCue[],
    options: LaneOptions = {},
) {
    const flags = options.flags ?? [];
    const values = flagCueValues(flags);
    const show = {
        ...compileShowCues(MARCHERS, beats, cues, values),
        cues,
        marchers: MARCHERS,
        flags,
        values,
        propIds: new Set<number>(),
    } as unknown as EditorCues;
    return render(
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={new QueryClient()}>
                <Surface onSeek={options.onSeek ?? (() => {})}>
                    <Lane
                        kind={kind}
                        show={show}
                        // The guard is selected unless a test says who is: the row is theirs
                        selectedIds={options.selectedIds ?? GUARD}
                        onSelectRange={options.onSelectRange}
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

/**
 * Picks cue `id`'s block, as a click on it does. Only a picked block has edges and is dragged
 * (UI-43): a press on one that isn't picked never moves its cue.
 */
async function pick(container: HTMLElement, lane: string, id: number) {
    const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
    await act(async () => {
        fireEvent.pointerDown(blockOf(container, lane, id)!, {
            ...pointer,
            clientX: 500,
        });
        fireEvent.pointerUp(window, { ...pointer, clientX: 500 });
    });
}

/** The block backed by cue `id` in `lane` */
const blockOf = (container: HTMLElement, lane: string, id: number) =>
    container.querySelector<HTMLElement>(
        `[data-testid="${lane}-lane-block"][data-cue-ids="${id}"]`,
    );
const q = (container: HTMLElement, lane: string, part: string) =>
    container.querySelector<HTMLElement>(
        `[data-testid="${lane}-lane-${part}"]`,
    );
const edge = (container: HTMLElement, id: number, side: "start" | "end") =>
    blockOf(container, "equipment", id)!.querySelector(
        `[data-testid="equipment-lane-cue-${side}"]`,
    )!;
const leadStarts = (container: HTMLElement, lane: string) => [
    ...container.querySelectorAll<HTMLElement>(
        `[data-testid="${lane}-lane-cue-lead-start"]`,
    ),
];
const lastChange = (id: number) =>
    written.at(-1)?.modifiedCues?.find((c) => c.id === id);

beforeAll(async () => {
    await tolgee.run();
    HTMLElement.prototype.setPointerCapture ??= () => {};
    // jsdom has no PointerEvent: without it a pointer event carries no button or clientX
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
    useCueRowsStore.getState().reset();
    useIsPlayingStore.setState({ isPlaying: false });
    // The playhead on a page's end, as after clicking the page: on a downbeat
    useTimelineSelectionStore.setState({ playheadBeat: spec(8) });
});
afterEach(cleanup);

describe("dragging a block's edge in the Equipment lane (#992 follow-up)", () => {
    // The simulated users' finding: drags landed on the nearest downbeat or the playhead, not
    // where they were dropped
    it.each([
        [32, 2],
        [48, 3],
        [-32, -2],
        [16, 1],
    ])(
        "an end-edge drag of %i px (16 px a count) moves the end %i counts",
        async (dx, counts) => {
            // The Sabre lasts from count 12 to the show's end; the Rifle from 4 to 12
            const { container } = renderLane("equipment", [
                carry(1, 4, "rifle"),
                carry(2, 12, "sabre"),
            ]);
            await pick(container, "equipment", 1);
            await dragBy(edge(container, 1, "end"), dx);
            const end = 12 + counts;
            // Past the next lasting cue it stays lasting; before it, a momentary cue to the new end
            const length = end >= 12 ? null : end - 4;
            if (length === null) expect(written).toEqual([]);
            else
                expect(written.at(-1)?.modifiedCues).toEqual(
                    expect.arrayContaining([
                        expect.objectContaining({ id: 1, length }),
                    ]),
                );
        },
    );

    it("a start-edge drag of 32 px moves the start 2 counts, not onto the nearest line", async () => {
        const { container } = renderLane("equipment", [
            carry(1, 4, "rifle"),
            carry(2, 12, "sabre"),
        ]);
        await pick(container, "equipment", 2);
        await dragBy(edge(container, 2, "start"), 32);
        expect(lastChange(2)).toMatchObject({ id: 2, beatId: 100 + 14 });
    });

    it("a start-edge drag of 16 px doesn't snap back to where it started", async () => {
        const { container } = renderLane("equipment", [
            carry(1, 4, "rifle"),
            carry(2, 12, "sabre"),
        ]);
        await pick(container, "equipment", 2);
        await dragBy(edge(container, 2, "start"), 16);
        expect(lastChange(2)).toMatchObject({ id: 2, beatId: 100 + 13 });
    });

    it("a body drag of 32 px moves a picked cue 2 counts", async () => {
        const { container } = renderLane("equipment", [
            carry(1, 4, "rifle"),
            carry(2, 20, "sabre"),
        ]);
        await pick(container, "equipment", 1);
        await dragBy(blockOf(container, "equipment", 1)!, 32);
        expect(lastChange(1)).toMatchObject({ id: 1, beatId: 100 + 6 });
    });

    it("a drag on a block that isn't picked picks it and never moves its cue (UI-43)", async () => {
        const { container } = renderLane("equipment", [
            carry(1, 4, "rifle"),
            carry(2, 20, "sabre"),
        ]);
        // No edge to catch by accident either
        expect(q(container, "equipment", "cue-start")).toBeNull();
        expect(q(container, "equipment", "cue-end")).toBeNull();
        await dragBy(blockOf(container, "equipment", 1)!, 32);
        expect(written).toEqual([]);
        expect(useCueSelectionStore.getState().cueId).toBe(1);
    });

    it("takes no drag while the show plays: a press only picks", async () => {
        useIsPlayingStore.setState({ isPlaying: true });
        const { container } = renderLane("equipment", [
            carry(1, 4, "rifle"),
            carry(2, 20, "sabre"),
        ]);
        expect(q(container, "equipment", "cue-start")).toBeNull();
        await dragBy(blockOf(container, "equipment", 1)!, 32);
        expect(written).toEqual([]);
        expect(useCueSelectionStore.getState().cueId).toBe(1);
    });
});

describe("right-clicking a block (#992 follow-up)", () => {
    // The simulated users' finding: a right-click on a bar nobody had picked opened its menu
    // with every edit greyed out ("Pick a cue in the Equipment lane first"), as the menu was
    // drawn before the pick reached the commands
    it("picks the cue under the pointer, and its menu follows the commands as they catch up", async () => {
        let ready = false;
        const unregister = registerActionHandler("cueDelete", {
            run: () => {},
            isEnabled: () => ready,
            disabledReason: () => "Pick a cue in the Equipment lane first",
        });
        try {
            const { container, getByTestId } = renderLane("equipment", [
                carry(1, 4, "rifle"),
                carry(2, 12, "sabre"),
            ]);
            await act(async () => {
                fireEvent.contextMenu(blockOf(container, "equipment", 2)!, {
                    clientX: 300,
                    clientY: 30,
                });
            });
            expect(useCueSelectionStore.getState().cueId).toBe(2);
            // Named for what it sets, so it's plain which cue it is
            expect(getByTestId("cue-menu-heading").textContent).toMatch(
                /^Sabre · /,
            );
            const remove = getByTestId("cue-menu-cueDelete");
            expect(remove.getAttribute("aria-disabled")).toBe("true");
            // The commands see the pick a moment later, and say so
            await act(async () => {
                ready = true;
                notifyActionHandlersChanged();
            });
            expect(
                getByTestId("cue-menu-cueDelete").getAttribute("aria-disabled"),
            ).toBeNull();
        } finally {
            unregister();
        }
    });
});

describe("clicking in the Equipment lane (#1288 follow-up)", () => {
    const mouse = { pointerId: 1, pointerType: "mouse", button: 0 };
    /** A press and release at `clientX` without moving, as a click */
    async function clickAt(target: Element, clientX: number) {
        await act(async () => {
            fireEvent.pointerDown(target, { ...mouse, clientX });
        });
        await act(async () => {
            fireEvent.pointerUp(target, { ...mouse, clientX });
            fireEvent.pointerUp(window, { ...mouse, clientX });
        });
    }

    it("a click on empty lane space moves the playhead there, as on the audio lane", async () => {
        const onSeek = vi.fn();
        const { container } = renderLane(
            "equipment",
            [carry(1, 4, "rifle"), carry(2, 40, "sabre")],
            { onSeek },
        );
        // The timeline's own beats (view beats: count c is view beat c), 3 counts from any line
        await clickAt(q(container, "equipment", "main")!, 23 * PPB);
        expect(onSeek).toHaveBeenCalled();
        expect(onSeek.mock.calls.at(-1)?.[0]).toBe(23);
    });

    it("a drag on a block's edge doesn't move the playhead", async () => {
        const onSeek = vi.fn();
        const onSelectRange = vi.fn();
        const { container } = renderLane(
            "equipment",
            [carry(1, 4, "rifle"), carry(2, 12, "sabre")],
            { onSeek, onSelectRange },
        );
        await pick(container, "equipment", 1);
        await dragBy(edge(container, 1, "end"), -32);
        expect(written.length).toBe(1);
        expect(onSeek).not.toHaveBeenCalled();
        expect(onSelectRange).not.toHaveBeenCalled();
    });

    it("a click on a block picks its cue, and selects no counts: the playhead never goes to the cue's end (UI-43)", async () => {
        const onSeek = vi.fn();
        const onSelectRange = vi.fn();
        const { container } = renderLane(
            "equipment",
            [carry(1, 4, "rifle"), carry(2, 12, "sabre")],
            { onSeek, onSelectRange },
        );
        await clickAt(blockOf(container, "equipment", 1)!, spec(6) * PPB);
        expect(useCueSelectionStore.getState().cueId).toBe(1);
        // Picked, a second click on it leaves the counts alone too
        await clickAt(blockOf(container, "equipment", 1)!, spec(6) * PPB);
        expect(onSelectRange).not.toHaveBeenCalled();
        expect(onSeek).not.toHaveBeenCalled();
        expect(written).toEqual([]);
    });
});

describe("a cue that sets what its people already hold (UI-39)", () => {
    const markOf = (container: HTMLElement, id: number) => {
        const block = blockOf(container, "equipment", id)!;
        return {
            from: Number(block.dataset.from),
            width: block.style.width,
            label: block.textContent,
        };
    };

    it("is a thin mark on its own count where it sets their own equipment, not where the stretch starts", () => {
        // The guard's own is the flag: they hold it from the start, and cue 1 sets it on count 8
        const { container } = renderLane("equipment", [
            carry(1, 8, "flag"),
            carry(2, 24, "rifle"),
        ]);
        expect(markOf(container, 1)).toEqual({
            from: 8,
            width: "7px",
            label: "",
        });
    });

    it("is a thin mark inside the block of the cue that made the change, which is picked alone", async () => {
        // The Rifle from count 4; cue 2 gives them the Rifle again on count 20, changing nothing
        const { container } = renderLane("equipment", [
            carry(1, 4, "rifle"),
            carry(2, 20, "rifle"),
        ]);
        const made = blockOf(container, "equipment", 1)!;
        expect([made.dataset.from, made.dataset.to]).toEqual(["4", "48"]);
        expect(markOf(container, 2)).toEqual({
            from: 20,
            width: "7px",
            label: "",
        });
        // A press on the block picks the cue that started it, and on the mark the later one
        await act(async () => {
            fireEvent.pointerDown(made, { pointerId: 1, button: 0 });
            fireEvent.pointerUp(window, { pointerId: 1, button: 0 });
        });
        expect(useCueSelectionStore.getState().cueId).toBe(1);
        expect(useCueSelectionStore.getState().alike).toEqual([]);
        await act(async () => {
            fireEvent.pointerDown(blockOf(container, "equipment", 2)!, {
                pointerId: 1,
                button: 0,
            });
            fireEvent.pointerUp(window, { pointerId: 1, button: 0 });
        });
        expect(useCueSelectionStore.getState().cueId).toBe(2);
    });

    it("has no mark under a move: the move is drawn over that count and takes its press", () => {
        // The Rifle again on count 20, in the middle of a three-count Sabre toss from 19
        const { container } = renderLane("equipment", [
            carry(1, 4, "rifle"),
            carry(2, 20, "rifle"),
            cue(3, 19, "equipment.sabre", GUARD, {
                type: "equipment",
                length: 3,
            }),
        ]);
        const toss = blockOf(container, "equipment", 3)!;
        expect([
            toss.dataset.layer,
            toss.dataset.from,
            toss.dataset.to,
        ]).toEqual(["moves", "19", "22"]);
        expect(blockOf(container, "equipment", 2)).toBeNull();
    });
});

describe("a show flag on its block (fork #985)", () => {
    const OPENER: ShowFlag = {
        value: `library:opener@${"a".repeat(64)}`,
        id: "opener",
        name: "Opener red",
        shape: "swing",
        artwork: "c".repeat(64),
        width: 600,
        height: 400,
        thumbnail: undefined,
    };

    it("has its picture before its name, and a catalog item has none", () => {
        const { container } = renderLane(
            "equipment",
            [
                { ...carry(1, 0, "flag"), value: OPENER.value },
                carry(2, 12, "rifle"),
            ],
            { flags: [OPENER] },
        );
        const label = (id: number) =>
            blockOf(container, "equipment", id)!.querySelector(
                '[data-testid="equipment-lane-block-label"]',
            )!;
        expect(label(1).textContent).toBe("Opener red");
        // A flag stored without a picture shows the Flag icon in its place
        expect(label(1).querySelector("svg, img")).not.toBeNull();
        expect(label(2).querySelector("svg, img")).toBeNull();
        expect(label(2).textContent).toBe("Rifle");
    });
});

describe("a lasting cue's lead-in in the Position lane (UI-36)", () => {
    it("draws the counts the change takes in front of the block, in its color", () => {
        const { container } = renderLane(
            "position",
            [cue(1, 12, "horn.down", TRUMPETS, { transition: 5 })],
            { selectedIds: TRUMPETS },
        );
        const block = blockOf(container, "position", 1)!;
        const lead = q(container, "position", "cue-lead")!;
        expect(block.getAttribute("aria-label")).toContain("Horns down");
        expect(lead.getAttribute("data-counts")).toBe("4");
        // Four counts wide, ending where the block starts
        expect(lead.style.width).toBe(`${4 * PPB}px`);
        expect(parseFloat(lead.style.left) + 4 * PPB).toBe(
            parseFloat(block.style.left),
        );
        // It lasts until the next cue: no end to drag
        expect(q(container, "position", "cue-end")).toBeNull();
    });

    it("has no lead-in for a snap, and still a handle to pull one out", async () => {
        const { container } = renderLane(
            "position",
            [cue(1, 12, "horn.down", TRUMPETS)],
            { selectedIds: TRUMPETS },
        );
        expect(q(container, "position", "cue-lead")).toBeNull();
        // The handle is a picked block's (UI-43)
        expect(leadStarts(container, "position")).toEqual([]);
        await pick(container, "position", 1);
        const [handle] = leadStarts(container, "position");
        expect(handle!.getAttribute("aria-label")).toBe(
            "Drag to set where the change starts",
        );
        await dragBy(handle!, -32);
        // Two counts of change land on the third
        expect(lastChange(1)).toEqual({ id: 1, transition: 3 });
    });

    it.each([
        [-32, 7],
        [32, 3],
        // Pulled in all the way: a snap, which is Horns down's own and so stored as none
        [64, null],
        [200, null],
    ])(
        "a drag of its start by %i px stores a transition of %s",
        async (dx, transition) => {
            const { container } = renderLane(
                "position",
                [cue(1, 12, "horn.down", TRUMPETS, { transition: 5 })],
                { selectedIds: TRUMPETS },
            );
            await pick(container, "position", 1);
            await dragBy(leadStarts(container, "position")[0]!, dx);
            expect(lastChange(1)).toEqual({ id: 1, transition });
        },
    );

    it("never starts before the cue before it", async () => {
        const { container } = renderLane(
            "position",
            [
                cue(1, 12, "horn.down", TRUMPETS, { transition: 3 }),
                cue(2, 8, "horn.trail", TRUMPETS),
            ],
            { selectedIds: TRUMPETS },
        );
        await pick(container, "position", 1);
        const handle = leadStarts(container, "position").find(
            (el) =>
                parseFloat(el.style.left) >
                parseFloat(blockOf(container, "position", 2)!.style.left),
        )!;
        await dragBy(handle, -400);
        // Back to count 8, where Trail starts: four counts before its own
        expect(lastChange(1)).toEqual({ id: 1, transition: 5 });
    });

    it("moves with its lead-in when the block is dragged", async () => {
        const { container } = renderLane(
            "position",
            [cue(1, 12, "horn.down", TRUMPETS, { transition: 5 })],
            { selectedIds: TRUMPETS },
        );
        await pick(container, "position", 1);
        await dragBy(blockOf(container, "position", 1)!, 32);
        expect(lastChange(1)).toEqual({ id: 1, beatId: 100 + 14 });
    });

    it("draws a kneel's own two counts in the Posture lane", () => {
        const { container } = renderLane(
            "posture",
            [
                cue(1, 12, "posture.kneel", TRUMPETS, { type: "posture" }),
                cue(2, 24, "posture.neutral", TRUMPETS, { type: "posture" }),
            ],
            { selectedIds: TRUMPETS },
        );
        expect(
            q(container, "posture", "cue-lead")!.getAttribute("data-counts"),
        ).toBe("2");
        expect(
            blockOf(container, "posture", 1)!.getAttribute("aria-label"),
        ).toContain("Kneel");
        // Standing again is the home value: a small mark to pick, with no fill and no label
        const stand = blockOf(container, "posture", 2)!;
        expect(parseFloat(stand.style.width)).toBeLessThan(PPB);
        expect(stand.textContent).toBe("");
        // Named as the value that was picked, never as going back to something (UI-41)
        const name = stand.getAttribute("aria-label")!;
        expect(name).toContain("Neutral");
        expect(name).not.toContain("Back to");
    });
});

describe("a toss or spin in the Position lane (UI-36)", () => {
    const toss = (over: Partial<DatabaseCue> = {}) =>
        cue(1, 12, "flag.toss1", GUARD, { length: 2, ...over });

    it("is a block of its own counts with an end to drag and no lead-in", async () => {
        const { container } = renderLane("position", [toss()], {
            selectedIds: GUARD,
        });
        const block = blockOf(container, "position", 1)!;
        expect(block.dataset.layer).toBe("moves");
        // Two counts, less the hairline that parts it from the next block
        expect(parseFloat(block.style.width)).toBeGreaterThan(2 * PPB - 3);
        expect(parseFloat(block.style.width)).toBeLessThanOrEqual(2 * PPB);
        expect(leadStarts(container, "position")).toEqual([]);
        // Its end is there to drag once it is picked (UI-43)
        expect(q(container, "position", "cue-end")).toBeNull();
        await pick(container, "position", 1);
        expect(leadStarts(container, "position")).toEqual([]);
        await dragBy(q(container, "position", "cue-end")!, 32);
        expect(lastChange(1)).toEqual({ id: 1, length: 4 });
    });

    it("stays a toss however far its end is dragged", async () => {
        const { container } = renderLane("position", [toss()], {
            selectedIds: GUARD,
        });
        await pick(container, "position", 1);
        await dragBy(q(container, "position", "cue-end")!, 2000);
        const change = lastChange(1)!;
        expect(change.length).not.toBeNull();
        expect(change.length).toBeGreaterThan(2);
    });

    it("has no Repeat handle and takes no Toss drag: both are in the toolbar (UI-39)", () => {
        useCueSelectionStore.getState().pick(toss());
        const { container } = renderLane("position", [toss()], {
            selectedIds: GUARD,
        });
        expect(q(container, "position", "repeat")).toBeNull();
        expect(q(container, "position", "toss-row")).toBeNull();
        expect(q(container, "position", "cue-arc")).toBeNull();
    });

    it("dims a toss the next one cuts short, and says why", () => {
        const { container } = renderLane(
            "position",
            [
                toss({ length: 6 }),
                cue(2, 14, "flag.dropSpin", GUARD, { length: 2 }),
            ],
            { selectedIds: GUARD },
        );
        const cut = blockOf(container, "position", 1)!;
        expect(cut.hasAttribute("data-flagged")).toBe(true);
        expect(cut.className).toContain("opacity-60");
        expect(cut.getAttribute("aria-label")).toContain(
            "The next toss or spin cuts it short.",
        );
        expect(
            blockOf(container, "position", 2)!.hasAttribute("data-flagged"),
        ).toBe(false);
    });

    it("dims the cue whose change the cue before it cuts", () => {
        const { container } = renderLane(
            "position",
            [
                cue(1, 12, "horn.down", TRUMPETS, { transition: 9 }),
                cue(2, 8, "horn.trail", TRUMPETS),
            ],
            { selectedIds: TRUMPETS },
        );
        const cut = blockOf(container, "position", 1)!;
        expect(cut.hasAttribute("data-flagged")).toBe(true);
        expect(cut.getAttribute("aria-label")).toContain("fewer counts");
    });
});
