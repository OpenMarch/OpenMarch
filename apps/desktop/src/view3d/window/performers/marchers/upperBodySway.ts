/**
 * A drummer's upper body glides (docs/3d/technique.md, "The crab step"): the
 * legs march, but the chest, the shoulders and the drum on them stay level
 * and square, without the hips' sway. The crab clips are built that way; the
 * plain march, which percussion plays straight forward and back (a bass drum
 * facing side 2 traveling side to side on the field), sways its upper body
 * with the hips a centimeter or two each step, and the drum with it.
 *
 * So for percussion the composer moves everything above the Feet by the
 * upper shift (`channelState.ts`): the chest's average over one march cycle
 * (two steps) around now, minus where the chest is now. Over a steady march
 * that holds the chest at its mean; through a step off, a halt or a fade it
 * follows the chest's own path, smoothed, so nothing jumps. Pure: no
 * three.js.
 */
import {
    crossfadeWeight,
    eventIndexAt,
    eventRows,
    type MarcherPlan,
    type PlanEvent,
} from "@/view3d/core/marchers/planner";
import type { FeetPlay } from "@/view3d/render/channelState";
import { feetBoneOrigin, type AnimSource } from "@/view3d/render/composeMath";

interface Rows {
    row: number;
    frames: number;
    counts: number;
}

/**
 * What the Feet play for event `e` at plan clock `planCount`, written for
 * the show's count clock, which runs `lead` counts behind the plan's
 * (`STEP_AHEAD`): its rows, a crossfade's or a handoff's weight and leg
 * turn at that moment. Null when its row isn't baked yet.
 */
export function feetPlayOf(
    e: PlanEvent,
    rows: Readonly<Record<string, Rows>>,
    planCount: number,
    lead: number,
): (FeetPlay & { row: Rows }) | null {
    const [clip, clip2] = eventRows(e);
    const row = rows[clip];
    if (!row) return null;
    const row2 = clip2 ? (rows[clip2] ?? null) : null;
    let weight = e.weight;
    let legYaw = e.legYaw;
    if (e.kind === "crossfade" || e.handoff) {
        // the fade's progress, 0 before its window and 1 after; a window
        // of no length (a crossfade's swap) jumps on its start
        const u =
            e.fadeEnd > e.fadeStart
                ? Math.min(
                      Math.max(
                          (planCount - e.fadeStart) / (e.fadeEnd - e.fadeStart),
                          0,
                      ),
                      1,
                  )
                : planCount >= e.fadeStart
                  ? 1
                  : 0;
        const t = crossfadeWeight(u);
        weight = t;
        if (Array.isArray(legYaw))
            legYaw = legYaw[0] + (legYaw[1] - legYaw[0]) * t;
    }
    return {
        row,
        row2,
        weight: row2 ? weight : 0,
        // the shader plays clip time count * rate + phase, and count is the
        // show's count clock: the plan clock (count + lead) minus the
        // event's phase start, in steps
        phase: (lead - e.phaseStart) * e.rate,
        rate: e.rate,
        legYaw,
    };
}

/** Samples of the chest over one march cycle. */
export const SWAY_SAMPLES = 16;

/** A march cycle: two steps, in counts at single time. */
const CYCLE_COUNTS = 2;

/**
 * The upper shift (metres, the skeleton's space) that glides a performer's
 * chest at plan clock `planCount`: the chest's (`chestBone`, Feet only)
 * average over the march cycle centered there, minus where it is then.
 * Samples whose rows aren't baked yet are left out; with none, no shift.
 */
// eslint-disable-next-line max-params -- the composer's inputs, as `composeSlot` takes them
export function upperBodySway(
    plan: MarcherPlan,
    planCount: number,
    rows: Readonly<Record<string, Rows>>,
    anim: AnimSource,
    bones: number,
    chestBone: number,
    lead: number,
    out: [number, number, number],
): [number, number, number] {
    out[0] = out[1] = out[2] = 0;
    if (plan.events.length === 0) return out;
    const p: [number, number, number] = [0, 0, 0];
    const chestAt = (c: number, hint: number): number => {
        const index = eventIndexAt(plan, c, hint);
        const play = feetPlayOf(plan.events[index], rows, c, lead);
        if (!play) return -1;
        feetBoneOrigin(
            anim,
            bones,
            {
                row: play.row.row,
                frames: play.row.frames,
                counts: play.row.counts,
                phase: play.phase ?? 0,
                rate: play.rate ?? 1,
                row2: play.row2?.row ?? null,
                weight: play.weight ?? 0,
            },
            c - lead,
            chestBone,
            p,
        );
        return index;
    };
    const now = eventIndexAt(plan, planCount);
    if (chestAt(planCount, now) < 0) return out;
    const [nx, ny, nz] = p;
    // a cycle at the event's own pace: half time takes twice the counts
    const span = CYCLE_COUNTS / (plan.events[now].rate || 1);
    let sx = 0,
        sy = 0,
        sz = 0,
        n = 0,
        hint = 0;
    for (let j = 0; j < SWAY_SAMPLES; j++) {
        const c = planCount + ((j + 0.5) / SWAY_SAMPLES - 0.5) * span;
        const index = chestAt(c, hint);
        if (index < 0) continue;
        hint = index;
        sx += p[0];
        sy += p[1];
        sz += p[2];
        n++;
    }
    if (n === 0) return out;
    out[0] = sx / n - nx;
    out[1] = sy / n - ny;
    out[2] = sz / n - nz;
    return out;
}
