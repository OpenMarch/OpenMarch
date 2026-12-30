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
import { compileShowCues } from "@/cues/showCues";
import { cueHistory, kindRows } from "@/cues/kindRows";
import { POSITION_GROUPS, sharedCarry } from "@/cues/libraryCues";
import { whoName } from "@/cues/whoName";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { useCueTossStore } from "@/cues/cueTossStore";
import { publishCueCommands } from "@/cues/latestCueCommands";
import type { CueCommands } from "@/cues/useCueCommands";
import { useWorkspaceModeStore } from "@/stores/WorkspaceModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { EquipmentLaneView } from "../EquipmentLane";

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
 * The Position and Posture lanes (UI-36) on the lane tests' timeline: 16 px a count, beat ids
 * 100 + count, spec beat 0 home. Two trumpets (1, 2) and two guard with flags (3, 4).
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
const spec = (count: number) => count + 1;
const pageBeats = [0, spec(8), spec(16), spec(24), spec(32), spec(40)];
const downbeats = Array.from({ length: 12 }, (_, m) => spec(m * 4));
const snapBeats = [...new Set([...pageBeats, ...downbeats])];

function renderLane(
    kind: "position" | "posture",
    cues: DatabaseCue[],
    selectedIds: number[],
    open = false,
) {
    const groups = {
        sections: [
            { name: "Trumpet", ids: TRUMPETS },
            { name: "Color Guard", ids: GUARD },
        ],
        tags: [],
    };
    const compiled = compileShowCues(MARCHERS, beats, cues);
    const show = {
        ...compiled,
        cues,
        marchers: MARCHERS,
        flags: [],
        values: [],
        propIds: new Set<number>(),
    };
    const rows = kindRows({
        type: kind,
        cues,
        history: cueHistory({
            type: kind,
            compiled: compiled.compiled,
            usual: compiled.usual,
        }),
        countOfBeat: compiled.countOfBeat,
        selectedIds,
        ...groups,
        // As the lane asks for its own rows: each thing held on rows of its own (UI-38)
        byHeld: {
            order: POSITION_GROUPS,
            of: (one, ids) =>
                sharedCarry(
                    compiled.compiled,
                    ids,
                    compiled.countOfBeat.get(one.beatId),
                ),
        },
    });
    return render(
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={new QueryClient()}>
                <EquipmentLaneView
                    kind={kind}
                    geometry={{
                        top: 0,
                        width: 2000,
                        pixelsPerBeat: PPB,
                        beatCount: beats.length,
                        snapBeats,
                        pageBeats,
                        downbeats,
                        leadingInset: 0,
                    }}
                    rows={rows}
                    show={show}
                    beats={beats}
                    open={open}
                    selectedIds={selectedIds}
                    groups={groups}
                    namer={(ids, label) =>
                        whoName({
                            ids,
                            marchers: MARCHERS,
                            label,
                            words: {
                                performers: (count) => `${count} performers`,
                            },
                        })
                    }
                />
            </QueryClientProvider>
        </TolgeeProvider>,
    );
}

/** Drags `handle` sideways by `dx` px, as a mouse does, and lets go */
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
const q = (container: HTMLElement, lane: string, part: string, cueId = 1) =>
    container.querySelector<HTMLElement>(
        part === "cue" || part === "cue-lead"
            ? `[data-testid="${lane}-lane-${part}"][data-cue-id="${cueId}"]`
            : `[data-testid="${lane}-lane-cue"][data-cue-id="${cueId}"] [data-testid="${lane}-lane-${part}"]`,
    );
/** The lead-in's handle sits in front of the bar, not inside it */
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
    useTimelineSelectionStore.setState({ playheadBeat: spec(40) });
});
afterEach(() => {
    cleanup();
    useCueTossStore.setState({ on: false, rotations: 1 });
    useWorkspaceModeStore.setState({ workMode: "write" });
    publishCueCommands(null);
});

describe("a lasting cue's lead-in in the Position lane (UI-36)", () => {
    it("draws the counts the change takes in front of the bar, in its color", () => {
        const { container } = renderLane(
            "position",
            [cue(1, 12, "horn.down", TRUMPETS, { transition: 5 })],
            TRUMPETS,
        );
        const bar = q(container, "position", "cue")!;
        const lead = q(container, "position", "cue-lead")!;
        expect(bar.getAttribute("data-lead")).toBe("4");
        expect(bar.getAttribute("data-holds")).toBe("pose1");
        expect(bar.getAttribute("aria-label")).toContain("Horns down");
        expect(lead.getAttribute("data-counts")).toBe("4");
        // Four counts wide, ending where the bar starts
        expect(lead.style.width).toBe(`${4 * PPB}px`);
        expect(parseFloat(lead.style.left) + 4 * PPB).toBe(
            parseFloat(bar.style.left),
        );
        // It lasts until the next cue: no end to drag
        expect(q(container, "position", "cue-end")).toBeNull();
    });

    it("has no lead-in for a snap, and still a handle to pull one out", async () => {
        const { container } = renderLane(
            "position",
            [cue(1, 12, "horn.down", TRUMPETS)],
            TRUMPETS,
        );
        expect(q(container, "position", "cue-lead")).toBeNull();
        expect(q(container, "position", "cue")!.hasAttribute("data-lead")).toBe(
            false,
        );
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
                TRUMPETS,
            );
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
            TRUMPETS,
        );
        const handle = leadStarts(container, "position").find(
            (el) =>
                parseFloat(el.style.left) >
                parseFloat(q(container, "position", "cue", 2)!.style.left),
        )!;
        await dragBy(handle, -400);
        // Back to count 8, where Trail starts: four counts before its own
        expect(lastChange(1)).toEqual({ id: 1, transition: 5 });
    });

    it("moves with its lead-in when the bar is dragged", async () => {
        const { container } = renderLane(
            "position",
            [cue(1, 12, "horn.down", TRUMPETS, { transition: 5 })],
            TRUMPETS,
        );
        await dragBy(q(container, "position", "cue")!, 32);
        expect(lastChange(1)).toEqual({ id: 1, beatId: 100 + 14 });
    });

    it("draws a kneel's own two counts in the Posture lane", () => {
        const { container } = renderLane(
            "posture",
            [
                cue(1, 12, "posture.kneel", TRUMPETS, { type: "posture" }),
                cue(2, 24, "posture.neutral", TRUMPETS, { type: "posture" }),
            ],
            TRUMPETS,
        );
        expect(
            q(container, "posture", "cue-lead")!.getAttribute("data-counts"),
        ).toBe("2");
        expect(
            q(container, "posture", "cue")!.getAttribute("aria-label"),
        ).toContain("Kneel");
        // Standing again is a snap: a plain bar with no lead-in
        const stand = q(container, "posture", "cue", 2)!;
        expect(stand.getAttribute("data-holds")).toBe("pose0");
        expect(q(container, "posture", "cue-lead", 2)).toBeNull();
    });
});

describe("a toss or spin in the Position lane (UI-36)", () => {
    const toss = (over: Partial<DatabaseCue> = {}) =>
        cue(1, 12, "flag.toss1", GUARD, { length: 2, ...over });

    it("is a bar of its own counts with an end to drag and no lead-in", async () => {
        const { container } = renderLane("position", [toss()], GUARD);
        const bar = q(container, "position", "cue")!;
        // Two counts, less the hairline that parts it from the next bar
        expect(parseFloat(bar.style.width)).toBeGreaterThan(2 * PPB - 3);
        expect(parseFloat(bar.style.width)).toBeLessThanOrEqual(2 * PPB);
        expect(leadStarts(container, "position")).toEqual([]);
        await dragBy(q(container, "position", "cue-end")!, 32);
        expect(lastChange(1)).toEqual({ id: 1, length: 4 });
    });

    it("stays a toss however far its end is dragged", async () => {
        const { container } = renderLane("position", [toss()], GUARD);
        await dragBy(q(container, "position", "cue-end")!, 2000);
        const change = lastChange(1)!;
        expect(change.length).not.toBeNull();
        expect(change.length).toBeGreaterThan(2);
    });

    it("dims a toss the next one cuts short, and says why", () => {
        const { container } = renderLane(
            "position",
            [
                toss({ length: 6 }),
                cue(2, 14, "flag.dropSpin", GUARD, { length: 2 }),
            ],
            GUARD,
        );
        const cut = q(container, "position", "cue")!;
        expect(cut.hasAttribute("data-flagged")).toBe(true);
        expect(cut.className).toContain("opacity-60");
        expect(cut.getAttribute("aria-label")).toContain(
            "The next toss or spin cuts it short.",
        );
        expect(
            q(container, "position", "cue", 2)!.hasAttribute("data-flagged"),
        ).toBe(false);
    });

    it("dims the cue whose change the cue before it cuts", () => {
        const { container } = renderLane(
            "position",
            [
                cue(1, 12, "horn.down", TRUMPETS, { transition: 9 }),
                cue(2, 8, "horn.trail", TRUMPETS),
            ],
            TRUMPETS,
        );
        const cut = q(container, "position", "cue")!;
        expect(cut.hasAttribute("data-flagged")).toBe(true);
        expect(cut.getAttribute("aria-label")).toContain("fewer counts");
        // The change takes every count Trail had, so Trail has no bar to dim
        expect(q(container, "position", "cue", 2)).toBeNull();
    });
});

describe("a toss drawn as an arc (UI-38)", () => {
    const arcOf = (bar: HTMLElement) => bar.querySelector("svg");

    it("draws a toss from its release dot to its catch ring, and a spin as the pill it was", () => {
        const { container } = renderLane(
            "position",
            [
                cue(1, 12, "flag.toss1", GUARD, { length: 4 }),
                cue(2, 20, "flag.dropSpin", GUARD, { length: 4 }),
            ],
            GUARD,
        );
        const toss = q(container, "position", "cue")!;
        const spin = q(container, "position", "cue", 2)!;
        expect(toss.getAttribute("data-toss")).toBe("1×");
        const arc = arcOf(toss)!;
        // The release dot, filled, and the catch ring, open, at the two ends of the curve
        const [dot, ring] = [...arc.querySelectorAll("circle")];
        expect(dot!.getAttribute("fill")).toBe("currentColor");
        expect(ring!.getAttribute("class")).toContain("fill-bg-1");
        expect(Number(ring!.getAttribute("cx"))).toBeGreaterThan(
            Number(dot!.getAttribute("cx")) + 3 * PPB,
        );
        expect(arc.querySelector("path")!.getAttribute("d")).toMatch(/^M.+Q/);
        // No fill of its own: the arc is the cue, in the color its bar would be
        expect(toss.className).not.toMatch(/\bbg-(accent|yellow|green|red)/);
        // Its short name where there is room; the tooltip still says all of it
        expect(q(container, "position", "cue-value")!.textContent).toBe("1×");
        expect(toss.getAttribute("aria-label")).toContain("toss");
        // A drop spin stays in the hands: a filled pill with its name
        expect(spin.hasAttribute("data-toss")).toBe(false);
        expect(arcOf(spin)).toBeNull();
        expect(spin.className).toMatch(/\bbg-/);
    });

    it("names a double by its turns, and leaves the name off an arc with no room", () => {
        const rifles = [
            cue(9, 0, "equipment.rifle", GUARD, { type: "equipment" }),
            cue(1, 12, "rifle.toss2", GUARD, { length: 4 }),
            cue(2, 20, "rifle.toss1", GUARD, { length: 2 }),
        ];
        const { container } = renderLane("position", rifles, GUARD);
        expect(q(container, "position", "cue-value")!.textContent).toBe("2×");
        // Two counts are 32 px: too short for a name, and still an arc
        const short = q(container, "position", "cue", 2)!;
        expect(short.getAttribute("data-toss")).toBe("1×");
        expect(q(container, "position", "cue-value", 2)).toBeNull();
        expect(short.querySelector("svg")).not.toBeNull();
    });

    it("is still a bar: picked by a click, moved by a drag, its end dragged", async () => {
        const { container } = renderLane(
            "position",
            [cue(1, 12, "flag.toss1", GUARD, { length: 4 })],
            GUARD,
        );
        await dragBy(q(container, "position", "cue")!, 32);
        expect(lastChange(1)).toEqual({ id: 1, beatId: 100 + 14 });
        expect(useCueSelectionStore.getState().cueId).toBe(1);
        await dragBy(q(container, "position", "cue-end")!, 32);
        expect(lastChange(1)).toEqual({ id: 1, length: 6 });
    });

    it("stops a lead-in where the toss before it ends, not where it starts", async () => {
        const { container } = renderLane(
            "position",
            [
                cue(1, 12, "flag.toss1", GUARD, { length: 2 }),
                cue(2, 18, "flag.port", GUARD),
            ],
            GUARD,
        );
        const [handle] = leadStarts(container, "position");
        await dragBy(handle!, -400);
        // Back to count 14, where the toss is caught: four counts, and no further
        expect(lastChange(2)).toEqual({ id: 2, transition: 5 });
    });
});

describe("the Repeat handle (UI-37)", () => {
    const spin = (over: Partial<DatabaseCue> = {}) =>
        cue(1, 12, "flag.dropSpin", GUARD, { length: 2, ...over });
    const handle = (container: HTMLElement) =>
        container.querySelector<HTMLElement>(
            '[data-testid="position-lane-cue-repeat"]',
        );
    const ghosts = (container: HTMLElement) =>
        container.querySelectorAll(
            '[data-testid="position-lane-repeat-ghost"]',
        );
    const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };

    it("shows on the picked toss or spin only, just past its end", () => {
        const cues = [spin(), cue(2, 30, "flag.port", GUARD)];
        const { container, unmount } = renderLane("position", cues, GUARD);
        // Nothing is picked
        expect(handle(container)).toBeNull();
        unmount();
        useCueSelectionStore.getState().pick(cues[0]!);
        const picked = renderLane("position", cues, GUARD).container;
        const grip = handle(picked)!;
        const bar = q(picked, "position", "cue")!;
        expect(grip.getAttribute("aria-label")).toBe(
            "Drag to repeat it back to back",
        );
        expect(parseFloat(grip.style.left)).toBeGreaterThan(
            parseFloat(bar.style.left) + parseFloat(bar.style.width),
        );
        cleanup();
        // A lasting cue has nothing to repeat
        useCueSelectionStore.getState().pick(cues[1]!);
        expect(
            handle(renderLane("position", cues, GUARD).container),
        ).toBeNull();
    });

    it("has none where not even one more fits before their next cue", () => {
        const cues = [spin(), cue(2, 15, "flag.port", GUARD)];
        useCueSelectionStore.getState().pick(cues[0]!);
        expect(
            handle(renderLane("position", cues, GUARD).container),
        ).toBeNull();
    });

    it("writes a copy for each outline, back to back, as one write", async () => {
        const cues = [spin()];
        useCueSelectionStore.getState().pick(cues[0]!);
        const { container } = renderLane("position", cues, GUARD);
        await act(async () => {
            fireEvent.pointerDown(handle(container)!, {
                ...pointer,
                clientX: 500,
            });
        });
        // Three copies are 96 px: the pointer is past the middle of the third
        await act(async () => {
            fireEvent.pointerMove(window, { ...pointer, clientX: 500 + 90 });
        });
        expect(ghosts(container)).toHaveLength(3);
        expect(
            container.querySelector(
                '[data-testid="position-lane-repeat-label"]',
            )!.textContent,
        ).toBe("×4 · to Count 20"); // this harness names no pages, so a place is its count
        await act(async () => {
            fireEvent.pointerUp(window, { ...pointer, clientX: 500 + 90 });
        });
        expect(written).toHaveLength(1);
        expect(written[0]!.deletedCueIds).toEqual([]);
        expect(written[0]!.modifiedCues).toEqual([]);
        expect(
            written[0]!.newCues.map((c) => [c.beatId, c.value, c.length]),
        ).toEqual([
            [114, "builtin:flag.dropSpin", 2],
            [116, "builtin:flag.dropSpin", 2],
            [118, "builtin:flag.dropSpin", 2],
        ]);
        expect(ghosts(container)).toHaveLength(0);
    });

    it("stops before their next cue however far it is dragged", async () => {
        // Port on count 19: copies on 14 and 16 fit; one on 18 would run into it
        const cues = [spin(), cue(2, 19, "flag.port", GUARD)];
        useCueSelectionStore.getState().pick(cues[0]!);
        const { container } = renderLane("position", cues, GUARD);
        await dragBy(handle(container)!, 900);
        expect(written[0]!.newCues.map((c) => c.beatId)).toEqual([114, 116]);
    });

    it("writes nothing for a drag short of one copy, or one Escape ends", async () => {
        const cues = [spin()];
        useCueSelectionStore.getState().pick(cues[0]!);
        const { container } = renderLane("position", cues, GUARD);
        await dragBy(handle(container)!, 10);
        expect(written).toEqual([]);
        await act(async () => {
            fireEvent.pointerDown(handle(container)!, {
                ...pointer,
                clientX: 500,
            });
        });
        await act(async () => {
            fireEvent.pointerMove(window, { ...pointer, clientX: 600 });
        });
        expect(ghosts(container).length).toBeGreaterThan(0);
        await act(async () => {
            fireEvent.keyDown(window, { key: "Escape" });
        });
        expect(ghosts(container)).toHaveLength(0);
        await act(async () => {
            fireEvent.pointerUp(window, { ...pointer, clientX: 600 });
        });
        expect(written).toEqual([]);
    });

    it("repeats for only the selected part of a wider cue, as a copy does", async () => {
        const cues = [spin()];
        useCueSelectionStore.getState().pick(cues[0]!);
        const { container } = renderLane("position", cues, [3]);
        await dragBy(handle(container)!, 20);
        expect(
            written[0]!.newCues.map((c) => [c.beatId, c.marcherIds]),
        ).toEqual([[114, [3]]]);
    });
});

describe("the Toss tool in the Position lane (UI-38)", () => {
    const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
    /** Where count `count` is along the lane, in px (the lane starts at the window's left) */
    const x = (count: number) => count * PPB;
    const row = (container: HTMLElement) =>
        container.querySelector<HTMLElement>(
            '[data-testid="position-lane-toss-row"]',
        );
    const tossAt = vi.fn();
    const toolOn = () => {
        useWorkspaceModeStore.setState({ workMode: "animate" });
        useCueTossStore.setState({ on: true });
        tossAt.mockClear();
        publishCueCommands({ tossAt } as unknown as CueCommands);
    };

    it("takes no drag while the tool is off, outside Animate, or with nobody selected", () => {
        expect(row(renderLane("position", [], GUARD).container)).toBeNull();
        cleanup();
        useCueTossStore.setState({ on: true });
        expect(row(renderLane("position", [], GUARD).container)).toBeNull();
        cleanup();
        toolOn();
        expect(row(renderLane("position", [], []).container)).toBeNull();
        cleanup();
        expect(row(renderLane("position", [], GUARD).container)).not.toBeNull();
    });

    it("says what the row takes in an empty lane, in place of the lane's own hint", () => {
        const hint = (container: HTMLElement, id: string) =>
            container.querySelector(`[data-testid="position-lane-${id}"]`);
        const off = renderLane("position", [], GUARD).container;
        expect(hint(off, "empty")).not.toBeNull();
        expect(hint(off, "toss-hint")).toBeNull();
        cleanup();
        toolOn();
        const on = renderLane("position", [], GUARD).container;
        // The lane's hint would be in the press's way; the tool's is not (no pointer events)
        expect(hint(on, "empty")).toBeNull();
        expect(hint(on, "toss-hint")!.textContent).toBe(
            "Drag from the release count to the catch count",
        );
        expect(hint(on, "toss-hint")!.className).toContain(
            "pointer-events-none",
        );
        cleanup();
        // With a cue in the lane there is nothing to explain
        const full = renderLane(
            "position",
            [cue(1, 30, "flag.port", GUARD)],
            GUARD,
        ).container;
        expect(hint(full, "toss-hint")).toBeNull();
    });

    it("writes a toss from the count pressed to the count let go, with what it will be shown", async () => {
        toolOn();
        const { container } = renderLane("position", [], GUARD);
        await act(async () => {
            fireEvent.pointerDown(row(container)!, {
                ...pointer,
                clientX: x(20),
            });
        });
        await act(async () => {
            fireEvent.pointerMove(window, { ...pointer, clientX: x(23) + 3 });
        });
        const preview = container.querySelector(
            '[data-testid="position-lane-toss-preview"]',
        )!;
        expect(preview.getAttribute("data-from")).toBe("20");
        expect(preview.getAttribute("data-to")).toBe("23");
        expect(
            container.querySelector('[data-testid="position-lane-toss-label"]')!
                .textContent,
        ).toBe("Release Count 20 · catch Count 23 · 3 counts"); // no pages named here
        await act(async () => {
            fireEvent.pointerUp(window, { ...pointer, clientX: x(23) + 3 });
        });
        expect(tossAt.mock.calls).toEqual([[20, 3]]);
        expect(
            container.querySelector(
                '[data-testid="position-lane-toss-preview"]',
            ),
        ).toBeNull();
    });

    it("has a finger's height to press on a tablet, the row drawn no taller, and a press there is the row's", async () => {
        expect(
            renderLane("position", [], GUARD).container.querySelector(
                '[data-testid="position-lane-toss-reach"]',
            ),
        ).toBeNull();
        cleanup();
        toolOn();
        const { container } = renderLane("position", [], GUARD);
        const reach = container.querySelector<HTMLElement>(
            '[data-testid="position-lane-toss-reach"]',
        )!;
        const hit = reach.querySelector<HTMLElement>("[data-touch-hit]")!;
        // Only in the touch layout, 44 px high and centered on the 24 px row
        expect(hit.className).toContain("hidden");
        expect(hit.className).toContain("touch:block");
        expect(hit.style.height).toBe("44px");
        expect(hit.style.top).toBe("-10px");
        expect(row(container)!.style.height).toBe("24px");
        // Not the strip's own, and no bigger than a point: a press is never "right on" it
        expect(row(container)!.contains(hit)).toBe(false);
        expect(reach.className).toContain("size-0");
        // What it is measured to as drawn is the row
        expect(
            reach.querySelector<HTMLElement>("[data-touch-drawn]")!.style
                .height,
        ).toBe("24px");
        // A press the timeline hands it (a finger just off the row) draws a toss as the row does
        const finger = { pointerId: 1, pointerType: "touch", button: 0 };
        await act(async () => {
            fireEvent.pointerDown(hit, { ...finger, clientX: x(20) });
        });
        await act(async () => {
            fireEvent.pointerMove(window, { ...finger, clientX: x(22) + 20 });
        });
        await act(async () => {
            fireEvent.pointerUp(window, { ...finger, clientX: x(22) + 20 });
        });
        expect(tossAt.mock.calls).toEqual([[20, 3]]);
    });

    it("reads the same dragged from catch back to release, and never under a count", async () => {
        toolOn();
        const { container } = renderLane("position", [], GUARD);
        await act(async () => {
            fireEvent.pointerDown(row(container)!, {
                ...pointer,
                clientX: x(23),
            });
        });
        await act(async () => {
            fireEvent.pointerMove(window, { ...pointer, clientX: x(20) });
            fireEvent.pointerUp(window, { ...pointer, clientX: x(20) });
        });
        expect(tossAt.mock.calls).toEqual([[20, 3]]);
        tossAt.mockClear();
        // Dragged a few px: still one count
        await act(async () => {
            fireEvent.pointerDown(row(container)!, {
                ...pointer,
                clientX: x(20),
            });
        });
        await act(async () => {
            fireEvent.pointerMove(window, { ...pointer, clientX: x(20) + 6 });
            fireEvent.pointerUp(window, { ...pointer, clientX: x(20) + 6 });
        });
        expect(tossAt.mock.calls).toEqual([[20, 1]]);
    });

    it("writes a toss of its own counts for a click with no drag", async () => {
        toolOn();
        const { container } = renderLane("position", [], GUARD);
        await act(async () => {
            fireEvent.pointerDown(row(container)!, {
                ...pointer,
                clientX: x(20) - 2,
            });
        });
        // What the click would write shows at once: the library's two counts
        expect(
            container
                .querySelector('[data-testid="position-lane-toss-preview"]')!
                .getAttribute("data-to"),
        ).toBe("22");
        await act(async () => {
            fireEvent.pointerUp(window, { ...pointer, clientX: x(20) - 2 });
        });
        expect(tossAt.mock.calls).toEqual([[20, null]]);
    });

    it("says why where nobody selected can toss, and Escape ends the drag, not the tool", async () => {
        toolOn();
        const { container } = renderLane("position", [], TRUMPETS);
        await act(async () => {
            fireEvent.pointerDown(row(container)!, {
                ...pointer,
                clientX: x(20),
            });
        });
        expect(
            container.querySelector('[data-testid="position-lane-toss-label"]')!
                .textContent,
        ).toBe("Nobody selected holds a flag, rifle or sabre on this count");
        expect(
            container.querySelector(
                '[data-testid="position-lane-toss-preview"]',
            ),
        ).toBeNull();
        await act(async () => {
            fireEvent.keyDown(window, { key: "Escape" });
        });
        expect(
            container.querySelector('[data-testid="position-lane-toss-label"]'),
        ).toBeNull();
        await act(async () => {
            fireEvent.pointerUp(window, { ...pointer, clientX: x(20) });
        });
        expect(tossAt).not.toHaveBeenCalled();
        expect(useCueTossStore.getState().on).toBe(true);
    });

    it("leaves a toss already there its own press: it is picked, not drawn over", async () => {
        toolOn();
        const cues = [cue(1, 12, "flag.toss1", GUARD, { length: 4 })];
        const { container } = renderLane("position", cues, GUARD);
        const arc = q(container, "position", "cue")!;
        // Over the tool's strip
        expect(arc.className).toContain("z-[2]");
        await dragBy(arc, 0);
        expect(useCueSelectionStore.getState().cueId).toBe(1);
        expect(tossAt).not.toHaveBeenCalled();
    });
});

describe("a hand-picked row's name in the Position and Posture lanes (UI-38)", () => {
    /** Each part row's name as read, and what it is held by */
    const names = (container: HTMLElement, lane: string) =>
        [
            ...container.querySelectorAll<HTMLElement>(
                `[data-testid="${lane}-lane-part-name"]`,
            ),
        ].map((name) => [name.textContent, name.dataset.held]);
    // Guard 4 takes a rifle on count 4: a flag and a rifle after it
    const rifle = cue(90, 4, "equipment.rifle", [4], { type: "equipment" });

    it("is what they hold and how many they are, one row for each thing", () => {
        const cues = [
            rifle,
            cue(1, 12, "flag.toss1", [3], { length: 2 }),
            cue(2, 12, "rifle.toss1", [4], { length: 2 }),
            cue(3, 14, "rifle.toss1", [4], { length: 2 }),
            cue(4, 14, "flag.toss1", [3], { length: 2 }),
        ];
        const { container } = renderLane("position", cues, GUARD, true);
        expect(names(container, "position")).toEqual([
            ["Flag1", "flag"],
            ["Rifle1", "rifle"],
        ]);
        // The row says who: its bars don't each repeat it
        expect(
            container.querySelector('[data-testid="position-lane-cue-owner"]'),
        ).toBeNull();
    });

    it("counts everyone the row's cues are for, and then each bar says whose it is", () => {
        const cues = [
            cue(1, 12, "flag.toss1", [3], { length: 2 }),
            cue(2, 20, "flag.toss1", [4], { length: 2 }),
            cue(3, 28, "horn.down", [1]),
        ];
        const { container } = renderLane("position", cues, [], true);
        expect(names(container, "position")).toEqual([
            ["Horns1", "winds"],
            ["Flag2", "flag"],
        ]);
    });

    it("stays Hand-picked where a cue's performers hold different things", () => {
        const cues = [
            rifle,
            cue(1, 12, "posture.kneel", [3, 4, 1], { type: "posture" }),
            cue(2, 20, "posture.kneel", [3], { type: "posture" }),
        ];
        const { container } = renderLane("posture", cues, [], true);
        expect(names(container, "posture")).toEqual([
            ["Flag1", "flag"],
            ["Hand-picked", undefined],
        ]);
    });
});
