import { afterEach, describe, expect, it, vi } from "vitest";
import type { FieldModeDrawing } from "@/field/editor/fieldEditor";
import { useStartFlagKeyStore } from "@/stores/StartFlagKeyStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { DEFAULT_START_FLAG_POSITIONS } from "@/timeline/startFlagLevels";
import type { PlacedBox } from "../placedBox";
import { placedPickDrawing } from "../placedPick";

// Where the members start the move: two marchers walking in from the left
vi.mock("../../field/previewContext", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../field/previewContext")>()),
    originsAtStart: (ids: readonly number[]) =>
        new Map(ids.map((id) => [id, { x: 0, y: id * 10 }])),
}));

/**
 * A selected placed shape at rest draws where its marchers start, which a press begins picking
 * from, and adds no walks: start flag positions draw each marcher's path, and the shape's Pathways
 * button its own (owner, 2026-12-20).
 */

const box = {
    recipe: {
        members: [
            { marcherId: 1, x: 100, y: 10, slot: 0 },
            { marcherId: 2, x: 100, y: 20, slot: 1 },
        ],
    },
} as unknown as PlacedBox;

const drawingWith = (walks: FieldModeDrawing["walks"]): FieldModeDrawing =>
    ({ stage: "open", spots: [], walks }) as unknown as FieldModeDrawing;

afterEach(() => {
    useUiSettingsStore
        .getState()
        .setStartFlagPositions(DEFAULT_START_FLAG_POSITIONS);
    useStartFlagKeyStore.setState({ held: false, latched: false });
});

describe("a selected placed shape at rest", () => {
    it("draws the starts and no walks, whatever start flag positions show", () => {
        for (const paths of ["off", "selected", "all"] as const) {
            useUiSettingsStore.getState().setStartFlagPositions({
                ...DEFAULT_START_FLAG_POSITIONS,
                always: { dots: "selected", paths },
            });
            for (const held of [false, true]) {
                useStartFlagKeyStore.setState({ held });
                const drawing = placedPickDrawing(drawingWith([]), box, true);
                expect(drawing.rings).toEqual([
                    { x: 0, y: 10 },
                    { x: 0, y: 20 },
                ]);
                expect(drawing.walks).toEqual([]);
            }
        }
    });

    it("keeps the walks its Pathways button draws", () => {
        const walks = [{ from: { x: 0, y: 10 }, to: { x: 100, y: 10 } }];
        expect(placedPickDrawing(drawingWith(walks), box, true).walks).toEqual(
            walks,
        );
    });
});
