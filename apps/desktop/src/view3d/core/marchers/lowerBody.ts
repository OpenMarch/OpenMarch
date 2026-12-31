/**
 * What a performer's legs do over the show, apart from the steps of the
 * drill. The marching plan (`planner.ts`) has where the feet go and when;
 * this is the one place that says what the legs do besides, so whatever asks
 * something of them in a show (their moves' body work now,
 * `core/guard/bodyWork.ts`) is brought together here.
 *
 * Only a performer standing still does any of it: one who marches has their
 * legs in the drill.
 *
 * A function of the count alone, so a jump, a paused show and a silk reading
 * its past all get the same legs. Counts here are the marching plan's
 * unless they're called the show's: the plan runs `lead` counts ahead.
 * Pure: no three.js.
 */
import type { HoldFamily } from "../instruments/holds";
import {
    bodyWorkAt,
    bodyWorkOf,
    BODY_WORK_CLIP,
    hasBodyWork,
    isStanding,
    standingShare,
    SWAY_CLIP,
    type BodyWork,
    type BodyWorkClip,
    type SecondsAt,
} from "../guard/bodyWork";
import type { HornEvent } from "./hornChannel";
import type { MarcherPlan } from "./planner";

/** One performer's legs over the show. */
export interface LowerBodyPlan {
    /** What the moves of the piece in their hands ask of the legs. */
    work: BodyWork;
}

/** A Feet row the legs play instead of standing, by its base name (before the height class suffix). */
export type LegRow = BodyWorkClip;

/** A place in a leg row, -1 to 1: 0, its middle, is standing. */
export interface LegPose {
    row: LegRow;
    at: number;
}

/**
 * The legs of a performer whose Horn/Equipment channel plays `events` with a
 * piece of `family` (an event of another piece names its own); null when
 * nothing in it asks anything of them.
 */
export function planLowerBody(
    events: readonly (HornEvent & { family?: HoldFamily | null })[],
    family: HoldFamily | null,
    secondsAt: SecondsAt,
): LowerBodyPlan | null {
    const work = bodyWorkOf(events, family, secondsAt);
    return hasBodyWork(work) ? { work } : null;
}

/** The leg rows `plan` plays somewhere in the show. */
export function legRowsOf({ work }: LowerBodyPlan): LegRow[] {
    const out: LegRow[] = [];
    if (work.gives.length > 0) out.push(BODY_WORK_CLIP);
    if (work.sways.length > 0) out.push(SWAY_CLIP);
    return out;
}

const stands = (e: MarcherPlan["events"][number] | undefined): boolean =>
    !!e && e.kind === "rest" && isStanding(e.clip);

/**
 * What the legs do at plan count `count`, in event `index` of the marching
 * plan's `events`: null while they stand, or march. They ease into it where
 * the performer comes to rest, and out of it where they step off.
 */
export function legPoseAt(
    { work }: LowerBodyPlan,
    events: MarcherPlan["events"],
    index: number,
    count: number,
    lead: number,
): LegPose | null {
    if (!stands(events[index])) return null;
    const { kind, at } = bodyWorkAt(work, count - lead);
    if (at === 0) return null;
    let first = index;
    while (stands(events[first - 1])) first--;
    let next = index + 1;
    while (stands(events[next])) next++;
    const share = standingShare(
        count,
        // standing since the show began: nothing to come to rest from
        first === 0 ? -Infinity : events[first].count,
        events[next]?.count ?? Infinity,
    );
    return share === 0 ? null : { row: kind, at: at * share };
}
