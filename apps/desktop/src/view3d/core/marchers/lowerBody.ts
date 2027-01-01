/**
 * What a performer's legs do over the show, apart from the steps of the
 * drill. The marching plan (`planner.ts`) has where the feet go and when;
 * this is the one place that says what the legs do besides, so everything
 * that asks something of them in a show is brought together here: their
 * Lower body cues (`posturePlan.ts`), and the body work of their moves
 * (`core/guard/bodyWork.ts`). The posture sets how low they are and a toss
 * works with the room it leaves.
 *
 * Only a performer standing still does any of it: one who marches has their
 * legs in the drill.
 *
 * A function of the count alone, so a jump, a paused show and a silk reading
 * its past all get the same legs. Counts here are the marching plan's
 * unless they're called the show's: the plan runs `lead` counts ahead.
 * Pure: no three.js.
 */
import type { CueSegment } from "@openmarch/core";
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
import { guardMoveById } from "../guard";
import { airCounts, prepCounts } from "../guard/sample";
import type { HornEvent } from "./hornChannel";
import type { MarcherPlan } from "./planner";
import {
    planPostures,
    postureMoveAt,
    type PostureMove,
    type Rest,
    type Throw,
} from "./posturePlan";
import {
    firstOf,
    isPosture,
    isRond,
    poseBetween,
    poseOf,
    poseThrough,
    type BodyPose,
    type Posture,
    type Rond,
} from "./postures";

type FamilyEvent = HornEvent & { family?: HoldFamily | null };

/** One performer's legs over the show. */
export interface LowerBodyPlan {
    /** What the moves of the piece in their hands ask of the legs. */
    work: BodyWork;
    /** Their changes of posture, in the show's counts. */
    postures: readonly PostureMove[];
}

/** The Feet row of a posture held, or of the change between two. */
export type PostureRow = `posture.${string}`;

/** A Feet row the legs play instead of standing, by its base name (before the height class suffix). */
export type LegRow = BodyWorkClip | PostureRow;

/**
 * A place in a leg row, -1 to 1. In body work's rows 0, the middle, is
 * standing. In a posture's 0 is the posture and either side a toss's give in
 * it. In a change's it goes from the one end, -1, to the other, and in a
 * rond de jambe's from its start to its end.
 */
export interface LegPose {
    row: LegRow;
    at: number;
}

/** The row of posture `p`, held. */
export const postureRow = (p: Posture): PostureRow => `posture.${p}`;

/** The row of the change between two postures, and whether it plays backward. */
export function changeRow(
    a: Posture,
    b: Posture,
): { row: PostureRow; back: boolean } {
    const back = !firstOf(a, b);
    return { row: `posture.${back ? b : a}~${back ? a : b}`, back };
}

/** The row of a rond de jambe. */
export const rondRow = (rond: Rond): PostureRow => `posture.${rond}`;

const POSTURE_ROW = /^posture\.([A-Za-z\d]+)(?:~([A-Za-z\d]+))?(-h\d+)?$/;

interface RowBody {
    poseAt(place: number): BodyPose;
    suffix: string;
}
/** {@link postureOfRow} by name, and the bodies of the rows in the middle, held: a silk going over its past asks for them again and again. */
const READ = new Map<string, RowBody | null>();
const HELD = new Map<string, BodyPose | null>();

/** The body at each place (0 to 1) of the posture row `name`, a posture held, a change or a rond de jambe, and its height class suffix; null for any other row. */
export function postureOfRow(name: string): RowBody | null {
    let row = READ.get(name);
    if (row === undefined) READ.set(name, (row = readRow(name)));
    return row;
}

function readRow(name: string): RowBody | null {
    const m = POSTURE_ROW.exec(name);
    if (!m) return null;
    const [, from, to] = m;
    const suffix = m[3] ?? "";
    if (isRond(from))
        return to === undefined
            ? { poseAt: (u) => poseThrough(from, u), suffix }
            : null;
    if (!isPosture(from)) return null;
    if (to === undefined)
        return { poseAt: (u) => poseOf(from, u * 2 - 1), suffix };
    return isPosture(to)
        ? { poseAt: (u) => poseBetween(from, to, u), suffix }
        : null;
}

/** The body that legs doing `pose` hold up; null in body work's rows, which hardly move it. */
export function bodyOfLegs({ row, at }: LegPose): BodyPose | null {
    if (at !== 0) return postureOfRow(row)?.poseAt((at + 1) / 2) ?? null;
    let pose = HELD.get(row);
    if (pose === undefined)
        HELD.set(row, (pose = postureOfRow(row)?.poseAt(0.5) ?? null));
    return pose;
}

/** The Lower body cues of a performer and the marching plan they fit. */
export interface PostureInput {
    segments: readonly CueSegment[];
    events: MarcherPlan["events"];
    lead: number;
}

const stands = (e: MarcherPlan["events"][number] | undefined): boolean =>
    !!e && e.kind === "rest" && isStanding(e.clip);

/** Where a performer stands still, in the show's counts. */
function restsOf({ events, lead }: PostureInput): Rest[] {
    const out: Rest[] = [];
    for (let i = 0; i < events.length; i++) {
        if (!stands(events[i])) continue;
        const from = i === 0 ? -Infinity : events[i].count - lead;
        while (stands(events[i + 1])) i++;
        out.push([from, (events[i + 1]?.count ?? Infinity) - lead]);
    }
    return out;
}

/** The tosses among `events`. */
function throwsOf(events: readonly FamilyEvent[]): Throw[] {
    return events.flatMap(({ work, to }) => {
        const move = work && guardMoveById(work.move);
        // (one cut before its release is never thrown)
        if (!work || !move?.air || to <= work.release) return [];
        return [
            {
                prep: work.release - prepCounts(move, work.prep),
                release: work.release,
                caught: work.release + airCounts(move, work.length),
            },
        ];
    });
}

/**
 * The legs of a performer whose Horn/Equipment channel plays `events` with a
 * piece of `family` (an event of another piece names its own; none with empty
 * hands), under the Lower body cues of `posture`; null when nothing asks
 * anything of them.
 */
export function planLowerBody(
    events: readonly FamilyEvent[],
    family: HoldFamily | null,
    secondsAt: SecondsAt,
    posture: PostureInput | null = null,
): LowerBodyPlan | null {
    const work = bodyWorkOf(events, family, secondsAt);
    const postures =
        posture && posture.segments.some((s) => s.cueId !== null)
            ? planPostures(posture.segments, restsOf(posture), throwsOf(events))
            : [];
    return hasBodyWork(work) || postures.length > 0 ? { work, postures } : null;
}

/** The leg rows `plan` plays somewhere in the show. */
export function legRowsOf({ work, postures }: LowerBodyPlan): LegRow[] {
    const out = new Set<LegRow>();
    if (work.gives.length > 0) out.add(BODY_WORK_CLIP);
    if (work.sways.length > 0) out.add(SWAY_CLIP);
    for (const m of postures) {
        if (m.rond) {
            out.add(rondRow(m.rond));
            continue;
        }
        out.add(changeRow(m.out, m.into).row);
        if (m.into !== "stand") out.add(postureRow(m.into));
    }
    return [...out];
}

/**
 * What the legs do at plan count `count`, in event `index` of the marching
 * plan's `events`: null while they stand, or march. They ease into a move's
 * body work where the performer comes to rest or into a posture, and out of
 * it where they step off or change.
 */
export function legPoseAt(
    { work, postures }: LowerBodyPlan,
    events: MarcherPlan["events"],
    index: number,
    count: number,
    lead: number,
): LegPose | null {
    if (!stands(events[index])) return null;
    const shown = count - lead;
    const i = postureMoveAt(postures, shown);
    const move = postures[i];
    if (move && shown < move.to) {
        const u = (shown - move.from) / (move.to - move.from);
        if (move.rond) return { row: rondRow(move.rond), at: u * 2 - 1 };
        const { row, back } = changeRow(move.out, move.into);
        return { row, at: (back ? 1 - u : u) * 2 - 1 };
    }
    const held = move?.into ?? "stand";
    const { kind, at } = bodyWorkAt(work, shown);
    // the weight is on both feet to shift only standing
    const asked = held !== "stand" && kind === SWAY_CLIP ? 0 : at;
    if (asked === 0)
        return held === "stand" ? null : { row: postureRow(held), at: 0 };
    let first = index;
    while (stands(events[first - 1])) first--;
    let next = index + 1;
    while (stands(events[next])) next++;
    const share = standingShare(
        count,
        // standing since the show began: nothing to come to rest from
        Math.max(
            first === 0 ? -Infinity : events[first].count,
            move ? move.to + lead : -Infinity,
        ),
        Math.min(
            events[next]?.count ?? Infinity,
            postures[i + 1] ? postures[i + 1].from + lead : Infinity,
        ),
    );
    if (held !== "stand") return { row: postureRow(held), at: asked * share };
    return share === 0 ? null : { row: kind, at: asked * share };
}
