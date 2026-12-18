import tolgee from "@/global/singletons/Tolgee";
import { scrubValue, spacingRate } from "../editor/scrub";
import { formatSignedSteps, parseSteps } from "../editor/format";
import type { ToolParam } from "../tool/toolKind";
import { boxDistribution, type BoxParams } from "./boxGeometry";

/**
 * A block's slant: how much further along each rank starts than the one in front, in steps, a
 * number dragged or typed in the Layout menu (owner, 2026-12-17). Stored on the Files
 * distribution in field units, as a Line's Rows slant; 0 takes it away. Only a block in Files has
 * one.
 */

/** The slant in field units: 0 without one, or outside Files */
export function slantOf(p: BoxParams): number {
    const d = boxDistribution(p);
    return d.mode === "files" ? (d.slant ?? 0) : 0;
}

/** `p` with a slant of `units` (0 takes it away); null outside Files or for a number that isn't one */
export function withSlant(p: BoxParams, units: number): BoxParams | null {
    const d = boxDistribution(p);
    if (d.mode !== "files" || !Number.isFinite(units)) return null;
    const { slant: _was, ...rest } = d;
    return {
        ...p,
        distribution: units === 0 ? rest : { ...rest, slant: units },
    };
}

/** "−1½", "0", "2": a typed slant in steps, which can go below 0 */
function readSignedSteps(text: string): number | null {
    const t = text.trim().replace(/^[−–]/, "-");
    const negative = t.startsWith("-");
    const plain = t.replace(/^[-+]/, "").trim();
    if (plain === "0") return 0;
    const steps = parseSteps(plain);
    return steps === null ? null : negative ? -steps : steps;
}

/** The slant as the Layout button shows it beside the layout: "+1", "−½" */
export function slantLabel(p: BoxParams, stepPx: number): string | null {
    const units = slantOf(p);
    if (units === 0 || !(stepPx > 0)) return null;
    const text = formatSignedSteps(units / stepPx);
    return text === "0" ? null : units > 0 ? `+${text}` : text;
}

export const BOX_SLANT: ToolParam<BoxParams> = {
    key: "slant",
    get label() {
        return tolgee.t(
            "shapes.box.params.slant",
            "How much further along each rank starts than the one in front, in steps",
        );
    },
    unit: "steps",
    primary: false,
    drag: "x",
    interval: false,
    blends: false,
    display: (p, _n, stepPx) => formatSignedSteps(slantOf(p) / stepPx),
    value: (p, _n, stepPx) => slantOf(p) / stepPx,
    type: (p, _n, text, env) => {
        const steps = readSignedSteps(text);
        return steps === null ? null : withSlant(p, steps * env.stepPx);
    },
    set: (p, _n, value, env) => withSlant(p, value * env.stepPx),
    scrub: (base, _n, move, env) => {
        const steps = scrubValue(
            slantOf(base) / env.stepPx,
            move.dx,
            move.dy,
            spacingRate(env.snap, "x"),
        );
        return withSlant(base, steps * env.stepPx) ?? base;
    },
};
