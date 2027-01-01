import { useMemo } from "react";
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
import type { CueEdit } from "@/db-functions/cues";
import type Marcher from "@/global/classes/Marcher";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { buildRowTree } from "@/cues/rows/rowTree";
import { useKindHistory } from "@/cues/rows/useKindHistory";
import { describe as sayDescription } from "@/cues/rows/words";
import { compileShowCues } from "@/cues/showCues";
import type { EditorCues } from "@/cues/useShowCues";
import type { WhoTag } from "@/cues/whoName";
import { useCueRowsStore } from "@/stores/CueRowsStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { useCueAddStore } from "@/cues/cueAddStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import type { TimelineBandGeometry } from "../../TimelineBand";
import {
    CueLanesHost,
    laneModel,
    NAMES_WIDTH,
    rosterFor,
    valueLaneHeight,
} from "../CueLanes";
import { ROW } from "../rows/RowBlocks";

/**
 * The cue lanes' consolidated rows (docs/timeline/ui.md, UI-39), drawn for a small band: six
 * guard (G1–6), four trumpets (T1–4) and three mellophones (M1–3) over 48 counts at 16 px a
 * count, beat ids 100 + count.
 */

// How often a description is put into words: once per block a row draws, so it counts draws
vi.mock("@/cues/rows/words", async (original) => {
    const real = await original<typeof import("@/cues/rows/words")>();
    return { ...real, describe: vi.fn(real.describe) };
});

// The field's selection, which a row's name sets (UI-41)
const field = {
    selection: [] as number[],
    select: vi.fn((ids: readonly number[]) => {
        field.selection = [...ids];
    }),
    selected: () => field.selection,
};
vi.mock("@/field/editor/activeFieldEditor", () => ({
    activeFieldEditor: () => field,
}));
// A row's name selects as the who panel does (UI-41): who it asks for, and whether to add
const by = {
    selectIds: vi.fn<(ids: readonly number[], add: boolean) => void>(),
};
vi.mock("@/selection/useSelectBy", () => ({ useSelectBy: () => by }));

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
const section = (name: string, prefix: string, from: number, size: number) =>
    Array.from(
        { length: size },
        (_, i) =>
            ({
                id: from + i,
                section: name,
                drill_prefix: prefix,
                drill_order: i + 1,
                name: "",
                type: "marcher",
            }) as unknown as Marcher,
    );
const GUARD = [1, 2, 3, 4, 5, 6];
const TRUMPETS = [7, 8, 9, 10];
const MARCHERS = [
    ...section("Color Guard", "G", 1, 6),
    ...section("Trumpet", "T", 7, 4),
    ...section("Mellophone", "M", 11, 3),
];
const TAGS: WhoTag[] = [{ id: 5, name: "Rifle line", ids: [2, 4, 6] }];

let nextId = 1;
const cue = (
    count: number,
    value: string,
    marcherIds: number[],
    length: number | null = null,
): DatabaseCue => ({
    id: nextId++,
    type: "equipment",
    beatId: 100 + count,
    value: `builtin:equipment.${value}`,
    settings: {},
    length,
    transition: null,
    marcherIds,
    label: null,
    notes: null,
    createdAt: "",
    updatedAt: "",
});

/**
 * The guard takes rifles on count 4 (cue 1); all of them but G3 toss sabres on 12 for two counts
 * (cue 2); then a two-count flag toss passed down the line from 24, a count apart (cues 3–8).
 */
const guardCues = () => [
    cue(4, "rifle", GUARD),
    cue(12, "sabre", [1, 2, 4, 5, 6], 2),
    ...GUARD.map((id, i) => cue(24 + i, "flag", [id], 2)),
];

const showOf = (cues: DatabaseCue[]): EditorCues =>
    ({
        ...compileShowCues(MARCHERS, beats, cues),
        cues,
        marchers: MARCHERS,
        flags: [],
        values: [],
        propIds: new Set<number>(),
    }) as unknown as EditorCues;

const geometryOf = (onSeek?: (beat: number) => void): TimelineBandGeometry => ({
    top: 0,
    width: 2000,
    pixelsPerBeat: PPB,
    beatCount: beats.length,
    snapBeats: [0],
    pageBeats: [0],
    downbeats: [],
    leadingInset: NAMES_WIDTH,
    onSeek,
    // A fresh callback each time, as the timeline hands over
    onSelectRange: () => {},
});

/** The Equipment lane as the band lays it out, from the show and what the stores say */
function Lane({
    show,
    selectedIds = NO_ONE,
    open = true,
    onSeek,
}: {
    show: EditorCues;
    selectedIds?: readonly number[];
    open?: boolean;
    onSeek?: (beat: number) => void;
}) {
    const history = useKindHistory("equipment", show);
    const opened = useCueRowsStore((s) => s.open);
    const view = useCueRowsStore((s) => s.view.equipment) ?? "rows";
    const list = useCueRowsStore((s) => s.list.equipment);
    const marchers = show.marchers;
    const roster = useMemo(() => rosterFor(marchers, TAGS), [marchers]);
    const tree = useMemo(() => buildRowTree(roster), [roster]);
    const model = useMemo(
        () =>
            laneModel({
                kind: "equipment",
                shown: true,
                open,
                view,
                empty: false,
                history,
                roster,
                tree,
                opened,
                selectedIds,
                list,
                room: 8,
                map: true,
            }),
        [open, view, history, roster, tree, opened, selectedIds, list],
    );
    return (
        <CueLanesHost
            geometry={geometryOf(onSeek)}
            lanes={[model]}
            tops={[0]}
            facing={() => null}
            show={show}
            beats={beats}
        />
    );
}
const NO_ONE: readonly number[] = [];

function renderLane(props: Parameters<typeof Lane>[0]) {
    const wrap = (next: Parameters<typeof Lane>[0]) => (
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={client}>
                <Lane {...next} />
            </QueryClientProvider>
        </TolgeeProvider>
    );
    const client = new QueryClient();
    const view = render(wrap(props));
    return {
        ...view,
        update: (next: Parameters<typeof Lane>[0]) => view.rerender(wrap(next)),
    };
}

const all = (container: HTMLElement, testId: string) => [
    ...container.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`),
];
const lane = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-testid="equipment-lane"]')!;
/** How many rows the lane has worked out since it mounted */
const worked = (container: HTMLElement) =>
    Number(lane(container).dataset.consolidated);
const rowNames = (container: HTMLElement) =>
    all(container, "equipment-lane-row-name").map((name) => name.textContent);
const blocksOf = (container: HTMLElement, row: string) =>
    all(container, "equipment-lane-block").filter(
        (block) => block.dataset.row === row,
    );
const block = (container: HTMLElement, row: string, kind: string) =>
    blocksOf(container, row).find((found) => found.dataset.kind === kind)!;
const described = () => vi.mocked(sayDescription).mock.calls.length;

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
    // jsdom lays nothing out: the list's scroller is given a size for its lines to show in
    Object.defineProperties(HTMLElement.prototype, {
        offsetHeight: { configurable: true, get: () => 400 },
        offsetWidth: { configurable: true, get: () => 900 },
    });
});
beforeEach(() => {
    nextId = 1;
    written.length = 0;
    useCueSelectionStore.getState().pick(null);
    useCueRowsStore.getState().reset();
    useIsPlayingStore.setState({ isPlaying: false });
    useTimelineSelectionStore.setState({ playheadBeat: 0, pageBoxes: [] });
    useCueAddStore.getState().close();
    vi.mocked(sayDescription).mockClear();
});
afterEach(cleanup);

describe("the rows of an open lane", () => {
    it("are the families and their sections by name and head count, with no cap and no “+N more”", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        // Everyone first: the whole band as one row (UI-41)
        expect(rowNames(container)).toEqual([
            "Everyone13",
            "Brass7",
            "Trumpet4",
            "Mellophone3",
            "Color Guard6",
            "Groups1",
        ]);
        expect(all(container, "equipment-lane-more")).toEqual([]);
        expect(all(container, "equipment-lane-row")).toHaveLength(6);
        expect(lane(container).dataset.view).toBe("rows");
    });

    it("closes and opens a family, and opens the Groups row into the saved groups", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        const toggles = () => all(container, "equipment-lane-row-toggle");
        expect(toggles()[0]!.getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(toggles()[0]!);
        expect(rowNames(container)).toEqual([
            "Everyone13",
            "Brass7",
            "Color Guard6",
            "Groups1",
        ]);
        fireEvent.click(toggles()[1]!);
        expect(rowNames(container)).toEqual([
            "Everyone13",
            "Brass7",
            "Color Guard6",
            "Groups1",
            "Rifle line3",
        ]);
        // The saved group draws its own people's cues
        expect(
            blocksOf(container, "tag:5").map((found) => found.dataset.kind),
        ).toContain("ripple");
    });

    it("keeps each name left of the first count, clear of the blocks", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        const cell = container.querySelector<HTMLElement>(
            '[data-testid="equipment-lane-row"] [data-rows-gutter]',
        )!;
        expect(cell.style.width).toBe(`${NAMES_WIDTH}px`);
        const track = cell.nextElementSibling as HTMLElement;
        expect(track.style.left).toBe(`${NAMES_WIDTH}px`);
    });

    it("draws what is held underneath and what is done on top, each block saying who, what, how and where", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        const guard = "section:Color Guard";
        expect(
            blocksOf(container, guard).map(
                (found) => `${found.dataset.layer} ${found.dataset.kind}`,
            ),
        ).toEqual(["held all", "moves allBut", "moves ripple"]);
        const said = (kind: string) =>
            block(container, guard, kind).getAttribute("aria-label");
        expect(said("all")).toBe("Color Guard 6: Rifle. Counts 5–48");
        expect(said("allBut")).toBe(
            "Color Guard 6: Sabre, all but G3, then back. Counts 13–14",
        );
        expect(said("ripple")).toBe(
            "Color Guard 6: Flag, passed down the line every count. Counts 25–31. Click for the exact moves.",
        );
        // A block that draws its name says the same sentence when pointed at
        expect(block(container, guard, "ripple").title).toBe(said("ripple"));
        // Two counts are too short for "Sabre": the block draws the sabre's icon, the one the
        // field draws for it, and the app's own tip says the sentence, not the browser's (UI-43)
        const short = block(container, guard, "allBut");
        expect(
            short.querySelector('[data-testid="equipment-lane-block-label"]'),
        ).toBeNull();
        expect(
            short.querySelector(
                '[data-testid="equipment-lane-block-mark"] svg',
            ),
        ).not.toBeNull();
        expect(short.title).toBe("");
        expect(short.dataset.tipLabel).toBe(said("allBut"));
        // The label is whole or not there: the ripple has the room for its name
        expect(
            block(container, guard, "ripple").querySelector(
                '[data-testid="equipment-lane-block-label"]',
            )?.textContent,
        ).toBe("Flag ripple");
        // A row whose people hold only their own draws nothing
        expect(blocksOf(container, "section:Trumpet")).toEqual([]);
    });

    it("is one row while its tab is closed: the selection if there is one, else everyone", () => {
        const show = showOf(guardCues());
        const { container, update } = renderLane({ show, open: false });
        expect(all(container, "equipment-lane-row")).toEqual([]);
        const main = () =>
            container.querySelector<HTMLElement>(
                '[data-testid="equipment-lane-main"]',
            )!;
        expect(main().dataset.rowKey).toBe("band");
        expect(parseFloat(lane(container).style.height)).toBe(
            valueLaneHeight({
                open: false,
                empty: false,
                view: "rows",
                rows: 5,
                pinned: false,
                room: 8,
                map: true,
            }),
        );
        expect(lane(container).style.height).toBe(`${ROW + 1}px`);
        update({ show, open: false, selectedIds: [3] });
        expect(main().dataset.rowKey).toBe("selected");
        // G3 holds the rifle and is not in the sabre toss
        expect(
            blocksOf(container, "selected").map((found) => found.dataset.kind),
        ).toEqual(["all", "all"]);
    });
});

describe("the selection on the rows", () => {
    it("pins a Selected row on top when the selection is no one row", () => {
        const { container } = renderLane({
            show: showOf(guardCues()),
            selectedIds: [1, 2, 7],
        });
        expect(rowNames(container)[0]).toBe("Selected3");
        const rows = all(container, "equipment-lane-row");
        expect(rows[0]!.dataset.rowKey).toBe("selected");
        // Rows holding some of the selection say how many
        expect(
            rows
                .filter((row) => row.dataset.selection === "some")
                .map((row) => row.dataset.rowKey),
        ).toEqual(["family:Brass", "section:Trumpet", "section:Color Guard"]);
        expect(
            all(container, "equipment-lane-row-selected").map(
                (mark) => mark.textContent,
            ),
        ).toEqual(["1", "1", "2"]);
    });

    it("marks the row that is exactly the selection instead", () => {
        const { container } = renderLane({
            show: showOf(guardCues()),
            selectedIds: TRUMPETS,
        });
        expect(rowNames(container)).not.toContain("Selected4");
        const exact = all(container, "equipment-lane-row").filter(
            (row) => row.dataset.selection === "exact",
        );
        expect(exact.map((row) => row.dataset.rowKey)).toEqual([
            "section:Trumpet",
        ]);
    });
});

describe("what moves the playhead costs the rows", () => {
    it("works nothing out again and redraws no block as the playhead moves and the timeline draws again", () => {
        const show = showOf(guardCues());
        const { container, update } = renderLane({ show });
        // Everyone, Brass, Trumpet, Mellophone and Color Guard (the Groups row draws nothing)
        expect(worked(container)).toBe(5);
        const drawn = described();
        expect(drawn).toBeGreaterThan(0);
        for (const beat of [4, 5, 6, 20]) {
            act(() => {
                useTimelineSelectionStore.setState({ playheadBeat: beat });
            });
            // The timeline draws again each beat, with callbacks made anew
            update({ show, onSeek: () => {} });
        }
        expect(worked(container)).toBe(5);
        expect(described()).toBe(drawn);
    });

    it("works nothing out again while the show plays", () => {
        const show = showOf(guardCues());
        const { container, update } = renderLane({ show });
        act(() => {
            useIsPlayingStore.setState({ isPlaying: true });
        });
        // Starting to play takes the drag handles off the blocks, once
        const drawn = described();
        for (const beat of [1, 2, 3, 4, 5, 6, 7, 8]) {
            act(() => {
                useTimelineSelectionStore.setState({ playheadBeat: beat });
            });
            update({ show, onSeek: () => {} });
        }
        expect(worked(container)).toBe(5);
        expect(described()).toBe(drawn);
    });

    it("works out only the rows holding the person an edit touched", () => {
        const cues = guardCues();
        const { container, update } = renderLane({ show: showOf(cues) });
        expect(worked(container)).toBe(5);
        // T1 alone takes a rifle: the trumpets' row, the brass's and Everyone's, and no other
        update({ show: showOf([...cues, cue(30, "rifle", [7])]) });
        expect(worked(container)).toBe(8);
        expect(
            blocksOf(container, "section:Trumpet").map((found) =>
                found.getAttribute("aria-label"),
            ),
        ).toEqual(["Trumpet 4: T1: Rifle. Counts 31–48"]);
        // The guard's blocks are the very same elements: nothing of theirs was drawn again
        expect(blocksOf(container, "section:Color Guard")).toHaveLength(3);
    });

    it("works out a newly opened row and nothing that was already shown", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        fireEvent.click(all(container, "equipment-lane-row-toggle")[1]!);
        // The saved group's row is new: one more
        expect(worked(container)).toBe(6);
    });
});

describe("pressing a block", () => {
    const press = (target: Element) => {
        const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
        act(() => {
            fireEvent.pointerDown(target, { ...pointer, clientX: 300 });
            fireEvent.pointerUp(window, { ...pointer, clientX: 300 });
        });
        fireEvent.click(target);
    };
    const pickedIds = () => {
        const { cueId, alike } = useCueSelectionStore.getState();
        return [cueId, ...alike.map((other) => other.id)];
    };

    it("on the name of what they hold picks its cue, as a click on its bar always has", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        const held = block(container, "section:Color Guard", "all");
        expect(held.dataset.cueIds).toBe("1");
        const name = held.querySelector(
            '[data-testid="equipment-lane-block-label"]',
        )!;
        expect(name.hasAttribute("data-picks")).toBe(true);
        press(name);
        expect(pickedIds()).toEqual([1]);
        expect(
            block(container, "section:Color Guard", "all").dataset.picked,
        ).toBe("true");
        expect(useCueRowsStore.getState().view.equipment).toBeUndefined();
        expect(useCueAddStore.getState().at).toBeNull();
    });

    it("on the start of what they hold picks its cue too", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        const held = block(container, "section:Color Guard", "all");
        press(
            held.querySelector('[data-testid="equipment-lane-block-start"]')!,
        );
        expect(pickedIds()).toEqual([1]);
        expect(useCueAddStore.getState().at).toBeNull();
    });

    it("on the body of what they hold opens the add menu there, with what they hold first (UI-41)", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        useCueSelectionStore.getState().pick(guardCues()[1]!);
        const held = block(container, "section:Color Guard", "all");
        press(held);
        // It adds: nothing stays picked, and no second click or wait is needed
        expect(pickedIds()).toEqual([null]);
        expect(useCueAddStore.getState().at).toMatchObject({
            kind: "equipment",
            rowKey: "section:Color Guard",
            length: 1,
            covered: { cueIds: [1], since: 4 },
        });
        // Picked or not, a click on it means the same thing
        act(() => {
            useCueAddStore.getState().close();
        });
        useCueSelectionStore.getState().pick(guardCues()[0]!);
        press(block(container, "section:Color Guard", "all"));
        expect(useCueAddStore.getState().at).toMatchObject({
            covered: { cueIds: [1] },
        });
    });

    it("dragged across what they hold marks those counts, with nothing of it offered", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        const held = block(container, "section:Color Guard", "all");
        const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
        act(() => {
            fireEvent.pointerDown(held, { ...pointer, clientX: 300 });
            fireEvent.pointerMove(window, { ...pointer, clientX: 340 });
            fireEvent.pointerUp(window, { ...pointer, clientX: 340 });
        });
        const at = useCueAddStore.getState().at;
        expect(at?.length).toBeGreaterThan(1);
        expect(at?.covered).toBeUndefined();
        expect(pickedIds()).toEqual([null]);
    });

    it("that is all but a few picks its cue too", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        press(block(container, "section:Color Guard", "allBut"));
        expect(pickedIds()).toEqual([2]);
    });

    it("that is a ripple opens the exact-moves list about it, and picks nothing", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        press(block(container, "section:Color Guard", "ripple"));
        expect(pickedIds()).toEqual([null]);
        expect(useCueRowsStore.getState().list.equipment).toMatchObject({
            rowKey: "section:Color Guard",
            at: 24,
            block: { from: 24, to: 31, cueIds: [3, 4, 5, 6, 7, 8] },
        });
        expect(lane(container).dataset.view).toBe("list");
    });

    it("twice opens the list from a plain block too", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        fireEvent.doubleClick(block(container, "section:Color Guard", "all"));
        expect(useCueRowsStore.getState().list.equipment).toMatchObject({
            rowKey: "section:Color Guard",
            at: 4,
        });
    });

    it("and dragging it before it is picked marks counts to add on, and never moves its cue (UI-43)", async () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        const toss = block(container, "section:Color Guard", "allBut");
        const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
        await act(async () => {
            fireEvent.pointerDown(toss, { ...pointer, clientX: 500 });
        });
        await act(async () => {
            for (const x of [516, 532])
                fireEvent.pointerMove(window, { ...pointer, clientX: x });
        });
        expect(
            container.querySelector('[data-testid="equipment-lane-drag"]'),
        ).toBeNull();
        expect(
            container.querySelector('[data-testid="equipment-lane-mark"]'),
        ).not.toBeNull();
        await act(async () => {
            fireEvent.pointerUp(window, { ...pointer, clientX: 532 });
        });
        expect(written).toEqual([]);
        expect(pickedIds()).toEqual([null]);
        expect(useCueAddStore.getState().at).toMatchObject({
            kind: "equipment",
            rowKey: "section:Color Guard",
        });
        expect(useCueAddStore.getState().at?.length).toBeGreaterThan(1);
    });

    it("and dragging it once it is picked, when it is one cue, moves the cue by the counts dragged", async () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        press(block(container, "section:Color Guard", "allBut"));
        expect(pickedIds()).toEqual([2]);
        const toss = block(container, "section:Color Guard", "allBut");
        const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
        await act(async () => {
            fireEvent.pointerDown(toss, { ...pointer, clientX: 500 });
        });
        await act(async () => {
            for (const x of [516, 532])
                fireEvent.pointerMove(window, { ...pointer, clientX: x });
        });
        // While it is dragged an outline says where it would land; nothing is compiled
        expect(
            container.querySelector<HTMLElement>(
                '[data-testid="equipment-lane-drag"]',
            )?.dataset.mode,
        ).toBe("move");
        await act(async () => {
            fireEvent.pointerUp(window, { ...pointer, clientX: 532 });
        });
        expect(written.at(-1)?.modifiedCues).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ id: 2, beatId: 100 + 14 }),
            ]),
        );
    });
});

describe("the exact-moves list", () => {
    const lines = (container: HTMLElement) =>
        all(container, "equipment-lane-list-line").map((line) =>
            [...line.querySelectorAll("button > span, :scope > span")]
                .map((part) => part.textContent)
                .filter((text) => text !== "")
                .concat(
                    line.querySelector(
                        '[data-testid="equipment-lane-list-line-who"]',
                    )?.textContent ?? [],
                )
                .filter((text, i, parts) => parts.indexOf(text) === i)
                .join(" | "),
        );

    /** The Rows | List switch: the list is about who is selected, or everyone (UI-41) */
    const openList = (container: HTMLElement) =>
        fireEvent.click(
            container.querySelector(
                '[data-testid="equipment-lane-view-list"]',
            )!,
        );

    it("opens from the switch about the selected row, in place of the rows, and lists what the row draws, with each move of a ripple under it", () => {
        const { container } = renderLane({
            show: showOf(guardCues()),
            selectedIds: GUARD,
        });
        openList(container);
        expect(all(container, "equipment-lane-row")).toEqual([]);
        expect(
            container.querySelector('[data-testid="equipment-lane-list-title"]')
                ?.textContent,
        ).toBe("Exact moves · Color Guard 6");
        expect(lines(container)).toEqual([
            "5 on | Rifle | All 6",
            "13–14 | Sabre, then back | all but G3",
            "25–31 | Flag ripple | All 6",
            // The ripple, exactly: who tosses on which counts
            "25–26 | Flag, then back | G1",
            "26–27 | Flag, then back | G2",
            "27–28 | Flag, then back | G3",
            "28–29 | Flag, then back | G4",
            "29–30 | Flag, then back | G5",
            "30–31 | Flag, then back | G6",
        ]);
        expect(
            all(container, "equipment-lane-list-line").map(
                (line) => line.dataset.inside,
            ),
        ).toEqual([
            undefined,
            undefined,
            undefined,
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
        ]);
    });

    it("opens from a ripple at that moment, saying what the block is and offering its cues", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        fireEvent.click(block(container, "section:Color Guard", "ripple"));
        expect(
            container.querySelector('[data-testid="equipment-lane-list-block"]')
                ?.textContent,
        ).toBe("Flag, passed down the line every count · Counts 25–31");
        const pickAll = container.querySelector<HTMLElement>(
            '[data-testid="equipment-lane-list-pick-all"]',
        )!;
        expect(pickAll.textContent).toBe("Pick all 6 cues");
        fireEvent.click(pickAll);
        const { cueId, alike } = useCueSelectionStore.getState();
        expect([cueId, ...alike.map((other) => other.id)]).toEqual([
            3, 4, 5, 6, 7, 8,
        ]);
        // The ripple's own line and each move under it are marked as the block's
        expect(
            all(container, "equipment-lane-list-line")
                .filter((line) => line.dataset.inBlock === "true")
                .map((line) => line.dataset.from),
        ).toEqual(["24", "24", "25", "26", "27", "28", "29"]);
        // Narrowed to one of them, the list no longer speaks for the block: its words and
        // "Pick all" go
        fireEvent.change(
            container.querySelector<HTMLInputElement>(
                '[data-testid="equipment-lane-list-find"]',
            )!,
            { target: { value: "G1" } },
        );
        expect(
            container.querySelector(
                '[data-testid="equipment-lane-list-block"]',
            ),
        ).toBeNull();
        expect(
            container.querySelector(
                '[data-testid="equipment-lane-list-pick-all"]',
            ),
        ).toBeNull();
    });

    it("narrows to who the find box names, and to one person with who does each move with them", () => {
        const { container } = renderLane({
            show: showOf(guardCues()),
            selectedIds: GUARD,
        });
        openList(container);
        const find = container.querySelector<HTMLInputElement>(
            '[data-testid="equipment-lane-list-find"]',
        )!;
        fireEvent.change(find, { target: { value: "G1-2" } });
        expect(lines(container)).toEqual([
            "5 on | Rifle | All 2",
            "13–14 | Sabre, then back | All 2",
            "25–26 | Flag, then back | G1",
            "26–27 | Flag, then back | G2",
        ]);
        fireEvent.change(find, { target: { value: "g3" } });
        expect(
            container.querySelector('[data-testid="equipment-lane-list-title"]')
                ?.textContent,
        ).toBe("Exact moves · G3");
        // One person: every kind of cue, each line naming its kind
        expect(lines(container)).toEqual([
            "5 on | Equipment · Rifle | With the whole section",
            "27–28 | Equipment · Flag, then back | Alone",
        ]);
        // Anyone in the show can be named, not only who the list was opened about: the
        // trumpets, who have no Equipment cue
        fireEvent.change(find, { target: { value: "trumpet" } });
        expect(
            container.querySelector('[data-testid="equipment-lane-list-title"]')
                ?.textContent,
        ).toBe("Exact moves · Trumpet 4");
        expect(
            container.querySelector('[data-testid="equipment-lane-list-empty"]')
                ?.textContent,
        ).toBe("No cues here: nothing changes for them the whole show.");
        fireEvent.change(find, { target: { value: "tuba" } });
        expect(
            container.querySelector('[data-testid="equipment-lane-list-empty"]')
                ?.textContent,
        ).toBe("Nobody in the show matches");
        // The list stays the one it was opened as, with no one to select
        expect(
            container.querySelector('[data-testid="equipment-lane-list-title"]')
                ?.textContent,
        ).toBe("Exact moves · Color Guard 6");
        expect(
            container.querySelector(
                '[data-testid="equipment-lane-list-select"]',
            ),
        ).toBeNull();
    });

    it("moves the playhead to a line's start and picks its cue when the line is clicked", () => {
        const onSeek = vi.fn();
        // Pages of 8 counts, and the start flag back on the first of them, in Expert
        useTimelineSelectionStore.setState({
            startStays: true,
            startBeat: 2,
            playheadBeat: 4,
            pageBoxes: [0, 8, 16, 24].map((start) => ({
                start,
                end: start + 8,
            })),
        });
        const { container } = renderLane({
            show: showOf(guardCues()),
            selectedIds: GUARD,
            onSeek,
        });
        openList(container);
        fireEvent.click(all(container, "equipment-lane-list-line-go")[1]!);
        expect(useCueSelectionStore.getState().cueId).toBe(2);
        // The playhead goes to count 13 on its own page (UI-41, `seekOnPage`): the window
        // is that page's counts up to it, not everything since the start flag. The
        // timeline's own seek, which keeps the start flag, isn't used
        expect(onSeek).not.toHaveBeenCalled();
        const { playheadBeat, startBeat, selection } =
            useTimelineSelectionStore.getState();
        // Count 13 is timeline beat 13: beat 0 is the zero-length beat before count 1
        expect(playheadBeat).toBe(13);
        expect(startBeat).toBe(8);
        expect(selection).toEqual({ kind: "range", start: 8, end: 13 });
    });

    it("goes back to the rows on the lane's Rows | List switch", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        fireEvent.click(
            container.querySelector(
                '[data-testid="equipment-lane-view-list"]',
            )!,
        );
        // With nothing asked for, the list is about everyone
        expect(
            container.querySelector('[data-testid="equipment-lane-list-title"]')
                ?.textContent,
        ).toBe("Exact moves · Everyone 13");
        fireEvent.click(
            container.querySelector(
                '[data-testid="equipment-lane-view-rows"]',
            )!,
        );
        expect(all(container, "equipment-lane-row")).toHaveLength(6);
    });

    it("is about the selection again each time the switch opens it, whatever it was opened on before", () => {
        const show = showOf(guardCues());
        const { container, update } = renderLane({ show, selectedIds: GUARD });
        openList(container);
        const title = () =>
            container.querySelector('[data-testid="equipment-lane-list-title"]')
                ?.textContent;
        expect(title()).toBe("Exact moves · Color Guard 6");
        fireEvent.click(
            container.querySelector(
                '[data-testid="equipment-lane-view-rows"]',
            )!,
        );
        // Three people who are no row: the list is about them, the pinned Selected row
        update({ show, selectedIds: [1, 2, 7] });
        openList(container);
        expect(title()).toBe("Exact moves · Selected 3");
    });
});

describe("a row's name (UI-41)", () => {
    const nameOf = (container: HTMLElement, text: string) =>
        all(container, "equipment-lane-row-name").find(
            (name) => name.textContent === text,
        )!;

    it("selects the row's performers, and no longer opens the list", () => {
        by.selectIds.mockClear();
        const { container } = renderLane({ show: showOf(guardCues()) });
        const name = nameOf(container, "Color Guard6");
        expect(name.title).toBe("Select Color Guard 6");
        fireEvent.click(name);
        expect(by.selectIds).toHaveBeenLastCalledWith(GUARD, false);
        expect(lane(container).dataset.view).toBe("rows");
        expect(all(container, "equipment-lane-list-line")).toEqual([]);
    });

    it("adds them to who is selected with Shift held", () => {
        by.selectIds.mockClear();
        const { container } = renderLane({ show: showOf(guardCues()) });
        fireEvent.click(nameOf(container, "Color Guard6"), { shiftKey: true });
        expect(by.selectIds).toHaveBeenLastCalledWith(GUARD, true);
    });

    it("selects the whole band from the Everyone row", () => {
        by.selectIds.mockClear();
        const { container } = renderLane({ show: showOf(guardCues()) });
        fireEvent.click(nameOf(container, "Everyone13"));
        expect(by.selectIds.mock.lastCall![0]).toHaveLength(13);
        expect(by.selectIds.mock.lastCall![1]).toBe(false);
    });

    it("says how many groups the Groups row opens into, to a screen reader too", () => {
        const { container } = renderLane({ show: showOf(guardCues()) });
        const groups = nameOf(container, "Groups1");
        expect(groups.getAttribute("aria-label")).toBe("Groups 1");
        // It is no group itself: its name opens it
        fireEvent.click(groups);
        expect(rowNames(container)).toContain("Rifle line3");
    });
});

describe("the whole-show map", () => {
    it("has a line per row drawn, and a cell per page saying how much happens on it", () => {
        // Pages of 16 counts: a page box holds the counts written from its start up to its
        // end, the first of them on beat 1 (UI-43)
        useTimelineSelectionStore.setState({
            pageBoxes: [1, 17, 33].map((start, i) => ({
                start,
                end: start + 16,
                name: String(i + 1),
            })) as never,
        });
        const { container } = renderLane({ show: showOf(guardCues()) });
        const map = container.querySelector<HTMLElement>(
            '[data-testid="equipment-lane-map"]',
        )!;
        expect(map.dataset.rows!.split("|")).toEqual([
            "band",
            "family:Brass",
            "section:Trumpet",
            "section:Mellophone",
            "section:Color Guard",
        ]);
        // Brass, Trumpet and Mellophone do nothing; the guard changes together on page 1 (and
        // all but one toss), and passes a toss down the line on page 2
        expect(map.dataset.levels!.split("|")).toEqual([
            // Everyone: what the guard does is what the band does
            "230",
            "000",
            "000",
            "000",
            "230",
        ]);
    });
});
