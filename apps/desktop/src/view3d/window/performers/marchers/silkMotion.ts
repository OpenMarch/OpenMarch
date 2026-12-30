/**
 * The show as the silks and the hair need it (`silkNets.ts`, `hairSet.ts`): the clock and each
 * carrier's distance covered at a count, and how every carrier stood,
 * faced and traveled at any earlier moment. Read from the drill the plans
 * were made from and from the plans' headings, at the plan clock the bodies
 * run on (`STEP_AHEAD`), so a silk lifts as its performer steps off. A
 * function of the count alone: no state carries between frames.
 */
import {
    groundDistanceAt,
    groundTrack,
    groundVelocityAt,
    type GroundTrack,
} from "@/view3d/core/marchers/groundMotion";
import {
    countAt,
    msAtCount,
    type CountClock,
    secondsPerCount,
} from "@/view3d/core/marchers/countClock";
import { headingAt, type MarcherPlan } from "@/view3d/core/marchers/planner";
import type { SilkMotionFrame, SilkSet } from "./silkSet";
import type { SilkHistory } from "./silkNets";
import {
    STEP_AHEAD,
    type MarcherMotion,
    type ShowPlans,
} from "./marcherMotion";

/** What the slots' channels play at any count. */
type Played = Pick<
    MarcherMotion,
    "feetPlayAt" | "heldPlayAt" | "inPlaneAt" | "pastKey" | "switches"
>;

export class SilkMotion {
    private readonly frame: {
        seconds: number;
        distance: Float64Array;
        history: SilkHistory;
        closed: boolean;
        spread: boolean;
    };
    private readonly tracks: (GroundTrack | null)[];

    constructor(
        private readonly plans: ShowPlans,
        private readonly clock: CountClock,
        /** The slots that carry a silk or whose hair swings. */
        private readonly slots: readonly number[],
        /** Without it the hands have always been as they are now. */
        motion: Played | null = null,
    ) {
        const n = plans.plans.length;
        this.tracks = new Array<GroundTrack | null>(n).fill(null);
        for (const slot of slots) {
            const positions = plans.inputs.positions[slot];
            if (positions)
                this.tracks[slot] = groundTrack(positions, (k) =>
                    secondsPerCount(clock, k),
                );
        }
        this.frame = {
            seconds: 0,
            distance: new Float64Array(n),
            history: this.historyOf(motion),
            closed: false,
            spread: false,
        };
    }

    /** How each performer stood, faced and traveled at any count, as it plays. */
    private historyOf(motion: Played | null): SilkHistory {
        const { clock, tracks } = this;
        const v: [number, number] = [0, 0];
        return {
            countAt: (seconds) => countAt(clock, seconds * 1000),
            motionAt: (slot, count, out) => {
                const c = count + STEP_AHEAD;
                const plan: MarcherPlan | null = this.plans.plans[slot];
                const track = tracks[slot];
                if (plan) out[0] = headingAt(plan, c);
                if (track) groundVelocityAt(track, c, v);
                else v[0] = v[1] = 0;
                out[1] = v[0];
                out[2] = v[1];
            },
            ...(motion && {
                hornAt: (slot, count) => motion.heldPlayAt(slot, count),
                feetAt: (slot, count) => motion.feetPlayAt(slot, count),
                inPlaneAt: (slot, count) => motion.inPlaneAt(slot, count),
                key: (slot) => motion.pastKey(slot),
                changes: (slot) => motion.switches(slot).length,
                changedFrom: (slot, seen) => {
                    let c = Infinity;
                    for (const from of motion.switches(slot).slice(seen))
                        c = Math.min(c, from);
                    return msAtCount(clock, c - STEP_AHEAD) / 1000;
                },
            }),
        };
    }

    /**
     * The silks' moment at show count clock `count`. A performer who stands
     * closed for a paused show keeps the silk they march with, so it doesn't
     * move for a pause. `closed` and `spread` as in {@link SilkMotionFrame}.
     */
    update(
        count: number,
        { closed = false, spread = false } = {},
    ): SilkMotionFrame {
        const f = this.frame;
        f.closed = closed;
        f.spread = spread;
        f.seconds = msAtCount(this.clock, count) / 1000;
        for (const slot of this.slots) {
            const track = this.tracks[slot];
            if (track)
                f.distance[slot] = groundDistanceAt(track, count + STEP_AHEAD);
        }
        return f;
    }
}

/** The silks' moment for the window's next frame: the live view may finish a jump over a few frames, a video never. */
export const silkFrameFor = (
    motion: Pick<SilkMotion, "update"> | null,
    count: number,
    exporting: boolean,
    closed = false,
): SilkMotionFrame | null =>
    motion?.update(count, { closed, spread: !exporting }) ?? null;

/** Whether the frame drawn with `frame` left some of `set`'s silks waiting, so that the window has to draw again. */
export const silksWait = (
    frame: SilkMotionFrame | null,
    set: Pick<SilkSet, "left"> | null | undefined,
): boolean => frame !== null && (set?.left ?? 0) > 0;
