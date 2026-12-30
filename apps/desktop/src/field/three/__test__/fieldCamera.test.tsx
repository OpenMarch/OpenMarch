import { render } from "@testing-library/react";
import { OrthographicCamera } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldProperties } from "@openmarch/core";
import { pitAreasOf, type PitAreaEquipment } from "@/field/pitStrip";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { setView } from "../fieldNavigation";
import { useFieldViewStore } from "../fieldView";
import { FieldCamera } from "../ThreeField";

/** What sets the view again as the show changes (#1266): the field's own size, never the equipment beside it */

const three = vi.hoisted(() => ({
    size: { width: 1000, height: 600 },
    camera: null as unknown,
    invalidate: () => {},
}));
vi.mock("@react-three/fiber", async (original) => ({
    ...(await original<typeof import("@react-three/fiber")>()),
    useThree: (read: (state: typeof three) => unknown) => read(three),
    useFrame: () => {},
}));

const FOOTBALL = FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const FRONT = FOOTBALL.centerFrontPoint.yPixels;

const refs = {
    fitted: { current: false },
    opened: { current: false },
    settled: { current: false },
};
const laidOut = () => true;

const camera = (
    equipment: readonly PitAreaEquipment[],
    fieldProperties: FieldProperties = FOOTBALL,
) => (
    <FieldCamera
        fieldProperties={fieldProperties}
        strips={pitAreasOf(fieldProperties, equipment)}
        ready
        complete
        laidOut={laidOut}
        {...refs}
    />
);

const MARIMBA = { x: 900, y: FRONT + 70, radius: 30 };
const view = () => {
    const { zoom, baseZoom, panX, panY } = useFieldViewStore.getState();
    return { zoom, baseZoom, panX, panY };
};
/** The size of the area the view fits: the field and the strips beside it */
const fittedArea = () => useFieldViewStore.getState().field;

/** The show open with `equipment`, its view settled */
const open = (equipment: readonly PitAreaEquipment[]) => {
    const { rerender } = render(camera(equipment));
    refs.settled.current = true;
    return rerender;
};

beforeEach(() => {
    three.camera = new OrthographicCamera();
    for (const ref of Object.values(refs)) ref.current = false;
});

describe("the view as equipment changes beside the field", () => {
    const changes: [
        string,
        readonly PitAreaEquipment[],
        readonly PitAreaEquipment[],
    ][] = [
        ["the first piece placed in front of it", [], [MARIMBA]],
        [
            "the first piece placed behind it",
            [],
            [{ x: 900, y: -70, radius: 30 }],
        ],
        [
            "a piece moved further out",
            [MARIMBA],
            [{ ...MARIMBA, y: FRONT + 200 }],
        ],
        ["the last piece taken away", [MARIMBA], []],
    ];

    it.each(changes)("stays as it opened: %s", (_name, before, after) => {
        const rerender = open(before);
        const opened = view();
        const area = fittedArea();
        rerender(camera(after));
        expect(fittedArea()).not.toEqual(area);
        expect(view()).toEqual(opened);
    });

    it.each(changes)("stays where it was moved to: %s", (_n, before, after) => {
        const rerender = open(before);
        const { width, height, zoom } = useFieldViewStore.getState();
        setView({ width, height, zoom: zoom * 3, panX: -500, panY: -300 });
        const moved = view();
        const area = fittedArea();
        rerender(camera(after));
        expect(fittedArea()).not.toEqual(area);
        expect(view()).toEqual(moved);
    });

    it("is fitted again for a field of another size", () => {
        const rerender = open([MARIMBA]);
        const opened = view();
        rerender(
            camera(
                [MARIMBA],
                FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_WITH_END_ZONES,
            ),
        );
        expect(view().zoom).toBeLessThan(opened.zoom);
        expect(view().zoom).toBe(view().baseZoom);
    });
});
