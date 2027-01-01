import { afterEach, beforeEach, describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type Marcher from "@/global/classes/Marcher";
import { useUiSettingsStore, type UiSettings } from "@/stores/UiSettingsStore";
import { pasteFormation } from "../clipboard/copyPaste";
import { pictureOf } from "../clipboard/picture";
import { clearPicture, keepPicture } from "../clipboard/pictureStore";
import { setShapeField } from "../field/shapeField";
import { shapeContextFor } from "../field/shapeFieldContext";
import { snapMirrorPoint } from "../tool/mirror";
import { NO_ROLES, toolEnvFor } from "../tool/toolEnv";
import { slotsOf } from "../tool/toolMachine";
import { useShapeToolStore } from "../tool/shapeToolStore";
import type { XY } from "../types";

/**
 * Paste with Coordinate Rounding set, as the app opens it: the copy moves by whole spots of the
 * rounding's grid (half steps with the Snap toggle off), and a mirrored paste can always be put
 * through the field's lines, on the grid or not.
 */

type Rounding = NonNullable<UiSettings["coordinateRounding"]>;

const fieldProperties =
    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const STEP = fieldProperties.pixelsPerStep;
const { xPixels: cx, yPixels: cy } = fieldProperties.centerFrontPoint;
const at = (x: number, y: number): XY => ({
    x: cx + x * STEP,
    y: cy - y * STEP,
});

/** Where the receiving marchers stand: the copy moves 20.3 steps across and 5.3 back onto them */
const COPIED = [at(-30, 10), at(-28, 10), at(-26, 10)];
const STANDING = [at(-9.7, 15.3), at(-7.7, 15.3), at(-5.7, 15.3)];
const drawn = new Map(STANDING.map((p, i) => [i + 1, p]));
const field = {
    fieldProperties,
    zoom: () => 1,
    marchers: () =>
        [...drawn.keys()].map(
            (id) => ({ id, drill_prefix: "M", drill_order: id }) as Marcher,
        ),
    drawn: (ids: readonly number[]) =>
        new Map(ids.map((id) => [id, drawn.get(id)!])),
};

const roundTo = (coordinateRounding: Rounding) => {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({ ...uiSettings, coordinateRounding });
};
/** The open paste's spots, in steps from the front of the 50, left to right */
const spots = () =>
    slotsOf(useShapeToolStore.getState().tool!, shapeContextFor(field))
        .map((s) => [(s.x - cx) / STEP, (cy - s.y) / STEP] as const)
        .sort((a, b) => a[0] - b[0]);
const mirrorPoint = () => useShapeToolStore.getState().tool!.mirror!.point;

const closePaste = () =>
    useShapeToolStore.setState({ tool: null, openedAt: null, moment: null });

beforeEach(() => {
    localStorage.clear();
    setShapeField({ ...field, fieldProperties: () => fieldProperties });
    keepPicture(pictureOf({ positions: COPIED, shape: null, stepPx: STEP })!);
});

afterEach(() => {
    closePaste();
    clearPicture();
    setShapeField(null);
    roundTo({ nearestXSteps: 0, nearestYSteps: 0 });
    useUiSettingsStore.getState().setSnap(true);
});

describe("Paste with Coordinate Rounding set", () => {
    it("moves the copy by whole spots of each axis's grid", () => {
        roundTo({ nearestXSteps: 0.25, nearestYSteps: 1 });
        expect(pasteFormation([1, 2, 3])).toBe(true);
        const [first] = spots();
        expect(first![0]).toBeCloseTo(-9.75, 6);
        expect(first![1]).toBeCloseTo(15, 6);
    });

    it("moves it by half steps with the Snap toggle off", () => {
        roundTo({ nearestXSteps: 4, nearestYSteps: 4 });
        useUiSettingsStore.getState().setSnap(false);
        expect(pasteFormation([1, 2, 3])).toBe(true);
        const [first] = spots();
        expect(first![0]).toBeCloseTo(-9.5, 6);
        expect(first![1]).toBeCloseTo(15.5, 6);
    });
});

describe("Paste mirrored on a grid that leaves out the 50", () => {
    const OFFSET: Rounding = {
        nearestXSteps: 0.25,
        nearestYSteps: 0.25,
        referencePointX: 0.1,
        referencePointY: 0.1,
    };

    it("opens through the 50, an exact mirror image", () => {
        roundTo(OFFSET);
        expect(pasteFormation([1, 2, 3], { mirrored: true })).toBe(true);
        expect(mirrorPoint().x).toBeCloseTo(cx, 9);
        spots().forEach(([x], i) => expect(x).toBeCloseTo(26 + 2 * i, 6));
    });

    it("lets the mirror point be dragged back onto the 50, or a yard line", () => {
        roundTo(OFFSET);
        const env = toolEnvFor(field, NO_ROLES);
        for (const line of [0, 8]) {
            const p = snapMirrorPoint(at(line + 0.05, 20.03), env);
            expect((p.x - cx) / STEP).toBeCloseTo(line, 6);
        }
        // Away from the lines, on the grid
        const p = snapMirrorPoint(at(3.05, 20.03), env);
        expect((p.x - cx) / STEP).toBeCloseTo(3.1, 2);
    });
});
