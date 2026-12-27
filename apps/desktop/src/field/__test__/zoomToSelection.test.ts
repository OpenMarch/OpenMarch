import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldRect } from "@/field/editor/selectionArea";
import { DOT_RADIUS } from "@/field/editor/hitTest";
import { FRAME_MARGIN_PX } from "@/field/editor/view";
import type { QuarterTurns } from "../three/fieldView";
import { fieldToElement } from "../three/fieldView";
import {
    MAX_FRAME_ZOOM,
    zoomToSelection,
    zoomToSelectionRefusal,
} from "../zoomToSelection";

const state = {
    bounds: null as FieldRect | null,
    turn: 0 as QuarterTurns,
    editor: true,
    editMode: false,
};
const glideTo = vi.fn();
const glideToFit = vi.fn();

vi.mock("@/field/editor/activeFieldEditor", () => ({
    activeFieldEditor: () =>
        state.editor ? { selectionBounds: () => state.bounds } : null,
}));
vi.mock("@/field/editMode/fieldEditModeStore", () => ({
    fieldEditMode: { isActive: () => state.editMode },
}));
vi.mock("../three/fieldNavigation", () => ({
    glideTo: (...args: unknown[]) => glideTo(...args),
    glideToFit: () => glideToFit(),
}));
const FIELD = { width: 1600, height: 850 };
vi.mock("../three/fieldView", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../three/fieldView")>()),
    useFieldViewStore: {
        getState: () => ({
            width: 1000,
            height: 600,
            zoom: 1,
            panX: 0,
            panY: 0,
            baseZoom: 0.5,
            field: FIELD,
            turn: state.turn,
            angle: (state.turn * Math.PI) / 2,
        }),
    },
}));

beforeEach(() => {
    state.bounds = null;
    state.turn = 0;
    state.editor = true;
    state.editMode = false;
});
afterEach(() => {
    glideTo.mockReset();
    glideToFit.mockReset();
});

describe("zoomToSelection (#443)", () => {
    it("glides to frame the selection, centered", () => {
        state.bounds = { left: 100, top: 100, right: 300, bottom: 200 };
        zoomToSelection();
        expect(glideToFit).not.toHaveBeenCalled();
        const to = glideTo.mock.calls[0]![0];
        expect(to.panX + 200 * to.zoom).toBeCloseTo(500);
        expect(to.panY + 150 * to.zoom).toBeCloseTo(300);
    });

    it("zooms in no further than its cap past the base zoom, for one marcher", () => {
        state.bounds = { left: 50, top: 50, right: 50, bottom: 50 };
        zoomToSelection();
        expect(glideTo.mock.calls[0]![0].zoom).toBe(0.5 * MAX_FRAME_ZOOM);
    });

    it("glides to the fit with nothing selected", () => {
        zoomToSelection();
        expect(glideToFit).toHaveBeenCalledOnce();
        expect(glideTo).not.toHaveBeenCalled();
    });

    it("leaves the view alone in the Edit field mode", () => {
        state.editMode = true;
        state.bounds = { left: 0, top: 0, right: 10, bottom: 10 };
        zoomToSelection();
        expect(glideTo).not.toHaveBeenCalled();
        expect(glideToFit).not.toHaveBeenCalled();
    });

    // Review item 1: with the field turned, the box is framed where the turned view draws it
    it.each([0, 1, 2, 3] as const)(
        "frames the selection where it's drawn with the field turned %i quarter turns",
        (turn) => {
            state.turn = turn;
            state.bounds = { left: 100, top: 100, right: 300, bottom: 200 };
            zoomToSelection();
            const to = {
                ...glideTo.mock.calls[0]![0],
                field: FIELD,
                turn,
            };
            const middle = fieldToElement(to, 200, 150);
            expect(middle.x).toBeCloseTo(500);
            expect(middle.y).toBeCloseTo(300);
            for (const [x, y] of [
                [100, 100],
                [300, 100],
                [100, 200],
                [300, 200],
            ] as const) {
                const p = fieldToElement(to, x, y);
                expect(p.x).toBeGreaterThan(0);
                expect(p.x).toBeLessThan(1000);
                expect(p.y).toBeGreaterThan(0);
                expect(p.y).toBeLessThan(600);
            }
        },
    );

    // A box wide on the field: fitted by its width unturned, by its height a quarter turn on,
    // where it stands tall on screen. Room for the dots (3 dot radii) on each side
    it.each([
        [0, "across", 1000],
        [1, "down", 600],
    ] as const)(
        "zooms to fit the box as drawn at turn %i (%s)",
        (turn, _fits, pane) => {
            state.turn = turn;
            state.bounds = { left: 100, top: 100, right: 900, bottom: 300 };
            zoomToSelection();
            expect(glideTo.mock.calls[0]![0].zoom).toBeCloseTo(
                (pane - 2 * FRAME_MARGIN_PX) / (800 + 6 * DOT_RADIUS),
            );
        },
    );
});

// Review item 3: the key and the palette say why it does nothing
describe("zoomToSelectionRefusal (#443)", () => {
    it("refuses in the Edit field mode, which holds the view still", () => {
        expect(
            zoomToSelectionRefusal({ editingField: true, fieldShown: true }),
        ).toBe("editField");
    });

    it("refuses with no 2D field on screen", () => {
        expect(
            zoomToSelectionRefusal({ editingField: false, fieldShown: false }),
        ).toBe("noField");
    });

    it("lets it run with the 2D field on screen", () => {
        expect(
            zoomToSelectionRefusal({ editingField: false, fieldShown: true }),
        ).toBeNull();
    });
});
