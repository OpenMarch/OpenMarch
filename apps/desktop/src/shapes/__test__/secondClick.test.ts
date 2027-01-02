// @vitest-environment node
import { describe, expect, it } from "vitest";
import { arcTool } from "../arc/arcTool";
import { boxTool } from "../box/boxTool";
import { circleTool } from "../circle/circleTool";
import { lineTool } from "../line/lineTool";
import { moveLive, openLive, pressLive, releaseLive } from "../placed/liveBox";
import { boxesAt, type PlacedRecipe } from "../placed/placedBox";
import { placementOf } from "../tool/shapePlacement";
import type { AnyToolKind, ToolEnv } from "../tool/toolKind";
import { openTool, pointerMove, press, release } from "../tool/toolMachine";
import type { ShapeContext, XY } from "../types";

/**
 * A second click goes deeper (#1442, docs 07-placed-boxes.md): with a placed shape selected
 * whole, a plain click on one of its members goes inside at that marcher, for every kind that
 * can be placed; a press that turns into a drag moves the shape and stays out.
 */

const STEP = 10;
const N = 8;
const half = STEP / 2;
const snapHalf = (v: number) => Math.round(v / half) * half;
const env: ToolEnv = {
    stepPx: STEP,
    snap: true,
    constrain: false,
    gridSnap: (p) => ({ x: snapHalf(p.x), y: snapHalf(p.y) }),
    hitRadius: 3,
};
const ctx: ShapeContext = { stepPx: STEP, snapPoint: (p) => p };
const marchers = Array.from({ length: N }, (_, i) => ({
    id: i + 1,
    at: { x: 300 + i * 7, y: 300 },
    drillRank: i,
}));

/** `kind` drawn from (100,100) to (180,100), placed and read back from its recipe */
function placed(kind: AnyToolKind) {
    let t = openTool(kind, marchers);
    t = press(t, { x: 100, y: 100 }, env);
    t = pointerMove(t, { x: 180, y: 100 }, env);
    t = release(t, ctx);
    const placement = placementOf(t, ctx)!;
    const recipe: PlacedRecipe = {
        ...placement.recipe,
        id: 1,
        timelineId: 10,
        members: placement.members,
        params: JSON.parse(JSON.stringify(placement.recipe.params)),
    };
    const at = new Map(
        placement.members.map((m) => [m.marcherId, { x: m.x, y: m.y }]),
    );
    const [box] = boxesAt({
        recipes: [recipe],
        endBeatOf: () => 8,
        beat: 8,
        positionOf: (id) => at.get(id),
    });
    return box!;
}

/** The member standing farthest from every handle of the shape, where a click is the shape's */
function memberAwayFromHandles(box: ReturnType<typeof placed>): XY {
    const handles = box.kind.handles(box.params, box.spots, null);
    let best = { at: box.recipe.members[0]!, far: -1 };
    for (const m of box.recipe.members) {
        const far = Math.min(
            ...handles.map((h) => Math.hypot(h.at.x - m.x, h.at.y - m.y)),
        );
        if (far > best.far) best = { at: m, far };
    }
    return { x: best.at.x, y: best.at.y };
}

describe.each([
    ["box", boxTool],
    ["circle", circleTool],
    ["line", lineTool],
    ["arc", arcTool],
] as const)("a placed %s selected whole", (_name, kind) => {
    it("goes inside on a plain click on a member", () => {
        const box = placed(kind as AnyToolKind);
        const at = memberAwayFromHandles(box);
        const live = pressLive(openLive(box), at, env);
        expect(live).not.toBeNull();
        const out = releaseLive(live!, { double: false, onDot: true });
        expect(out.changed).toBe(false);
        expect(out.enter).toBe(true);
    });

    it("stays out when the press turns into a drag, which moves the whole shape", () => {
        const box = placed(kind as AnyToolKind);
        const at = memberAwayFromHandles(box);
        let live = pressLive(openLive(box), at, env)!;
        live = moveLive(live, { x: at.x + 40, y: at.y + 30 }, env);
        const out = releaseLive(live, null);
        expect(out.changed).toBe(true);
        expect(out.enter).toBe(false);
    });

    it("stays out on a click off any member", () => {
        const box = placed(kind as AnyToolKind);
        const at = memberAwayFromHandles(box);
        const live = pressLive(openLive(box), at, env)!;
        expect(releaseLive(live, { double: false, onDot: false }).enter).toBe(
            false,
        );
    });
});
