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
import { cueHistory, kindRows } from "@/cues/kindRows";
import { whoName } from "@/cues/whoName";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    notifyActionHandlersChanged,
    registerActionHandler,
} from "@/shortcuts/registry";
import { flagCueValues, type ShowFlag } from "@/showAssets/flags";
import { EquipmentLaneView } from "../EquipmentLane";
import { ROW_NAME_GAP } from "../cueLaneParts";
import { LANE_LABEL_INSET } from "../../TimelineBand";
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
const marcher = (id: number, section: string, prefix: string) =>
    ({
        id,
        section,
        drill_prefix: prefix,
        drill_order: id,
        name: "",
        type: "marcher",
    }) as unknown as Marcher;
const GUARD = [1, 2].map((id) => marcher(id, "Color Guard", "G"));
const cue = (
    id: number,
    count: number,
    value: string,
    marcherIds: number[] = [1, 2],
): DatabaseCue => ({
    id,
    type: "equipment",
    beatId: 100 + count,
    value: `builtin:equipment.${value}`,
    settings: {},
    length: null,
    transition: null,
    marcherIds,
    label: null,
    notes: null,
    createdAt: `2026-11-24 10:00:0${id}`,
    updatedAt: "",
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
        flags?: ShowFlag[];
        /** Who is selected: the lane's row is about them. Nobody: everyone */
        selectedIds?: number[];
        /** Whether the lane's tab is open, so its part rows show */
        open?: boolean;
        marchers?: Marcher[];
    } = {},
) {
    const marchers = timeline.marchers ?? GUARD;
    const selectedIds = timeline.selectedIds ?? [];
    const groups = {
        sections: [...new Set(marchers.map((m) => m.section))].map((name) => ({
            name,
            ids: marchers.filter((m) => m.section === name).map((m) => m.id),
        })),
        tags: [],
    };
    const flags = timeline.flags ?? [];
    const values = flagCueValues(flags);
    const compiled = compileShowCues(marchers, beats, cues, values);
    const show = {
        ...compiled,
        cues,
        marchers,
        flags,
        values,
        propIds: new Set<number>(),
    };
    const rows = kindRows({
        type: "equipment",
        cues,
        history: cueHistory({
            type: "equipment",
            compiled: compiled.compiled,
            usual: compiled.usual,
        }),
        countOfBeat: compiled.countOfBeat,
        selectedIds,
        ...groups,
    });
    const view = render(
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={new QueryClient()}>
                <Surface onSeek={timeline.onSeek ?? (() => {})}>
                    <EquipmentLaneView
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
                            onSelectRange: timeline.onSelectRange,
                        }}
                        rows={rows}
                        show={show}
                        beats={beats}
                        open={timeline.open ?? false}
                        selectedIds={selectedIds}
                        groups={groups}
                        namer={(ids, label) =>
                            whoName({
                                ids,
                                marchers,
                                label,
                                words: {
                                    performers: (count) =>
                                        `${count} performers`,
                                },
                            })
                        }
                    />
                </Surface>
            </QueryClientProvider>
        </TolgeeProvider>,
    );
    return view;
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

const edge = (container: HTMLElement, cueId: number, side: "start" | "end") =>
    container.querySelector(
        `[data-testid="equipment-lane-cue"][data-cue-id="${cueId}"] [data-testid="equipment-lane-cue-${side}"]`,
    )!;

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
    // The playhead on a page's end, as after clicking the page: on a downbeat
    useTimelineSelectionStore.setState({ playheadBeat: spec(8) });
});
afterEach(cleanup);

describe("dragging a cue bar's edge in the Equipment lane (#992 follow-up)", () => {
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
            // The Flag lasts from count 12 to the show's end; the Rifle from 4 to 12
            const { container } = renderLane([
                cue(1, 4, "rifle"),
                cue(2, 12, "flag"),
            ]);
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
        const { container } = renderLane([
            cue(1, 4, "rifle"),
            cue(2, 12, "flag"),
        ]);
        await dragBy(edge(container, 2, "start"), 32);
        expect(written.at(-1)?.modifiedCues).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ id: 2, beatId: 100 + 14 }),
            ]),
        );
    });

    it("a start-edge drag of 16 px doesn't snap back to where it started", async () => {
        const { container } = renderLane([
            cue(1, 4, "rifle"),
            cue(2, 12, "flag"),
        ]);
        await dragBy(edge(container, 2, "start"), 16);
        expect(written.at(-1)?.modifiedCues).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ id: 2, beatId: 100 + 13 }),
            ]),
        );
    });

    it("a body drag of 32 px moves the cue 2 counts", async () => {
        const { container } = renderLane([
            cue(1, 4, "rifle"),
            cue(2, 20, "flag"),
        ]);
        const bar = container.querySelector(
            '[data-testid="equipment-lane-cue"][data-cue-id="1"]',
        )!;
        await dragBy(bar, 32);
        expect(written.at(-1)?.modifiedCues).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ id: 1, beatId: 100 + 6 }),
            ]),
        );
    });
});

describe("right-clicking a cue bar (#992 follow-up)", () => {
    // The simulated users' finding: a right-click on a bar nobody had picked opened its menu
    // with every edit greyed out ("Pick a cue in the Equipment lane first"), as the menu was
    // drawn before the pick reached the commands
    it("picks the bar under the pointer, and its menu follows the commands as they catch up", async () => {
        let ready = false;
        const unregister = registerActionHandler("cueDelete", {
            run: () => {},
            isEnabled: () => ready,
            disabledReason: () => "Pick a cue in the Equipment lane first",
        });
        try {
            const { container, getByTestId } = renderLane([
                cue(1, 4, "rifle"),
                cue(2, 12, "flag"),
            ]);
            const flag = container.querySelector(
                '[data-testid="equipment-lane-cue"][data-cue-id="2"]',
            )!;
            await act(async () => {
                fireEvent.contextMenu(flag, { clientX: 300, clientY: 30 });
            });
            expect(useCueSelectionStore.getState().cueId).toBe(2);
            // Named for what it sets, so it's plain which cue it is
            expect(getByTestId("cue-menu-heading").textContent).toMatch(
                /^Flag · /,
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
            [cue(1, 4, "rifle"), cue(2, 40, "flag")],
            { onSeek },
        );
        const row = container.querySelector(
            '[data-testid="equipment-lane-main"]',
        )!;
        // The timeline's own beats (view beats: count c is view beat c), 3 counts from any line
        await clickAt(row, 23 * PPB);
        expect(onSeek).toHaveBeenCalled();
        expect(onSeek.mock.calls.at(-1)?.[0]).toBe(23);
    });

    it("a drag on a bar's edge doesn't move the playhead", async () => {
        const onSeek = vi.fn();
        const onSelectRange = vi.fn();
        const { container } = renderLane(
            [cue(1, 4, "rifle"), cue(2, 12, "flag")],
            { onSeek, onSelectRange },
        );
        await dragBy(edge(container, 1, "end"), -32);
        expect(written.length).toBe(1);
        expect(onSeek).not.toHaveBeenCalled();
        expect(onSelectRange).not.toHaveBeenCalled();
    });

    it("a click on a bar picks it and selects its counts, as a click on a move's clip does", async () => {
        const onSeek = vi.fn();
        const onSelectRange = vi.fn();
        const { container } = renderLane(
            [cue(1, 4, "rifle"), cue(2, 12, "flag")],
            { onSeek, onSelectRange },
        );
        const rifle = container.querySelector(
            '[data-testid="equipment-lane-cue"][data-cue-id="1"]',
        )!;
        await clickAt(rifle, spec(6) * PPB);
        expect(useCueSelectionStore.getState().cueId).toBe(1);
        // The Rifle runs from count 4 to the Flag on count 12, in the timeline's beats (view
        // beats, where its bar is drawn)
        expect(onSelectRange).toHaveBeenCalledWith({
            startBeatIndex: 4,
            endBeatIndex: 12,
        });
        expect(onSeek).not.toHaveBeenCalled();
        expect(written).toEqual([]);
    });
});

describe("a cue bar's name beside its row's name (fork #985)", () => {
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
    const flagCue = (id: number, count: number): DatabaseCue => ({
        ...cue(id, count, "flag"),
        value: OPENER.value,
    });

    it("pins the name past the row's name, so a cue at the show's start shows all of it", () => {
        const { container } = renderLane([flagCue(1, 0)], { flags: [OPENER] });
        const name = container.querySelector<HTMLElement>(
            '[data-testid="equipment-lane-cue"][data-cue-id="1"] [data-testid="equipment-lane-cue-name"]',
        )!;
        expect(name.textContent).toBe("Opener red");
        expect(name.classList.contains("sticky")).toBe(true);
        // jsdom measures the row's name as 0 px wide. Scrolled, the row's name sticks
        // LANE_LABEL_INSET in (clear of the Lanes button), so the bar's name goes past that too
        expect(name.style.left).toBe(
            `calc(${LANE_LABEL_INSET} + ${ROW_NAME_GAP}px)`,
        );
        // the bar starts at the row's start, under the row's name: no further push at 0 px
        expect(name.style.marginLeft).toBe("0px");
    });

    it("shows a show flag's picture before its name, and none for a catalog item", () => {
        const { container } = renderLane([flagCue(1, 0), cue(2, 12, "rifle")], {
            flags: [OPENER],
        });
        const nameOf = (id: number) =>
            container.querySelector(
                `[data-testid="equipment-lane-cue"][data-cue-id="${id}"] [data-testid="equipment-lane-cue-name"]`,
            )!;
        // a flag stored without a picture shows the Flag icon in its place
        expect(nameOf(1).querySelector("svg, img")).not.toBeNull();
        expect(nameOf(2).querySelector("svg, img")).toBeNull();
        expect(nameOf(2).textContent).toBe("Rifle");
    });
});

describe("one row about the selection (UI-30)", () => {
    /** A guard of two, two trumpets and a tuba: the brass is 3 to 5 */
    const BAND = [
        ...GUARD,
        marcher(3, "Trumpet", "T"),
        marcher(4, "Trumpet", "T"),
        marcher(5, "Tuba", "U"),
    ];
    const cues = () => [
        cue(1, 4, "rifle", [3, 4, 5]),
        cue(2, 12, "flag", [3, 4]),
        cue(3, 20, "sabre", [3]),
        cue(4, 24, "flag", [1, 2]),
    ];
    const ids = (container: HTMLElement, selector: string) =>
        [...container.querySelectorAll(selector)].map((el) =>
            el.getAttribute("data-cue-id"),
        );
    const MAIN = '[data-testid="equipment-lane-main"]';
    const CUE = '[data-testid="equipment-lane-cue"]';

    it("draws a wider cue quiet with whose it is, the selection's own as before, and a part's as a mark", () => {
        const { container, getByTestId } = renderLane(cues(), {
            marchers: BAND,
            selectedIds: [3, 4],
        });
        // The brass's cue (made for the tuba too), then the trumpets' own; T3's alone is a mark
        expect(ids(container, `${MAIN} ${CUE}`)).toEqual(["1", "2"]);
        const [brass, trumpets] = container.querySelectorAll<HTMLElement>(
            `${MAIN} ${CUE}`,
        );
        expect(brass!.getAttribute("data-quiet")).toBe("true");
        expect(
            brass!.querySelector('[data-testid="equipment-lane-cue-owner"]')
                ?.textContent,
        ).toBe("Trumpet, Tuba");
        expect(trumpets!.getAttribute("data-quiet")).toBeNull();
        expect(
            trumpets!.querySelector('[data-testid="equipment-lane-cue-owner"]'),
        ).toBeNull();
        expect(
            getByTestId("equipment-lane-marks").getAttribute("data-counts"),
        ).toBe("20");
        // The row says who it is about
        expect(getByTestId("equipment-lane-who").textContent).toBe("Trumpet2");
    });

    it("stays one row while its tab is closed, and says how many rows are under it", () => {
        const { container, getByTestId } = renderLane(cues(), {
            marchers: BAND,
        });
        expect(
            container.querySelectorAll('[data-testid="equipment-lane-part"]'),
        ).toHaveLength(0);
        expect(getByTestId("equipment-lane-more").textContent).toBe("+4");
        expect(
            container.querySelector('[data-testid="equipment-lane-who"]'),
        ).toBeNull();
    });

    it("unfolds a row per section and packed hand-picked rows while its tab is open", () => {
        const { container } = renderLane(cues(), {
            marchers: BAND,
            open: true,
        });
        const parts = [
            ...container.querySelectorAll<HTMLElement>(
                '[data-testid="equipment-lane-part"]',
            ),
        ];
        expect(parts.map((p) => p.getAttribute("data-part"))).toEqual([
            "section",
            "section",
            "picked",
            "picked",
        ]);
        expect(
            parts.map(
                (p) =>
                    p.querySelector('[data-testid="equipment-lane-part-name"]')
                        ?.textContent,
            ),
            // Sections in the order the lane is given them, then the hand-picked rows
        ).toEqual(["Color Guard2", "Trumpet2", "Hand-picked", "Hand-picked"]);
        // The brass's cue runs under T3's: they overlap in time, so each has a row
        expect(ids(parts[2]!, CUE)).toEqual(["1"]);
        expect(ids(parts[3]!, CUE)).toEqual(["3"]);
        // A hand-picked bar says whose it is
        expect(
            parts[3]!.querySelector('[data-testid="equipment-lane-cue-owner"]')
                ?.textContent,
        ).toBe("T3");
    });

    it("says how many of the selection are in a part", () => {
        const { container } = renderLane(cues(), {
            marchers: BAND,
            selectedIds: [3, 4, 5],
            open: true,
        });
        const names = [
            ...container.querySelectorAll(
                '[data-testid="equipment-lane-part-name"]',
            ),
        ].map((el) => el.textContent);
        expect(names).toEqual(["Trumpet2 of 3", "Hand-picked"]);
    });

    it("shows no name on a bar too short for one", () => {
        const short = { ...cue(1, 4, "rifle"), length: 2 };
        const { container } = renderLane([short]);
        const bar = container.querySelector<HTMLElement>(CUE)!;
        // 2 counts at 16 px
        expect(
            bar.querySelector('[data-testid="equipment-lane-cue-name"]'),
        ).toBeNull();
        expect(bar.getAttribute("aria-label")).toBe("Rifle");
    });
});
