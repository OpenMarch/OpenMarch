import { afterEach, describe, expect, it, vi } from "vitest";
import type { FieldModeDrawing } from "@/field/editor/fieldEditor";
import { useStartFlagKeyStore } from "@/stores/StartFlagKeyStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import {
    DEFAULT_START_FLAG_POSITIONS,
    type StartFlagLevel,
} from "@/timeline/startFlagLevels";
import type { PlacedBox } from "../placedBox";
import { placedPickDrawing } from "../placedPick";

// Where the members start the move: two marchers walking in from the left
vi.mock("../../field/previewContext", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../field/previewContext")>()),
    originsAtStart: (ids: readonly number[]) =>
        new Map(ids.map((id) => [id, { x: 0, y: id * 10 }])),
}));

/**
 * A selected placed shape at rest (#1543) draws where its marchers start, which a press begins
 * picking from, and each one's walk into it. The walks are their previous paths, so they follow
 * start flag positions' paths level: Off hides them (owner, 2026-12-19).
 */

const box = {
    recipe: {
        members: [
            { marcherId: 1, x: 100, y: 10, slot: 0 },
            { marcherId: 2, x: 100, y: 20, slot: 1 },
        ],
    },
} as unknown as PlacedBox;

const base = (): FieldModeDrawing =>
    ({ stage: "open", spots: [], walks: [] }) as unknown as FieldModeDrawing;

const pathsAlways = (paths: StartFlagLevel) => {
    const settings = useUiSettingsStore.getState();
    settings.setStartFlagPositions({
        ...DEFAULT_START_FLAG_POSITIONS,
        always: { dots: "selected", paths },
    });
};

afterEach(() => {
    useUiSettingsStore
        .getState()
        .setStartFlagPositions(DEFAULT_START_FLAG_POSITIONS);
    useStartFlagKeyStore.setState({ held: false, latched: false });
});

describe("a selected placed shape's walks at rest", () => {
    it("draws only the starts with start flag positions' paths Off", () => {
        pathsAlways("off");
        const drawing = placedPickDrawing(base(), box, true);
        expect(drawing.rings).toEqual([
            { x: 0, y: 10 },
            { x: 0, y: 20 },
        ]);
        expect(drawing.walks).toEqual([]);
    });

    it("draws each member's walk with paths on Selected or All", () => {
        for (const level of ["selected", "all"] as const) {
            pathsAlways(level);
            const drawing = placedPickDrawing(base(), box, true);
            expect(drawing.walks).toEqual([
                { from: { x: 0, y: 10 }, to: { x: 100, y: 10 } },
                { from: { x: 0, y: 20 }, to: { x: 100, y: 20 } },
            ]);
        }
    });

    it("draws the walks while N is held, with Always paths Off", () => {
        pathsAlways("off");
        useStartFlagKeyStore.setState({ held: true });
        expect(placedPickDrawing(base(), box, true).walks).toHaveLength(2);
        useStartFlagKeyStore.setState({ held: false });
        expect(placedPickDrawing(base(), box, true).walks).toEqual([]);
    });
});
