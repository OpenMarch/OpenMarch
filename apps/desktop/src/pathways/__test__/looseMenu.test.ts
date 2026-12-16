import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type { FieldPointer } from "@/field/editor/fieldEditor";
import type { PathTarget } from "../pathTarget";

// The store is already loaded by the test setup, so it's loaded again with its write stubbed
vi.resetModules();
const writeGroupPath = vi.fn(
    async ({ marcherIds }: { marcherIds: readonly number[] }) => ({
        result: { marcherIds },
        shared: [] as string[],
    }),
);
vi.doMock("@/db-functions/timelineLoosePaths", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("@/db-functions/timelineLoosePaths")
    >()),
    writeGroupPath,
}));
const {
    clearPath,
    removePath,
    setPathSelectionPort,
    showPath,
    usePathPenStore,
} = await import("../pathPenStore");
const { drawingOf, pathPenMode } = await import("../pathPenMode");
const { setShapeField } = await import("@/shapes/field/shapeField");

/**
 * #1376: a path drawn for a hand-picked block is a loose path, one copy per marcher. A right-click
 * on one marcher's line with the whole block selected keeps the block selected, so the menu's
 * Remove path removes every copy, not only the one under the pointer.
 */

const fieldProperties =
    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const STEP = fieldProperties.pixelsPerStep;
const ZOOM = 2;
const IDS = [10, 11, 12];

const loose: PathTarget = {
    timelineId: 1,
    transitionId: 7,
    marcherId: 10,
    start: 0,
    end: 8,
    from: { x: 0, y: 0 },
    to: { x: 8 * STEP, y: 0 },
    routeId: 9,
    points: [{ id: "c1", at: [4 * STEP, 4 * STEP] }],
    group: {
        members: IDS.map((m, i) => ({
            marcherId: m,
            transitionId: 7,
            drill: `B${i + 1}`,
            offset: { x: 0, y: i * 4 * STEP },
            from: { x: 0, y: i * 4 * STEP },
            to: { x: 8 * STEP, y: i * 4 * STEP },
            laneId: m,
            slot: i,
            adjust: null,
        })),
        outside: [],
        loose: true,
    },
};

const picked = { ids: [] as readonly number[] };

beforeEach(() => {
    writeGroupPath.mockClear();
    setPathSelectionPort({
        get: () => picked.ids,
        set: (ids) => {
            picked.ids = ids;
        },
    });
    setShapeField({
        fieldProperties: () => fieldProperties,
        zoom: () => ZOOM,
        marchers: () => [],
        drawn: () => new Map(),
    });
    // The whole block selected, its loose path shown
    picked.ids = IDS;
    usePathPenStore.setState({ ownable: IDS });
    showPath(loose, "3");
});

afterEach(() => {
    clearPath();
    usePathPenStore.setState({ ownable: [] });
    setPathSelectionPort(null);
    setShapeField(null);
});

/** A point on marcher `id`'s own line, as drawn */
const onLineOf = (id: number): FieldPointer => {
    const d = drawingOf(usePathPenStore.getState().session)!;
    const line = d.lanes![d.laneIds!.indexOf(id)]!;
    const at = line[Math.floor(line.length / 2)]!;
    return {
        field: { x: at.x, y: at.y },
        screen: { x: at.x * ZOOM, y: at.y * ZOOM },
        button: 2,
        shift: false,
    } as FieldPointer;
};

describe("a right-click on a loose path's line (#1376)", () => {
    it("keeps the block selected and offers Remove path", () => {
        const actions = pathPenMode.fieldMenuAt(onLineOf(11));
        expect(actions).toContain("removePath");
        expect([...picked.ids].sort()).toEqual(IDS);
        expect(
            usePathPenStore
                .getState()
                .session?.target.group?.members.map((m) => m.marcherId),
        ).toEqual(IDS);
    });

    it("Remove path from that menu removes the path for every selected marcher", async () => {
        pathPenMode.fieldMenuAt(onLineOf(12));
        await removePath();
        expect(writeGroupPath).toHaveBeenCalledTimes(1);
        expect(writeGroupPath.mock.calls[0]![0].marcherIds).toEqual(IDS);
    });

    it("on an unselected marcher's line still selects that marcher alone", () => {
        picked.ids = [10, 11];
        usePathPenStore.setState({ ownable: IDS });
        pathPenMode.fieldMenuAt(onLineOf(12));
        expect(picked.ids).toEqual([12]);
    });
});
