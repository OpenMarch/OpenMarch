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
import type Marcher from "@/global/classes/Marcher";
import { compileShowCues } from "@/cues/showCues";
import { facingLane } from "@/cues/facing";
import { cueHistory, kindRows, MAX_PART_ROWS } from "@/cues/kindRows";
import { BUSY_OPEN_PX } from "@/cues/busyBands";
import { whoName } from "@/cues/whoName";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import type { TimelineBandGeometry } from "../../TimelineBand";
import { EquipmentLaneView, equipmentLaneHeight } from "../EquipmentLane";
import { FacingLaneView, facingLaneHeight } from "../FacingLane";
import { HEADER, PAD, ROW } from "../cueLaneParts";

/**
 * The cue lanes with more cues than fit (docs/timeline/ui.md, UI-33): 48 counts, beat ids
 * 100 + count, and a band of trumpets T1, T2, ... who each take cues of their own.
 */
const COUNTS = 48;
const beats = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: COUNTS }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const trumpets = (count: number) =>
    Array.from(
        { length: count },
        (_, i) =>
            ({
                id: i + 1,
                section: "Trumpet",
                drill_prefix: "T",
                drill_order: i + 1,
                name: "",
                type: "marcher",
            }) as unknown as Marcher,
    );
const EQUIPMENT = ["rifle", "flag", "sabre"];
const FACING = ["back", "side1", "front", "side2"];
let nextId = 1;
const cue = (
    type: "equipment" | "facing",
    count: number,
    marcherIds: number[],
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => {
    const id = nextId++;
    const values = type === "equipment" ? EQUIPMENT : FACING;
    return {
        id,
        type,
        beatId: 100 + count,
        value: `builtin:${type}.${values[(count + marcherIds[0]!) % values.length]}`,
        settings: {},
        length: null,
        transition: null,
        marcherIds,
        label: null,
        notes: null,
        createdAt: "",
        updatedAt: "",
        ...extra,
    };
};
/** A cue of their own for each of `ids` on each of `counts` */
const each = (
    type: "equipment" | "facing",
    ids: number[],
    counts: number[],
    extra: Partial<DatabaseCue> = {},
) => counts.flatMap((count) => ids.map((id) => cue(type, count, [id], extra)));
const run = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);

type LaneOptions = {
    marchers: Marcher[];
    selectedIds?: number[];
    open?: boolean;
    /** Px a count: 8 is too little for a bar a count long, 16 is room for one */
    ppb?: number;
    onZoom?: TimelineBandGeometry["onZoom"];
    onSeek?: (beat: number) => void;
};
const geometryOf = (options: LaneOptions): TimelineBandGeometry => ({
    top: 0,
    width: 2000,
    pixelsPerBeat: options.ppb ?? 8,
    beatCount: beats.length,
    snapBeats: [0],
    pageBeats: [0],
    downbeats: [],
    leadingInset: 0,
    onSeek: options.onSeek,
    onZoom: options.onZoom,
});
const namerOf =
    (marchers: Marcher[]) => (ids: readonly number[], label?: string | null) =>
        whoName({
            ids,
            marchers,
            label,
            words: { performers: (count) => `${count} performers` },
        });

function renderEquipment(cues: DatabaseCue[], options: LaneOptions) {
    const { marchers } = options;
    const selectedIds = options.selectedIds ?? [];
    const groups = { sections: [], tags: [] };
    const compiled = compileShowCues(marchers, beats, cues);
    const show = {
        ...compiled,
        cues,
        marchers,
        flags: [],
        values: [],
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
                <EquipmentLaneView
                    geometry={geometryOf(options)}
                    rows={rows}
                    show={show}
                    beats={beats}
                    open={options.open ?? true}
                    selectedIds={selectedIds}
                    groups={groups}
                    namer={namerOf(marchers)}
                />
            </QueryClientProvider>
        </TolgeeProvider>,
    );
    return { ...view, rows };
}

function renderFacing(cues: DatabaseCue[], options: LaneOptions) {
    const { marchers } = options;
    const compiled = compileShowCues(marchers, beats, cues);
    const show = { ...compiled, cues, marchers, propIds: new Set<number>() };
    const lane = facingLane({
        compiled: compiled.compiled,
        cues,
        marcherIds: marchers.map((m) => m.id),
    });
    const view = render(
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={new QueryClient()}>
                <FacingLaneView
                    geometry={geometryOf(options)}
                    lane={lane}
                    show={show}
                    beats={beats}
                    selectedIds={options.selectedIds ?? []}
                    open={options.open ?? true}
                    namer={namerOf(marchers)}
                />
            </QueryClientProvider>
        </TolgeeProvider>,
    );
    return { ...view, lane };
}

const all = (container: HTMLElement, testId: string) => [
    ...container.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`),
];
const texts = (container: HTMLElement, testId: string) =>
    all(container, testId).map((element) => element.textContent);

beforeAll(async () => {
    await tolgee.run();
});
beforeEach(() => {
    nextId = 1;
    useCueSelectionStore.getState().pick(null);
    useTimelineSelectionStore.setState({ playheadBeat: 0 });
});
afterEach(cleanup);

describe("the Equipment lane where its cues are too close to draw (UI-33)", () => {
    it("draws no band in a show whose cues have room", () => {
        const marchers = trumpets(3);
        const cues = [
            cue("equipment", 4, [1, 2, 3]),
            cue("equipment", 12, [1, 2, 3]),
            cue("equipment", 20, [1]),
            cue("equipment", 28, [2]),
        ];
        const { container } = renderEquipment(cues, { marchers, ppb: 16 });
        expect(container.querySelector('[data-testid$="-band"]')).toBeNull();
        expect(all(container, "equipment-lane-cue").length).toBeGreaterThan(0);
        expect(all(container, "equipment-lane-more-rows")).toHaveLength(0);
    });

    it("draws a row's bars as one band where they start closer than the least spacing", () => {
        const marchers = trumpets(3);
        const { container } = renderEquipment(
            each("equipment", [1, 2, 3], run(0, 23)),
            { marchers },
        );
        // Each performer's row: 24 bars 8 px apart are one band, and no bar
        const parts = all(container, "equipment-lane-part");
        expect(parts).toHaveLength(3);
        for (const part of parts) {
            const bands = all(part, "equipment-lane-band");
            expect(bands).toHaveLength(1);
            // The last bar lasts to the end of the show: it has room, and stays a bar
            expect(bands[0]!.dataset.changes).toBe("23");
            expect(all(part, "equipment-lane-cue")).toHaveLength(1);
        }
        expect(texts(parts[0]!, "equipment-lane-band-label")).toEqual([
            "23 changes",
        ]);
        // The one row: no bar is all three's, and its marks, three cues on each count, are a band
        const marks = all(container, "equipment-lane-marks-band");
        expect(marks).toHaveLength(1);
        expect(marks[0]!.dataset.changes).toBe("24");
        expect(marks[0]!.dataset.cues).toBe("72");
        expect(texts(container, "equipment-lane-marks-band-label")).toEqual([
            "24 changes · Each of 3 differs",
        ]);
    });

    it("names a hand-picked row for its performers where every cue in it is theirs", () => {
        const marchers = trumpets(3);
        const { container } = renderEquipment(
            each("equipment", [1, 2, 3], run(0, 23)),
            { marchers },
        );
        expect(texts(container, "equipment-lane-part-name")).toEqual([
            "T1",
            "T2",
            "T3",
        ]);
        // The row says whose its cues are: its bars need not
        expect(all(container, "equipment-lane-cue-owner")).toHaveLength(0);
    });

    it("says whose a band's cues are in a row that holds cues for different performers", () => {
        const marchers = trumpets(2);
        // Cues a count long, so both performers' fit one hand-picked row
        const cues = [
            ...each("equipment", [1], run(0, 5), { length: 1 }),
            ...each("equipment", [2], run(20, 25), { length: 1 }),
        ];
        const { container } = renderEquipment(cues, { marchers });
        const parts = all(container, "equipment-lane-part");
        expect(parts).toHaveLength(1);
        expect(texts(parts[0]!, "equipment-lane-part-name")).toEqual([
            "Hand-picked",
        ]);
        expect(texts(parts[0]!, "equipment-lane-band-label")).toEqual([
            "6 changes · T1",
            "6 changes · T2",
        ]);
        expect(
            all(parts[0]!, "equipment-lane-band").map((band) =>
                band.getAttribute("aria-label"),
            ),
        ).toEqual([
            "6 changes for T1, Count 0 to Count 5.",
            "6 changes for T2, Count 20 to Count 25.",
        ]);
    });

    it("unfolds eight rows at most: the eighth sums up the rest", () => {
        const marchers = trumpets(10);
        const ids = marchers.map((m) => m.id);
        const { container, rows } = renderEquipment(
            each("equipment", ids, run(0, 23)),
            { marchers },
        );
        expect(rows.parts).toHaveLength(10);
        expect(all(container, "equipment-lane-part")).toHaveLength(
            MAX_PART_ROWS - 1,
        );
        const more = all(container, "equipment-lane-more-rows");
        expect(more).toHaveLength(1);
        expect(more[0]!.dataset.rows).toBe("3");
        expect(texts(container, "equipment-lane-more-rows-name")).toEqual([
            "+3 more",
        ]);
        // The rest's cues, three on each count, as one band
        expect(all(more[0]!, "equipment-lane-band")).toHaveLength(1);
        expect(texts(more[0]!, "equipment-lane-band-label")).toEqual([
            "24 changes",
        ]);
        // Its height is that of eight rows, open or about to be
        expect(equipmentLaneHeight(rows, true)).toBe(
            equipmentLaneHeight(
                { ...rows, parts: rows.parts.slice(0, 8) },
                true,
            ),
        );
    });

    it("says how many rows it unfolds, closed: never more than eight", () => {
        const marchers = trumpets(10);
        const { container } = renderEquipment(
            each(
                "equipment",
                marchers.map((m) => m.id),
                run(0, 23),
            ),
            { marchers, open: false },
        );
        expect(texts(container, "equipment-lane-more")).toEqual(["+8"]);
    });

    it("zooms in about the count clicked, and neither picks, seeks nor opens a menu", () => {
        const marchers = trumpets(3);
        const onZoom = vi.fn();
        const onSeek = vi.fn();
        const { container } = renderEquipment(
            each("equipment", [1, 2, 3], run(0, 23)),
            { marchers, onZoom, onSeek },
        );
        const band = all(container, "equipment-lane-band")[0]!;
        expect(band.tagName).toBe("BUTTON");
        expect(band.getAttribute("aria-label")).toBe(
            "23 changes, Count 0 to Count 22. Click to zoom in.",
        );
        act(() => {
            fireEvent.pointerDown(band, { button: 0, clientX: 40 });
            fireEvent.click(band, { detail: 1, clientX: 40 });
        });
        // 8 px a count to 48: six times the zoom, about the beat under the pointer (jsdom lays
        // nothing out, so the lane's left edge is at 0: 40 px in is beat 5)
        expect(onZoom).toHaveBeenCalledTimes(1);
        expect(onZoom).toHaveBeenCalledWith(BUSY_OPEN_PX, {
            beat: 5,
            clientX: 40,
        });
        expect(onSeek).not.toHaveBeenCalled();
        expect(useCueSelectionStore.getState().cueId).toBeNull();
        act(() => {
            fireEvent.contextMenu(band);
        });
        expect(document.querySelector('[role="menu"]')).toBeNull();
    });

    it("is a picture, not a button, where the timeline cannot zoom", () => {
        const marchers = trumpets(3);
        const { container } = renderEquipment(
            each("equipment", [1, 2, 3], run(0, 23)),
            { marchers },
        );
        const band = all(container, "equipment-lane-band")[0]!;
        expect(band.tagName).toBe("DIV");
        expect(band.getAttribute("role")).toBe("img");
        expect(band.getAttribute("aria-label")).toBe(
            "23 changes, Count 0 to Count 22.",
        );
    });

    it("marks a picked cue inside a band", () => {
        const marchers = trumpets(3);
        const cues = each("equipment", [1, 2, 3], run(0, 23));
        const { container } = renderEquipment(cues, { marchers });
        expect(all(container, "equipment-lane-band-picked")).toHaveLength(0);
        // T1's cue on count 5: in T1's row's band, and one of the cues in the band of marks
        const picked = cues.find(
            (c) => c.beatId === 105 && c.marcherIds[0] === 1,
        )!;
        act(() => {
            useCueSelectionStore.getState().pick(picked);
        });
        const marker = all(container, "equipment-lane-band-picked");
        expect(marker).toHaveLength(1);
        expect(marker[0]!.closest('[data-testid="equipment-lane-part"]')).toBe(
            all(container, "equipment-lane-part")[0],
        );
        expect(all(container, "equipment-lane-marks-band-picked")).toHaveLength(
            1,
        );
    });
});

describe("the Facing lane where its cues are too close to draw (UI-33)", () => {
    it("draws no band in a show whose turns have room", () => {
        const marchers = trumpets(2);
        const cues = [
            cue("facing", 4, [1, 2]),
            cue("facing", 12, [1, 2]),
            cue("facing", 20, [1]),
        ];
        const { container } = renderFacing(cues, {
            marchers,
            selectedIds: [1, 2],
            ppb: 16,
        });
        expect(container.querySelector('[data-testid$="-band"]')).toBeNull();
        expect(all(container, "facing-lane-key")).toHaveLength(2);
        expect(all(container, "facing-lane-diamond").length).toBeGreaterThan(0);
    });

    it("draws the diamonds as one band, and each row's turns as one band", () => {
        const marchers = trumpets(2);
        const { container } = renderFacing(each("facing", [1, 2], run(1, 12)), {
            marchers,
            selectedIds: [1, 2],
        });
        // Twelve diamonds 8 px apart
        expect(all(container, "facing-lane-key")).toHaveLength(0);
        const keys = all(container, "facing-lane-keys-band");
        expect(keys).toHaveLength(1);
        expect(keys[0]!.dataset.changes).toBe("12");
        expect(texts(container, "facing-lane-keys-band-label")).toEqual([
            "12 changes · Each of 2 differs",
        ]);
        // The band is beside the list of diamonds, not an option in it
        expect(keys[0]!.closest('[role="listbox"]')).toBeNull();
        // Each performer's row: no diamond, tab or grip in the band
        const rows = all(container, "facing-lane-row");
        expect(rows).toHaveLength(2);
        for (const row of rows) {
            expect(all(row, "facing-lane-band")).toHaveLength(1);
            // The last cue's hold lasts to the end of the show: it stays a bar, with its tab
            expect(all(row, "facing-lane-hold")).toHaveLength(1);
            expect(all(row, "facing-lane-turn-tab")).toHaveLength(1);
        }
        expect(texts(container, "facing-lane-row-name")).toEqual([
            "T11",
            "T21",
        ]);
    });

    it("unfolds eight rows at most: the eighth sums up the rest", () => {
        const marchers = trumpets(10);
        const ids = marchers.map((m) => m.id);
        const { container, lane } = renderFacing(
            each("facing", ids, run(1, 12)),
            { marchers, selectedIds: ids },
        );
        expect(all(container, "facing-lane-row")).toHaveLength(
            MAX_PART_ROWS - 1,
        );
        expect(texts(container, "facing-lane-more-rows-name")).toEqual([
            "+3 more",
        ]);
        expect(facingLaneHeight(lane, 10)).toBe(
            HEADER + ROW + MAX_PART_ROWS * ROW + PAD,
        );
        expect(
            container.querySelector<HTMLElement>('[data-testid="facing-lane"]')!
                .style.height,
        ).toBe(`${HEADER + ROW + MAX_PART_ROWS * ROW + PAD}px`);
    });

    it("zooms in from the keyboard: Enter on a band", () => {
        const marchers = trumpets(2);
        const onZoom = vi.fn();
        const { container } = renderFacing(each("facing", [1, 2], run(1, 12)), {
            marchers,
            selectedIds: [1, 2],
            onZoom,
        });
        const band = all(container, "facing-lane-keys-band")[0]!;
        expect(band.tagName).toBe("BUTTON");
        // Enter on a button is a click with no pointer
        act(() => {
            fireEvent.click(band, { detail: 0 });
        });
        expect(onZoom).toHaveBeenCalledTimes(1);
        expect(onZoom.mock.calls[0]![0]).toBe(BUSY_OPEN_PX);
    });

    it("steps the arrows along the diamonds that are drawn, past a band", () => {
        const marchers = trumpets(2);
        const cues = [1, 20, 21, 22, 40].map((count) =>
            cue("facing", count, [1, 2]),
        );
        const { container } = renderFacing(cues, { marchers });
        // Counts 20 to 22 are a band; 1 and 40 are diamonds
        expect(all(container, "facing-lane-keys-band")).toHaveLength(1);
        const keys = all(container, "facing-lane-key");
        expect(keys.map((key) => key.dataset.count)).toEqual(["1", "40"]);
        expect(keys.map((key) => key.tabIndex)).toEqual([0, -1]);
        act(() => {
            keys[0]!.focus();
        });
        act(() => {
            fireEvent.keyDown(keys[0]!, { key: "ArrowRight" });
        });
        expect(document.activeElement).toBe(keys[1]);
        act(() => {
            fireEvent.keyDown(keys[1]!, { key: "ArrowRight" });
        });
        expect(document.activeElement).toBe(keys[1]);
        act(() => {
            fireEvent.keyDown(keys[1]!, { key: "Home" });
        });
        expect(document.activeElement).toBe(keys[0]);
    });
});
