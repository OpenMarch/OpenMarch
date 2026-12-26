import { afterEach, describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type { Roles } from "@/input/modifierRoles";
import { useUiSettingsStore, type UiSettings } from "@/stores/UiSettingsStore";
import { boxTool } from "../box/boxTool";
import type { BoxParams } from "../box/boxGeometry";
import { circleTool } from "../circle/circleTool";
import { radiusOf } from "../circle/circleGeometry";
import { scaleKeepingRatio, scrubKeepingRatio } from "../frame/scale";
import { turnShape } from "../frame/gestures";
import type { ShapeField } from "../field/shapeField";
import { lineTool } from "../line/lineTool";
import { lineInterval, type LineParams } from "../line/lineGeometry";
import { NO_ROLES, shapeNudge, toolEnvFor } from "../tool/toolEnv";
import type { AnyToolKind, ToolEnv } from "../tool/toolKind";
import type { ShapeContext, XY } from "../types";

/**
 * Shapes on Coordinate Rounding's grid: each axis's step size and offset, half steps where an axis
 * has none. Every marcher a box or a straight line places stands on it, and stays there through
 * the editor's changes.
 */

type Rounding = NonNullable<UiSettings["coordinateRounding"]>;

const fieldProperties =
    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const STEP = fieldProperties.pixelsPerStep;
const { xPixels: cx, yPixels: cy } = fieldProperties.centerFrontPoint;
const field = {
    fieldProperties,
    zoom: () => 1,
    marchers: () => [],
    drawn: () => new Map(),
} as unknown as ShapeField;
const ctx: ShapeContext = { stepPx: STEP, snapPoint: (p) => p };

const QUARTER: Rounding = { nearestXSteps: 0.25, nearestYSteps: 0.25 };
const OFFSET: Rounding = {
    ...QUARTER,
    referencePointX: 0.1,
    referencePointY: 0.1,
};
/** Coarser side to side than front to back */
const MIXED: Rounding = { nearestXSteps: 1, nearestYSteps: 0.25 };
/** Only side to side: half steps front to back */
const ONLY_X: Rounding = { nearestXSteps: 0.25, nearestYSteps: 0 };
const GRIDS: [string, Rounding][] = [
    ["¼ step", QUARTER],
    ["¼ step, offset 0.1", OFFSET],
    ["1 step across, ¼ deep", MIXED],
    ["¼ step across only", ONLY_X],
];

const envWith = (
    rounding: Rounding | null,
    roles: Partial<Roles> = {},
    snapOn = true,
) => toolEnvFor(field, { ...NO_ROLES, ...roles }, { rounding, snapOn });
const at = (x: number, y: number): XY => ({
    x: cx + x * STEP,
    y: cy - y * STEP,
});
const spotsOf = (kind: AnyToolKind, p: unknown, n: number): readonly XY[] =>
    kind.shape.generate(p, n, ctx);

/** Every spot on `rounding`'s grid, worked out here from the field's center front */
function expectOnGrid(spots: readonly XY[], r: Rounding) {
    const off = (steps: number, unit: number, from: number) => {
        const units = (steps - from) / unit;
        return Math.abs(units - Math.round(units));
    };
    for (const p of spots) {
        expect(
            off(
                (p.x - cx) / STEP,
                r.nearestXSteps || 0.5,
                r.referencePointX ?? 0,
            ),
        ).toBeLessThan(0.01);
        expect(
            off(
                (p.y - cy) / STEP,
                r.nearestYSteps || 0.5,
                r.referencePointY ?? 0,
            ),
        ).toBeLessThan(0.01);
    }
}
const drawLine = (env: ToolEnv, n: number, from: XY, to: XY) =>
    lineTool.draw(from, to, n, env) as LineParams;
const drawBox = (env: ToolEnv, n: number, from: XY, to: XY) =>
    boxTool.draw(from, to, n, env) as BoxParams;
const spacings = (p: BoxParams) => [p.across / STEP, p.deep / STEP];

afterEach(() => {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({
        ...uiSettings,
        coordinateRounding: { nearestXSteps: 0, nearestYSteps: 0 },
    });
});

describe.each(GRIDS)("rounding to %s", (_name, rounding) => {
    const env = envWith(rounding);

    it.each([
        ["level", 12.2, 0.05],
        ["straight up the field", 0.05, 13.1],
        ["diagonal", 11.7, 8.3],
        ["backward diagonal", -9.4, 14.2],
    ])("puts every marcher of a %s line on it", (_way, dx, dy) => {
        for (const n of [2, 5, 6, 9]) {
            const p = drawLine(env, n, at(3.3, 10.2), at(3.3 + dx, 10.2 + dy));
            expectOnGrid(spotsOf(lineTool, p, n), rounding);
        }
    });

    it("keeps a line on it as an end is dragged, and from the center", () => {
        for (const roles of [{}, { fromCenter: true }]) {
            const e = envWith(rounding, roles);
            const p = drawLine(env, 6, at(0, 10), at(10, 10));
            for (const to of [at(14.3, 10.1), at(9.2, 16.4), at(-12, 11)]) {
                const q = lineTool.dragHandle(p, 6, "p1", to, e);
                expect(q).not.toBe(p);
                expectOnGrid(spotsOf(lineTool, q, 6), rounding);
            }
        }
    });

    it("puts every marcher of a box on it, drawn, stretched and moved", () => {
        const p = drawBox(env, 24, at(1.3, 9.2), at(14.9, 20.4));
        expectOnGrid(spotsOf(boxTool, p, 24), rounding);
        const wide = boxTool.dragHandle(p, 24, "se", at(19.7, 3.3), env);
        expect(wide).not.toEqual(p);
        expectOnGrid(spotsOf(boxTool, wide, 24), rounding);
        const moved = boxTool.move(p, 24, { x: 3.37 * STEP, y: -21 }, env);
        expectOnGrid(spotsOf(boxTool, moved, 24), rounding);
    });

    it("keeps a box and a line on it through Expand and Shrink, without walking away", () => {
        const shapes: [AnyToolKind, unknown, number][] = [
            [boxTool, drawBox(env, 24, at(1, 9), at(14, 20)), 24],
            [boxTool, drawBox(env, 15, at(1, 9), at(14, 20)), 15],
            [lineTool, drawLine(env, 6, at(1, 9), at(12, 9)), 6],
            [lineTool, drawLine(env, 6, at(1, 9), at(12, 19)), 6],
        ];
        for (const [kind, p, n] of shapes) {
            const start = kind.frameOf(p, n).center;
            let now = p;
            for (const by of [1, 1, 1, 1, 1, 1, -1, -1, -1, -1] as const) {
                now = scaleKeepingRatio(kind, now, n, by, "c", env);
                expectOnGrid(spotsOf(kind, now, n), rounding);
                const { x, y } = kind.frameOf(now, n).center;
                // At most half a spot either way, however many presses
                expect(Math.abs(x - start.x)).toBeLessThanOrEqual(
                    env.rounding!.x! / 2 + 0.01,
                );
                expect(Math.abs(y - start.y)).toBeLessThanOrEqual(
                    (env.rounding!.y ?? STEP / 2) / 2 + 0.01,
                );
            }
        }
    });

    it("keeps a box turned a quarter on it as its spacing is dragged", () => {
        const drawn = drawBox(env, 24, at(1, 9), at(14, 20));
        const p = turnShape(
            boxTool,
            drawn,
            24,
            Math.PI / 2,
            "c",
            env,
        ) as BoxParams;
        for (const key of ["across", "deep"]) {
            const param = boxTool.params.find((x) => x.key === key)!;
            // Away from lines, which pull on an axis with no step size
            const q = param.scrub(
                p,
                24,
                { dx: 24, dy: -24, axis: "x", roles: NO_ROLES },
                { ...env, fieldLines: undefined },
            );
            expect(q).not.toBe(p);
            const grid = envWith(rounding);
            const unit = param.unitOf!(q, 24, grid);
            const value = param.value!(q, 24, STEP) * STEP;
            expect(value / unit).toBeCloseTo(Math.round(value / unit), 6);
        }
    });
});

describe("rounding to ¼ step", () => {
    const env = envWith(QUARTER);

    it("spaces 6 marchers over 12 steps 2½ apart, not 2.4", () => {
        const p = drawLine(env, 6, at(0, 10), at(12, 10));
        expect(lineInterval(p, 6) / STEP).toBeCloseTo(2.5, 9);
    });

    it("takes a 2½ by 2 grid to 2¾ by 2¼, not 3 by 2.4", () => {
        const p: BoxParams = {
            ...drawBox(env, 16, at(0, 10), at(7.5, 16)),
            across: 2.5 * STEP,
            deep: 2 * STEP,
        };
        const q = scaleKeepingRatio(boxTool, p, 16, 1, "c", env) as BoxParams;
        expect(spacings(q)).toEqual([2.75, 2.25]);
    });

    it("steps a circle's radius by a quarter", () => {
        const p = circleTool.draw(at(0, 20), at(5.3, 20), 16, env)!;
        expect(radiusOf(p, 16) / STEP).toBeCloseTo(5.25, 9);
        const q = scaleKeepingRatio(circleTool, p, 16, 1, "c", env);
        expect(radiusOf(q as typeof p, 16) / STEP).toBeCloseTo(5.5, 9);
    });

    it("never puts marchers under half a step apart in a box", () => {
        const p = drawBox(env, 24, at(0, 10), at(0.8, 10.8));
        expect(Math.min(...spacings(p))).toBeGreaterThanOrEqual(0.5);
    });

    it("leaves a line too short to space on the grid as it's drawn", () => {
        const p = drawLine(env, 40, at(0, 10), at(4, 10));
        const [a, b] = p.points;
        expect((b!.x - a!.x) / STEP).toBeCloseTo(4, 9);
    });

    it("shows a quarter as set, and 2.4 as about so much", () => {
        const interval = lineTool.params.find((p) => p.key === "interval")!;
        const long = (steps: number): LineParams => ({
            points: [
                { ...at(0, 10), tension: 0 },
                { ...at(steps, 10), tension: 0 },
            ],
            spacing: { mode: "fit" },
        });
        expect(interval.derived!(long(11.25), 6, STEP, env)).toBe(false);
        expect(interval.derived!(long(12), 6, STEP, env)).toBe(true);
        const pressed = interval.snap!(long(12), 6, env);
        expect(lineInterval(pressed, 6) / STEP).toBeCloseTo(2.5, 9);
    });

    it("moves a shape a quarter step per arrow press", () => {
        const { delta, env: nudged } = shapeNudge(
            field,
            { direction: "right", step: "grid", snap: true },
            QUARTER,
            [],
        );
        expect(delta.x / STEP).toBeCloseTo(0.25, 9);
        expect(nudged.snap).toBe(true);
    });

    it("lets the grid, not the field's lines, decide where an edge lands", () => {
        const offset = envWith(OFFSET);
        // A step short of the 45, near enough for the line to pull with rounding off
        const near = at(7.95, 10);
        expect((offset.gridSnap(near).x - cx) / STEP).toBeCloseTo(7.85, 1);
        expect(offset.fieldLines).toEqual({ x: [], y: [] });
        expect(offset.allLines!.x.length).toBeGreaterThan(0);
        // An axis with no step size keeps its lines
        expect(envWith(ONLY_X).fieldLines!.y.length).toBeGreaterThan(0);
    });
});

describe("with rounding off, or not to a step size", () => {
    const off: (Rounding | null)[] = [
        null,
        {},
        { nearestXSteps: 0, nearestYSteps: 0 },
        { nearestXSteps: 0.25, toLinesX: true, toLinesY: true },
    ];
    it.each(off)(
        "stays on half steps, a line spaced to fit: %j",
        (rounding) => {
            const env = envWith(rounding);
            expect(env.rounding).toBeUndefined();
            expect(env.fieldLines).toBe(env.allLines);
            const p = drawLine(env, 6, at(0.1, 10), at(12.1, 10));
            expect(lineInterval(p, 6) / STEP).toBeCloseTo(2.4, 9);
        },
    );

    it("leaves shapes free with fine held or the Snap toggle off", () => {
        for (const env of [
            envWith(QUARTER, { fine: true }),
            envWith(QUARTER, {}, false),
        ]) {
            // Clear of the field's lines, which fine still lands on
            const to = at(13.13, 3.07);
            const p = drawLine(env, 6, at(0.03, 3.07), to);
            expect(p.points[1]!.x).toBeCloseTo(to.x, 9);
            const box = drawBox(env, 24, at(1.3, 9.2), at(14.9, 20.4));
            const q = scrubKeepingRatio(boxTool, box, 24, 5, "c", env);
            expect(q).not.toBe(box);
        }
    });
});

describe("the tool's settings", () => {
    it("reads Coordinate Rounding as it is on each event", () => {
        expect(toolEnvFor(field).rounding).toBeUndefined();
        const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
        setUiSettings({ ...uiSettings, coordinateRounding: MIXED });
        expect(toolEnvFor(field).rounding).toEqual({
            x: STEP,
            y: 0.25 * STEP,
        });
    });
});
