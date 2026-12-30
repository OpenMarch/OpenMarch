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
import {
    lineInterval,
    withMeasured,
    withSpacing,
    type LineMeasure,
    type LineParams,
} from "../line/lineGeometry";
import { arcTool } from "../arc/arcTool";
import { arcFootprint, MIDDLE_KEY } from "../arc/arcGeometry";
import { resplit } from "../placed/placedBox";
import { withMode } from "../distribute/modes";
import { gridUnit, breakTies } from "../tool/stepGrid";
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

    it("puts a line's only marcher on it, drawn, dragged by an end and turned from a shape", () => {
        for (const [dx, dy] of [
            [1.25, 0],
            [0, 3.75],
            [4.3, 2.6],
            [-3.1, 5.3],
        ] as const) {
            const p = drawLine(env, 1, at(3, 10), at(3 + dx, 10 + dy));
            expectOnGrid(spotsOf(lineTool, p, 1), rounding);
            for (const roles of [{}, { fromCenter: true }]) {
                const e = envWith(rounding, roles);
                for (const to of [at(9.3, 10.1), at(8.2, 16.4), at(-7, 11)]) {
                    const q = lineTool.dragHandle(p, 1, "p1", to, e);
                    expect(q).not.toBe(p);
                    expectOnGrid(spotsOf(lineTool, q, 1), rounding);
                }
            }
        }
        for (const halfWidth of [3, 3.13, 4.4]) {
            const line = lineTool.fromFrame!(
                {
                    center: at(6.3, 10.2),
                    halfWidth: halfWidth * STEP,
                    halfDepth: STEP,
                    rotation: 0,
                    flipX: false,
                    flipY: false,
                },
                1,
                env,
            ) as LineParams;
            expectOnGrid(spotsOf(lineTool, line, 1), rounding);
        }
    });

    it("puts a line's only marcher on it however short the line and whichever way it goes", () => {
        const { x = STEP / 2, y = STEP / 2 } = env.rounding!;
        for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
            [-1, -1],
        ] as const) {
            const from = at(3, 10);
            const to = { x: from.x + dx * x!, y: from.y + dy * y! };
            const p = drawLine(env, 1, from, to);
            expectOnGrid(spotsOf(lineTool, p, 1), rounding);
            const [a, b] = p.points;
            // The way it was drawn, never flipped
            const along = (b!.x - a!.x) * dx + (b!.y - a!.y) * dy;
            expect(along).toBeGreaterThan(0);
        }
    });

    it("draws a line for 3 as long to the left as to the right, all on it", () => {
        const unit = env.rounding!.x!;
        const lengths = [1, -1].map((way) => {
            const from = at(3, 10);
            const to = { x: from.x + way * unit * 3, y: from.y };
            const p = drawLine(env, 3, from, to);
            expectOnGrid(spotsOf(lineTool, p, 3), rounding);
            return (p.points[1]!.x - p.points[0]!.x) * way;
        });
        expect(lengths[1]).toBeCloseTo(lengths[0]!, 6);
        expect(lengths[0]! / unit).toBeCloseTo(4, 6);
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

    it.each([
        ["a box", boxTool, 0],
        ["a turned box", boxTool, 0.3],
        ["a line", lineTool, 0],
        ["a circle", circleTool, 0],
    ] as [string, AnyToolKind, number][])(
        "an arrow key leaves %s where it is on the other axis",
        (_kind, kind, turn) => {
            const whole: Rounding = { nearestXSteps: 1, nearestYSteps: 1 };
            const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
            setUiSettings({ ...uiSettings, coordinateRounding: whole });
            const n = 6;
            // Off the grid both ways, as a shape placed before rounding was set can be
            const drawn = kind.draw(at(0.4, 10.4), at(6.4, 16.4), n, {
                ...envWith(null),
                snap: false,
                gridSnap: (p) => p,
            });
            const p = kind.withFrame(drawn, n, {
                ...kind.frameOf(drawn, n),
                rotation: turn,
            });
            const from = kind.frameOf(p, n).center;
            const press = (direction: "up" | "right") => {
                const { delta, env: nudged } = shapeNudge(
                    field,
                    { direction, step: "grid", snap: true },
                    whole,
                    [],
                );
                return kind.frameOf(kind.move(p, n, delta, nudged), n).center;
            };
            const up = press("up");
            expect(up.x).toBeCloseTo(from.x, 9);
            expect(up.y).toBeLessThan(from.y);
            const right = press("right");
            expect(right.y).toBeCloseTo(from.y, 9);
            expect(right.x).toBeGreaterThan(from.x);
        },
    );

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

/** A line of 6 whose marchers are `x` and `y` steps from the last */
const slanted = (x: number, y: number): LineParams => ({
    points: [
        { ...at(0, 10), tension: 0 },
        { ...at(5 * x, 10 + 5 * y), tension: 0 },
    ],
    spacing: { mode: "fit" },
});
const interval = lineTool.params.find((p) => p.key === "interval")!;
const gapOf = (p: LineParams, n = 6) => {
    const [a, b] = p.points;
    return [(b!.x - a!.x) / STEP / (n - 1), (a!.y - b!.y) / STEP / (n - 1)].map(
        (v) => Math.round(v * 1e6) / 1e6,
    );
};

describe("a slanted line, rounding to ¼ step", () => {
    const env = envWith(QUARTER);
    const expand = (p: LineParams, by: -1 | 1) =>
        scaleKeepingRatio(lineTool, p, 6, by, "w", env) as LineParams | null;

    it("expands and shrinks at a shallow or steep slant", () => {
        expect(gapOf(expand(slanted(2, 0.25), 1)!)).toEqual([2.25, 0.25]);
        expect(gapOf(expand(slanted(2, 0.25), -1)!)).toEqual([1.75, 0.25]);
        expect(gapOf(expand(slanted(0.25, 2), 1)!)).toEqual([0.25, 2.25]);
    });

    it("stops shrinking at half a step apart, still slanted", () => {
        let p = slanted(2, 0.25);
        for (;;) {
            const next = expand(p, -1);
            if (!next) break;
            p = next;
        }
        expect(gapOf(p)).toEqual([0.5, 0.25]);
    });

    const measures: (LineMeasure | null)[] = [null, "straight", "x", "y"];
    it.each(measures)(
        "stays on the grid through every edit, locked or not, measured %s",
        (measure) => {
            for (const lock of [false, true]) {
                let p = withMeasured(slanted(2, 0.75), 6, measure, env);
                if (lock) p = withSpacing(p, 6, "keep", env);
                const edits = [
                    expand(p, 1)!,
                    expand(p, -1)!,
                    ...[40, -8, 100].map(
                        (dx) =>
                            interval.scrub(
                                p,
                                6,
                                { dx, dy: 0, axis: "x", roles: NO_ROLES },
                                env,
                            ) as LineParams,
                    ),
                    interval.snap!(p, 6, env) as LineParams,
                    // The end dragged, where the lock pins one way
                    ...(lock && (measure === null || measure === "straight")
                        ? []
                        : [
                              lineTool.dragHandle(
                                  p,
                                  6,
                                  "p1",
                                  at(13.3, 17.1),
                                  env,
                              ) as LineParams,
                          ]),
                ];
                for (const q of edits) {
                    expectOnGrid(spotsOf(lineTool, q, 6), QUARTER);
                    expect(q.spacing.mode).toBe(lock ? "keep" : "fit");
                    expect(q.measured).toBe(p.measured);
                }
            }
        },
    );

    it("puts one off the grid on it when its ≈ is pressed", () => {
        const p = slanted(2.1, 0.7);
        expect(interval.derived!(p, 6, STEP, env)).toBe(true);
        const q = interval.snap!(p, 6, env) as LineParams;
        expect(gapOf(q)).toEqual([2, 0.75]);
        expect(interval.derived!(q, 6, STEP, env)).toBe(false);
    });
});

describe("what rounding leaves alone", () => {
    const env = envWith(QUARTER);

    it("keeps a typed interval and the end it's held by", () => {
        const p = {
            ...slanted(2, 0),
            points: slanted(2, 0).points.map((q) => ({
                ...q,
                x: q.x + 0.1 * STEP,
            })),
        };
        const q = interval.type!(p, 6, "2.5", {
            ...env,
            pivot: "w",
        }) as LineParams;
        expect(lineInterval(q, 6) / STEP).toBeCloseTo(2.5, 9);
        expect(q.points[0]!.x).toBeCloseTo(p.points[0]!.x, 9);
    });

    it("keeps an arc's bend and shape through Expand", () => {
        const arc = arcTool.draw(at(0, 10), at(12, 10), 8, env)!;
        const bigger = scaleKeepingRatio(
            arcTool,
            arc,
            8,
            1,
            "c",
            env,
        ) as LineParams;
        expect(bigger.points[0]!.bend).toBeCloseTo(arc.points[0]!.bend!, 6);
        // Its interval along the path took the step, not the distance between its ends
        const by = interval.value!(bigger, 8, STEP);
        expect(by * 4).toBeCloseTo(Math.round(by * 4), 6);
        expect(by).toBeGreaterThan(interval.value!(arc, 8, STEP)!);
    });

    it("breaks a tie on half steps only within float noise", () => {
        const off = envWith(null);
        const spot = { x: 0, y: 0 };
        const near = (unit: number) => ({ x: unit / 2 + 0.005, y: 0 });
        expect(breakTies(near(STEP / 2), spot, { x: 1, y: 0 }, off)).toEqual(
            spot,
        );
        expect(
            breakTies(near(STEP / 4), spot, { x: 1, y: 0 }, env),
        ).not.toEqual(spot);
    });
});

describe("other shapes and step sizes", () => {
    it("finds a length that suits both axes", () => {
        const unit = (x: number, y: number) =>
            gridUnit(envWith({ nearestXSteps: x, nearestYSteps: y })) / STEP;
        expect(unit(1, 0.25)).toBeCloseTo(1, 9);
        expect(unit(0.5, 0.75)).toBeCloseTo(1.5, 9);
        expect(unit(0.25, 0)).toBeCloseTo(0.5, 9);
    });

    it("spaces a shape turned into a line on the grid", () => {
        const env = envWith(QUARTER);
        const line = lineTool.fromFrame!(
            {
                center: at(6, 10),
                halfWidth: 6 * STEP,
                halfDepth: 2 * STEP,
                rotation: 0,
                flipX: false,
                flipY: false,
            },
            6,
            env,
        ) as LineParams;
        expect(gapOf(line)).toEqual([2.5, 0]);
        expectOnGrid(spotsOf(lineTool, line, 6), QUARTER);
    });

    it("sizes a spread box turned a quarter on the axis its side runs along", () => {
        const env = envWith({ nearestXSteps: 0.5, nearestYSteps: 1 });
        const drawn = drawBox(env, 24, at(1, 9), at(14, 20));
        const spread = withMode(boxTool, drawn, 24, "spread", env);
        const p = turnShape(boxTool, spread, 24, Math.PI / 2, "c", env);
        const { center, halfWidth } = boxTool.frameOf(p as BoxParams, 24);
        // Its width runs up the field: 20½ steps from the side that stays put
        const to = { x: center.x, y: center.y + 20.5 * STEP - halfWidth };
        const q = boxTool.dragHandle(p as BoxParams, 24, "e", to, env);
        const width = (2 * boxTool.frameOf(q, 24).halfWidth) / STEP;
        expect(width).toBeGreaterThan(19);
        expect(width).toBeCloseTo(Math.round(width), 6);
    });

    it("keeps a 45° line on both axes' grids as constrain changes its length", () => {
        const rounding = { nearestXSteps: 0.25, nearestYSteps: 1 };
        const p = drawLine(envWith(rounding), 6, at(0, 10), at(10, 20));
        const env = envWith(rounding, { constrain: true });
        const q = lineTool.dragHandle(p, 6, "p1", at(13.2, 23.2), env);
        expect(q).not.toBe(p);
        expectOnGrid(spotsOf(lineTool, q, 6), rounding);
    });

    it("splits a box turned a quarter again on each axis's own grid", () => {
        const env = envWith(MIXED);
        const drawn = drawBox(env, 24, at(1, 9), at(14, 20));
        const p = turnShape(
            boxTool,
            drawn,
            24,
            Math.PI / 2,
            "c",
            env,
        ) as BoxParams;
        const marchers = Array.from({ length: 20 }, (_, i) => ({
            id: i + 1,
            at: at(i, 0),
        }));
        const { params } = resplit(p, 24, marchers, env, ctx);
        // Turned, its own across runs up the field (¼) and its deep side to side (1)
        const units = (v: number, unit: number) =>
            Math.abs(v / STEP / unit - Math.round(v / STEP / unit));
        expect(units(params.across, 0.25)).toBeLessThan(1e-6);
        expect(units(params.deep, 1)).toBeLessThan(1e-6);
    });

    it.each([
        ["level", at(12, 10), "y"],
        ["straight up the field", at(0, 22), "x"],
    ] as const)(
        "sizes a %s arc's width and depth each on its own axis",
        (_way, to, deepAxis) => {
            // Its depth goes by quarters and its width by whole steps
            const rounding =
                deepAxis === "y"
                    ? MIXED
                    : { nearestXSteps: 0.25, nearestYSteps: 1 };
            const env = { ...envWith(rounding), sizesLocked: false };
            const half = arcTool.params.find((q) => q.key === "bend")!;
            const drawn = arcTool.draw(at(0, 10), to, 8, env) as LineParams;
            const arc = half.set!(drawn, 8, 180, env) as LineParams;
            const steps = (p: LineParams) => {
                const { width, depth } = arcFootprint(p)!;
                return [width / STEP, depth / STEP];
            };
            expect(steps(arc)[0]).toBeCloseTo(12, 6);
            expect(steps(arc)[1]).toBeCloseTo(6, 6);

            // The middle handle dragged 1¼ steps further out
            const mid = arcTool
                .handles(arc, 8)
                .find((h) => h.key === MIDDLE_KEY)!.at;
            const [a, b] = arc.points as [XY, XY];
            const out = {
                x: (mid.x - (a.x + b.x) / 2) / 6,
                y: (mid.y - (a.y + b.y) / 2) / 6,
            };
            const pulled = {
                x: mid.x + out.x * 1.25,
                y: mid.y + out.y * 1.25,
            };
            const free = { ...env, pull: false };
            const drag = (e: ToolEnv) =>
                steps(
                    arcTool.dragHandle(
                        arc,
                        8,
                        MIDDLE_KEY,
                        pulled,
                        e,
                    ) as LineParams,
                );
            expect(drag(free)[1]).toBeCloseTo(7.25, 6);
            // With the sizes locked, its width (14½ in proportion) lands on whole steps
            const locked = drag({ ...free, sizesLocked: true });
            expect(locked[1]).toBeCloseTo(7.25, 6);
            expect(locked[0]).toBeCloseTo(Math.round(locked[0]!), 6);

            // Dragged in the editor, each takes its own axis's step
            const scrub = (key: string) =>
                steps(
                    arcTool.params.find((q) => q.key === key)!.scrub!(
                        arc,
                        8,
                        { dx: 8, dy: 0, roles: NO_ROLES } as never,
                        env,
                    ) as LineParams,
                );
            expect(scrub("depth")[1]).toBeCloseTo(6.25, 6);
            expect(scrub("width")[0]).toBeCloseTo(13, 6);

            // A typed width's depth follows on its own axis's grid
            const width = arcTool.params.find((q) => q.key === "width")!;
            const typed = steps(
                width.set!(arc, 8, 12.5, {
                    ...env,
                    sizesLocked: true,
                }) as LineParams,
            );
            expect(typed[1]).toBeCloseTo(6.25, 6);
        },
    );

    it("draws paths on half steps whatever the rounding", () => {
        const env = toolEnvFor(field, NO_ROLES, { rounding: null });
        const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
        setUiSettings({ ...uiSettings, coordinateRounding: QUARTER });
        expect(env.rounding).toBeUndefined();
        expect(
            toolEnvFor(field, NO_ROLES, { rounding: null }).rounding,
        ).toBeUndefined();
    });
});
