import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createResolver, type Resolver } from "@openmarch/core";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type { FieldModeDrawing } from "@/field/editor/fieldEditor";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { sc05 } from "@/timeline/fixtures/scenarioFixtures";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { positionsThroughMove } from "../field/previewContext";
import { setShapeField } from "../field/shapeField";
import type { PlacedBox } from "../placed/placedBox";
import { placedPickDrawing } from "../placed/placedPick";
import { useMovePreviewStore } from "../tool/movePreview";
import { previewDrawing } from "../tool/movePreviewDrawing";
import type { XY } from "../types";

/**
 * Preview on a placed shape puts each marcher where playback has it at that moment of the move
 * (#1106): along its Follow trail, not straight from where it starts to its spot.
 * QA-SC-05: 16 marchers in a circle follow the leader into a squiggle over beats [8, 24).
 */

const IDS = Array.from({ length: 16 }, (_, i) => i + 1);
let resolver: Resolver;

const at = (id: number, beat: number): XY => {
    const [x, y] = resolver.positionAt(id, beat);
    return { x, y };
};

beforeEach(() => {
    resolver = createResolver(sc05().show);
    useTimelineResolverStore.setState({
        status: "ready",
        resolver,
        version: 1,
        error: null,
    });
    useTimelineSelectionStore.setState({
        selection: { kind: "range", start: 8, end: 24 },
        isolation: null,
    });
});

afterEach(() => {
    useTimelineResolverStore.setState({
        status: "off",
        resolver: null,
        version: 0,
        error: null,
    });
    useTimelineSelectionStore.setState({
        selection: { kind: "home" },
        isolation: null,
    });
    useMovePreviewStore.setState({ t: null, playing: false });
    setShapeField(null);
});

const onField = () =>
    setShapeField({
        fieldProperties: () =>
            FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES,
        zoom: () => 1,
        marchers: () => [],
        drawn: () => new Map(),
    });

describe("positionsThroughMove", () => {
    it("is where playback has each marcher, from the start flag to the playhead", () => {
        for (const t of [0, 0.25, 0.5, 1]) {
            const along = positionsThroughMove(IDS, t);
            for (const id of IDS) {
                const want = at(id, 8 + 16 * t);
                expect(along.get(id)!.x).toBeCloseTo(want.x, 9);
                expect(along.get(id)!.y).toBeCloseTo(want.y, 9);
            }
        }
    });

    it("follows the trail, not a straight line from start to spot", () => {
        const along = positionsThroughMove(IDS, 0.5);
        // How far each marcher is, half way, from the straight line's half way point
        const offLine = IDS.map((id) => {
            const from = at(id, 8);
            const to = at(id, 24);
            const p = along.get(id)!;
            return Math.hypot(
                p.x - (from.x + to.x) / 2,
                p.y - (from.y + to.y) / 2,
            );
        });
        expect(Math.max(...offLine)).toBeGreaterThan(1);
    });

    it("has nobody at Home, where there is no move", () => {
        useTimelineSelectionStore.setState({ selection: { kind: "home" } });
        expect(positionsThroughMove(IDS, 0.5).size).toBe(0);
    });

    it("leaves out marchers the timeline doesn't have", () => {
        expect(positionsThroughMove([1, 999], 0.5).has(999)).toBe(false);
    });
});

describe("previewDrawing", () => {
    it("draws a marcher where its move says it is, else straight from start to spot", () => {
        onField();
        const drawing = {
            ringIds: [1, 2],
            rings: [
                { x: 0, y: 0 },
                { x: 0, y: 0 },
            ],
        } as unknown as FieldModeDrawing;
        const shown = previewDrawing(drawing, 0.5, (t) => [
            {
                id: 1,
                from: { x: 0, y: 0 },
                to: { x: 10, y: 0 },
                at: { x: 5, y: 7 * t },
            },
            { id: 2, from: { x: 0, y: 0 }, to: { x: 0, y: 10 } },
        ]);
        expect(shown.rings).toEqual([
            { x: 5, y: 3.5 },
            { x: 0, y: 5 },
        ]);
    });
});

describe("previewDrawing after a save", () => {
    it("draws the same drawing at the same moment again once the timeline changes", () => {
        onField();
        const drawing = {
            ringIds: [1],
            rings: [{ x: 0, y: 0 }],
        } as unknown as FieldModeDrawing;
        let y = 1;
        const moves = () => [
            {
                id: 1,
                from: { x: 0, y: 0 },
                to: { x: 0, y: 0 },
                at: { x: 0, y },
            },
        ];
        expect(previewDrawing(drawing, 0.5, moves).rings).toEqual([
            { x: 0, y: 1 },
        ]);
        y = 2;
        useTimelineResolverStore.setState((s) => ({ version: s.version + 1 }));
        expect(previewDrawing(drawing, 0.5, moves).rings).toEqual([
            { x: 0, y: 2 },
        ]);
    });
});

describe("Preview on a placed shape", () => {
    /** The squiggle the circle follows into, as a placed shape: its members on their end spots */
    const squiggle = () =>
        ({
            recipe: {
                members: IDS.map((id, slot) => ({
                    marcherId: id,
                    slot,
                    ...at(id, 24),
                })),
            },
        }) as unknown as PlacedBox;

    it("walks each marcher where playback has it, along the Follow trail", () => {
        onField();
        const box = squiggle();
        for (const t of [0.25, 0.5, 0.75]) {
            useMovePreviewStore.setState({ t, playing: false });
            const shown = placedPickDrawing(
                {} as unknown as FieldModeDrawing,
                box,
            );
            expect(shown.ringIds).toEqual(IDS);
            IDS.forEach((id, i) => {
                const want = at(id, 8 + 16 * t);
                expect(shown.rings![i]!.x).toBeCloseTo(want.x, 9);
                expect(shown.rings![i]!.y).toBeCloseTo(want.y, 9);
            });
        }
    });

    it("walks a spot still being saved straight to it, then the saved walk once it lands", () => {
        onField();
        const saved = squiggle();
        // T1's new spot, not yet in the timeline: playback still ends at the old one
        const moved = {
            recipe: {
                members: saved.recipe.members.map((m, i) =>
                    i === 0 ? { ...m, x: m.x + 40, y: m.y } : m,
                ),
            },
        } as unknown as PlacedBox;
        useMovePreviewStore.setState({ t: 0.5, playing: false });
        const drawing = {} as unknown as FieldModeDrawing;
        const shown = placedPickDrawing(drawing, moved);
        const start = at(1, 8);
        const spot = moved.recipe.members[0]!;
        expect(shown.rings![0]!.x).toBeCloseTo((start.x + spot.x) / 2, 9);
        expect(shown.rings![0]!.y).toBeCloseTo((start.y + spot.y) / 2, 9);
        // Everyone else is saved: still on the trail
        expect(shown.rings![1]!.x).toBeCloseTo(at(2, 16).x, 9);

        // The save lands: the walk to the new spot is playback's
        const again = placedPickDrawing(drawing, saved);
        expect(again.rings![0]!.x).toBeCloseTo(at(1, 16).x, 9);
        expect(again.rings![0]!.y).toBeCloseTo(at(1, 16).y, 9);
    });
});
