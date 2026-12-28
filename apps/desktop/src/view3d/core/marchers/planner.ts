/**
 * Which clip each 3D View marcher plays on each count, and where its body is
 * (ADR 0010 D-7; om-pose `docs/openmarch-3d.md`, "Driving clips from drill").
 *
 * The planner doesn't know about pages. It turns the counts into steps by
 * the Feet pace (docs/3d/performer-behavior.md section 3, 8.2): one step a
 * count in single time, one every two counts in half time, two a count in
 * double time. The dots set the distance and the pace the stride, so 8-to-5
 * dots in half time are 4-to-5 strides played at half the clip rate. For
 * every step it looks at how far the marcher's dot moves and which way:
 *
 * - no travel: a rest, `attention` by default ("stand" on holds), or
 *   `marktime` when the Feet's on-holds technique is mark time or high mark
 *   time. There is no automatic mark time any more;
 * - travel: a step along that step's own vector, relative to the heading
 *   (the Facing channel turns the whole performer; the legs pick forward,
 *   backward or a slide relative to it). The family and leg turn come from
 *   `travelDirection`, the two sizes and weight from `pickBlend`. A curved
 *   path is a new vector every step. With the front facing, a run of slide
 *   steps faces the 50: forward when the run ends nearer the 50 than it
 *   started, backward when farther (`facing.ts`).
 *
 * Each move plays off the step-off foot set on its step-off count; a
 * right-foot move plays mirrored rows (`mirrorRow`).
 *
 * From the sequence of steps it builds clip events:
 *
 * - rest to step: `stepoff_<move>` (turned via `turnedClips`), or from mark
 *   time `change_marktime__<move>` when that clip exists;
 * - step to step: the loop, phased from its step-off. A change of move (a
 *   different family, a size jump, or a sharp leg turn) that no shipped clip
 *   covers is a live change when the window builds one (`liveChange`,
 *   `changeStep.ts`): on the new move's first count the foot planted on the
 *   count stays planted and the other steps from the old loop's track onto
 *   the new one's. Only without one is it a `crossfade`, centered on the
 *   count boundary: from the middle of the last count of the
 *   old move to the middle of the first count of the new one, the old loop
 *   blends into the new, both at the running loop time, while the leg turn
 *   eases from the old travel to the new. The foot that lands on the new
 *   page's first count is already turning, so the change reads from count 8
 *   into count 1 instead of snapping on the downbeat. When the last count
 *   can't host it (a step-off, or another change), the fade covers the first
 *   count alone;
 * - a wind player's change of direction at every size from 16- to 4-to-5
 *   (`TURN_SIZES`; docs/3d/technique.md,
 *   "Wind direction changes", the Bluecoats handbook): a travel turn of
 *   90 degrees or less makes the old move's last count `place_<a>__<b>`
 *   (the placement, on the platform) and the new move's first
 *   `cut_<a>__<b>` (cutting the corner); a bigger one keeps the old move's
 *   last loop step, landing on the platform (its prep row), and re-steps
 *   with `restep_<a>__<b>`. `2` after the kind when the clip starts at loop
 *   time 1. The moves are a grid (`turnMove`); what the grid leaves of the
 *   leg turn turns at runtime over the clip's `turn_window`. Off the grid
 *   (3-to-5, a size change on the same count), a live change;
 * - crab left to crab right or back, the travel turning more than
 *   STOP_GO_TURN: a smooth reversal when its clips are there and the new
 *   move runs at least three steps (`rev0_<old>__<new>` on the old move's
 *   last count, `rev1_` to `rev3_` on the new move's first three; `rev0b_`
 *   and on when the last count starts at loop time 1): no still count, a
 *   step on every count. Otherwise a live change, and only when that doesn't
 *   hold up (`changeHoldsUp`) a stop-and-go (docs/3d/technique.md,
 *   "The crab step"), not a fade. The old move's last count is `stop_<old>` (the weight
 *   stops over one foot and the other touches down), the new move's first
 *   is `hold_<old>` (nothing moves) and its second `go_<new>`, which hands
 *   over from the hold while the free foot is in the air (`handoff`) and
 *   lands it in the new step and path. `stop2_`, `hold2_` and `go2_` are
 *   the same with the weight on the other foot, when the old move's last
 *   count starts at loop time 1;
 * - step to rest: `halt_<move>` when the loop is at time 0, `halt2_<move>`
 *   when it is at 0.5 s (to mark time: `change_<move>__marktime` when it
 *   exists, else a live change, or a crossfade).
 *
 * Body placement (docs/3d/technique.md, "Foot on the dot"): during loops,
 * crossfades and rests the body follows the drill; during a one-count
 * transition it moves by the clip's own root travel. By default the dot
 * marks the landing foot's ankle, so after each moving count the body sits
 * half that count's step behind the dot, with the weight between the feet,
 * and it reaches the dot only as the feet close. The step-off's root travel
 * (about 0.31 m against an 8-to-5 step's 0.57 m) leaves the body about
 * there by itself. The landing correction spreads what remains linearly
 * between anchors, the boundaries next to a rest and both ends of a count
 * whose step changes, where the body is exactly at its target: the ankle
 * is on the dot on count 8 and the body swings to the new direction during
 * count 1, while the legs' fade stays centered on the boundary. With
 * `dotMode: "body"` the target is the dot itself at every boundary.
 *
 * Pure: no three.js, React or database.
 */

import type { DirectionChange, DotMode } from "../performerDefaults";
import {
    isCrabFamily,
    pickBlend,
    turnedClips,
    turnEase,
    turnRoot,
    type ClipPair,
    type Direction,
    type Family,
    type Manifest,
    type ManifestClip,
    type Pick,
    type TurnedPair,
} from "../../render/step-blend.js";
import { classSuffix, type HeightClass } from "./looks";
import { crabDirection } from "./crab";
import { isSlide, travelDirection, type SlideSense } from "./facing";

/** Less travel than this in a count is a rest (meters). */
export const REST_EPS = 0.01;
/** A size change bigger than this between counts is a change of move (meters per count). */
export const SIZE_JUMP = 0.05;
/** Blend weights this close to 0 or 1 play the exact size alone (0.1 mm per count at most). */
export const WEIGHT_SNAP = 1e-3;
/** Leg turns within this count as unturned, for change clips (radians). */
export const TURN_EPS = (1 * Math.PI) / 180;
/**
 * A leg turn this big between counts is a change of direction, faded like a
 * change of move with a prep step (docs/3d/technique.md): under it the legs
 * just ease to the new direction (radians).
 */
export const SHARP_TURN = (10 * Math.PI) / 180;
/**
 * Crab left into crab right (or back) with the travel turning more than
 * this is a smooth reversal or a stop-and-go; smaller turns fade (radians).
 */
export const STOP_GO_TURN = (90 * Math.PI) / 180;
/**
 * A go hands over from the still pose over this part of its count: after
 * the free foot lifts and before the body sets off (om-pose `GO_LIFT`,
 * `GO_BODY`).
 */
export const GO_HANDOFF: readonly [number, number] = [0.3, 0.45];
/** A halt's residual leg turn starts this far into its count: after the foot has closed. */
export const HALT_TURN_START = 0.8;
/** Between rests, a landing correction anchor at least this often (counts). */
export const MAX_ANCHOR_SPAN = 16;
/** A change in the foot-on-dot target bigger than this (meters) pins the boundaries around it. */
export const TARGET_EPS = 0.01;

/** Degrees to radians. */
const DEG = Math.PI / 180;
/**
 * A wind player's travel turn up to this is a placement and cut the
 * corner; past it, a re-step (radians).
 */
export const PLACE_TURN = (90 * Math.PI) / 180;

/**
 * A wind move on the grid of built direction changes (om-pose
 * `turns.py`): a forward or backward march with the legs turned 0, 45 or
 * 90 degrees either way, at one of `TURN_SIZES`, by the app's name for it,
 * and what the runtime turns on top (radians).
 */
interface TurnMove {
    name: string;
    gait: "F" | "B";
    /** The built turn, degrees, + toward the performer's left. */
    yaw: number;
    /** The N of the loop this grid move plays (`loopSize`). */
    loopN: number;
    residual: number;
}

const TURN_YAWS = [-90, -45, 0, 45, 90];
/**
 * The step size classes om-pose builds direction changes at (N of
 * N-to-5). A class plays forward N-to-5, the slides at N (5-to-5 past it)
 * and backward at N (6-to-5 past it), as the loops come in: om-pose
 * `turns.py` `SIZES`, `SLIDE_MIN`, `BACK_MIN`.
 */
export const TURN_SIZES = [16, 12, 10, 8, 7, 6, 5, 4];
/** Sizes whose wind direction-change clips ship in the lazy `turns/` pack (8-to-5 ships in main). */
const TURNS_PACK_SIZES = TURN_SIZES.filter((n) => n !== 8);
const SLIDE_MIN = 5;
const BACK_MIN = 6;
/** 5 yards in meters: an N-to-5 step is this over N. */
const FIVE_YARDS = 4.572;
const TURN_STEP_M = TURN_SIZES.map((n) => FIVE_YARDS / n);

/** The N of the loop a grid move plays at size class `size` (om-pose `loop_size`). */
function loopSize(gait: "F" | "B", yaw: number, size: number): number {
    if (gait === "B") return Math.max(size, BACK_MIN);
    return Math.abs(yaw) === 90 ? Math.max(size, SLIDE_MIN) : size;
}

/** Whether the lazy `turns/` pack ships built direction changes for grid moves `a` -> `b`. */
function isTurnsPackPair(a: TurnMove, b: TurnMove): boolean {
    for (let i = 0; i < TURNS_PACK_SIZES.length; i++) {
        const s = TURNS_PACK_SIZES[i];
        if (
            loopSize(a.gait, a.yaw, s) === a.loopN &&
            loopSize(b.gait, b.yaw, s) === b.loopN
        )
            return true;
    }
    return false;
}

const baseSizeCache = new Map<string, number | null>();
/** The N of an N-to-5 loop's base (`8to5`, `slideL8to5`, `back8to5`), or null. */
function baseSize(base: string): number | null {
    let cached = baseSizeCache.get(base);
    if (cached !== undefined) return cached;
    const m = /^(?:slide[LR]|back)?(\d+)to5$/.exec(base);
    cached = m ? Number(m[1]) : null;
    baseSizeCache.set(base, cached);
    return cached;
}

/**
 * A move's place on the direction change grid, or null off it (a crab,
 * a size with no built changes, or a loop the grid's doesn't match).
 */
export function turnMove(st: {
    family: Family;
    dir: Direction;
    pick: Pick;
    d: number;
}): TurnMove | null {
    const played = baseSize(nearestBase(st.pick));
    if (played === null) return null;
    const legs = st.dir.legYaw / DEG;
    let gait: "F" | "B";
    let deg: number;
    if (st.family === "forward") {
        gait = "F";
        deg = legs;
    } else if (st.family === "slideL") {
        gait = "F";
        deg = 90 + legs;
    } else if (st.family === "slideR") {
        gait = "F";
        deg = -90 + legs;
    } else if (st.family === "backward") {
        gait = "B";
        deg = legs;
    } else return null;
    let yaw = TURN_YAWS[0];
    let bestYawDiff = Math.abs(yaw - deg);
    for (let i = 1; i < TURN_YAWS.length; i++) {
        const y = TURN_YAWS[i];
        const diff = Math.abs(y - deg);
        if (diff < bestYawDiff) {
            yaw = y;
            bestYawDiff = diff;
        }
    }
    // the size class nearest the drill's step
    let size = TURN_SIZES[0];
    let bestSizeDiff = Math.abs(TURN_STEP_M[0] - st.d);
    for (let i = 1; i < TURN_SIZES.length; i++) {
        const diff = Math.abs(TURN_STEP_M[i] - st.d);
        if (diff < bestSizeDiff) {
            size = TURN_SIZES[i];
            bestSizeDiff = diff;
        }
    }
    // the grid move's loop has to be the one playing, or the clip's ends
    // wouldn't meet it
    const n = loopSize(gait, yaw, size);
    if (n !== played) return null;
    const side = yaw > 0 ? "L" : "R";
    const name =
        gait === "F" && Math.abs(yaw) === 90
            ? `slide${side}${n}to5`
            : `${gait === "F" ? `${n}to5` : `back${n}to5`}${yaw === 0 ? "" : `_${side}${Math.abs(yaw)}`}`;
    const residual = (deg - yaw) * DEG;
    return {
        name,
        gait,
        yaw,
        loopN: n,
        residual: Math.abs(residual) <= 1e-9 ? 0 : residual,
    };
}

/** Which way a grid move travels, degrees from straight forward (+ to the left). */
const turnTravel = (m: TurnMove) => (m.gait === "F" ? m.yaw : m.yaw + 180);

/** How often the feet step: once a count, every two counts, twice a count. */
export type Pace = "single" | "half" | "double";
/** How the feet step while moving. Bent leg and high step play straight leg for now. */
export type MovingTechnique = "straightLeg" | "bentLeg" | "highStep";
/** What the feet do on a hold. High mark time plays mark time for now. */
export type HoldTechnique = "stand" | "markTime" | "highMarkTime";
/** The performer's own foot. */
export type Foot = "left" | "right";

/** The Feet channel's settings for one count (performer-behavior.md section 3). */
export interface FeetSettings {
    pace: Pace;
    moving: MovingTechnique;
    onHolds: HoldTechnique;
    stepOffFoot: Foot;
}

/** The Feet defaults: single time, straight leg, stand on holds, left foot. */
export const DEFAULT_FEET: Readonly<FeetSettings> = Object.freeze({
    pace: "single",
    moving: "straightLeg",
    onHolds: "stand",
    stepOffFoot: "left",
});

/** Facing the direction of travel (`cueInputs.ts`). */
export interface TravelFacing {
    /**
     * Per count boundary 0..K: the direction (radians) of the step landing
     * there, for the feet; NaN where the heading isn't the travel's.
     */
    stepHeading: Float64Array;
    /** The heading at a count clock, or null where it isn't the travel's. */
    at(count: number): number | null;
}

export interface PlanInput {
    manifest: Manifest;
    heightClass: HeightClass;
    /**
     * Where the whole performer faces, radians about +Y (0 faces the
     * audience): one heading, or one per count boundary 0..K (the Facing
     * channel, `cueInputs.ts`). Between boundaries it turns the short way.
     */
    heading: number | Float64Array;
    /**
     * Per count boundary 0..K: the part of the count before it, at its end,
     * that turning into its heading takes (a snap, `cueInputs.ts`). Omitted,
     * every turn spans its whole count.
     */
    turnSpan?: Float64Array;
    /** Set when the marcher faces the direction of travel for some counts. */
    travel?: TravelFacing;
    /** Drill position at each count boundary 0..K: x, z interleaved (world meters). */
    positions: Float64Array;
    /** Tempo of each count 0..K-1. */
    bpm: Float64Array;
    /**
     * The Feet settings of each count 0..K-1: count k is the step that
     * lands at the end of drill count k. Defaults to `DEFAULT_FEET`.
     */
    feet?: readonly FeetSettings[];
    /**
     * What the dot marks (docs/3d/technique.md), for every count or per
     * count 0..K-1 (a set's mode covers the counts of the move into it):
     * `foot` (the default) puts the landing foot's ankle on the dot at the
     * end of each count of a move, the body half a step behind it with the
     * weight 50-50; `body` keeps the body's center over the dot. The show
     * default is in Show settings (`core/performerDefaults.ts`).
     */
    dotMode?: DotMode | readonly DotMode[];
    /**
     * How the leg in motion gets to a new direction, per count or for the
     * whole show (`core/performerDefaults.ts`): `direct` (the default) or
     * `corner`.
     */
    directionChange?: DirectionChange | readonly DirectionChange[];
    /**
     * Travels in a crab step (`crab.ts`): percussion. Plays as usual when
     * the manifest has no crab clips.
     */
    crab?: boolean;
    /** Distance from the body to the landing ankle along the loop's travel. */
    landingReach?: (clip: string) => number | undefined;
    /**
     * Names a change of move no shipped clip covers (the 3D View's live
     * changes, `window/performers/marchers/liveChange.ts`), without building
     * it. Null leaves the change unnamed, as without it: it swaps with no
     * site. The 3D View always names it (`LiveChanges.request`), so a change
     * that won't build keeps its site's swap, however its plan was made.
     * `mirrored` is true when the move plays off the right foot. The plan
     * holds the change and its stand-in, the swap (`MarcherPlan.sites`);
     * playback picks between them as the change is built (`resolveSites`).
     */
    liveChange?: (
        request: LiveChangeRequest,
        mirrored?: boolean,
    ) => LiveChange | null;
    /**
     * True when the lazy `turns/` pack hasn't loaded yet: a wind direction
     * change covered by that pack marks `MarcherPlan.needsTurns` and skips
     * building a throwaway live change while the pack loads.
     */
    deferTurns?: boolean;
}

/**
 * A live change: from loop `a` (blended with `a2` by `wa`, as a step size
 * between two clips plays) at its count-`fromCount` pose to loop `b` a
 * count later, the legs turned `yawA` and `yawB` (radians).
 */
export interface LiveChangeRequest {
    a: string;
    a2: string | null;
    wa: number;
    b: string;
    b2: string | null;
    wb: number;
    yawA: number;
    yawB: number;
    fromCount: 1 | 2;
    /** The swinging foot rounds the corner (a wind player's turn of 90 degrees or less). */
    corner: boolean;
}

/**
 * A live change's clip name and the leg turn left to turn at runtime, start
 * and end. Its manifest entry (its root travel) is there once it's built.
 */
export interface LiveChange {
    name: string;
    residual: [number, number];
}

/**
 * A live change's transition before it's built (`PlanEvent.live`): its root
 * travel isn't known yet, so the event has no `root` and its correction ends
 * as the swap's would (`obX`, `obZ`). `resolveLive` fills both in from the
 * built clip's manifest entry.
 */
export interface LiveRef {
    /** The clip (`LiveChange.name`). */
    name: string;
    /** The drill's move over the count (world meters), which the root travel replaces. */
    dX: number;
    dZ: number;
}

/**
 * A direction change planned as a live change (fork #1682): the swap that
 * stands in for it in `MarcherPlan.events`, and the events played instead
 * once the change is built. The two differ only between `from` and `to`, on
 * count boundaries: the change's own count, and the old move's last count
 * when the swap is centered on the boundary (its prep row). Elsewhere the
 * plan is the same whichever plays.
 */
export interface LiveSite {
    /** The live change's clip (`LiveChange.name`). */
    clip: string;
    /** The bake row its transition plays: the clip, or mirrored off the right foot (`eventRows`). */
    row: string;
    /** The count clock span where the change and its swap differ. */
    from: number;
    to: number;
    /** Where the swap's events start in `MarcherPlan.events`, and how many there are. */
    at: number;
    standIn: number;
    /** The events that replace those once the change is built; the transition is the last. */
    live: PlanEvent[];
}

export type { DirectionChange, DotMode };

export type EventKind = "rest" | "loop" | "transition" | "crossfade";

export interface PlanEvent {
    /** First count it covers (count clock); it lasts until the next event's count. */
    count: number;
    /**
     * Steps per count: 1 in single time, 0.5 in half, 2 in double. The clip
     * plays at this rate; a transition lasts `1 / rate` counts.
     */
    rate: number;
    /** The heading the legs step relative to (radians), as `PlanInput.heading`. */
    heading: number;
    /** The foot this event's move stepped off on: `right` plays mirrored rows. */
    foot: Foot;
    kind: EventKind;
    /** Clip names (with the height class suffix), as `bake.rows` keys. */
    clip: string;
    /** Loops: the second size. Crossfades: the loop faded in, or null for a turn alone. */
    clip2: string | null;
    /** Crossfades: unused; the weight runs 0 to 1 over the fade window (`crossfadeWeight`). */
    weight: number;
    /** Crossfades: `[from, to, 0, 1]`, eased over the fade window by the caller. */
    legYaw: number | [number, number, number, number];
    /** Keep travel fixed while only the wind player's facing changes. */
    followTravel?: boolean;
    /**
     * Crossfades: the count clock values the fade runs between; equal for
     * the swap a crossfade plays now (it jumps at `fadeStart`). Hand-offs:
     * their window. Otherwise the event's own span.
     */
    fadeStart: number;
    fadeEnd: number;
    /** The count clock value at which the clip is at its time 0 (clip time is `(c - phaseStart) * rate`). */
    phaseStart: number;
    /**
     * Crossfades centered on a change of move: the loop time (0 or 1 count)
     * of the old move's last landing, the prep step, which plays on the
     * platform of the foot (`prepName` rows). Otherwise null.
     */
    prep: number | null;
    /** Transitions: the pair whose root travel places the body. */
    root: TurnedPair | ClipPair | null;
    /**
     * A stop-and-go's go: `clip` is the still pose it starts from and
     * `clip2` the go, blended from 0 to 1 over the fade window like a
     * crossfade; the go's root travel places the body.
     */
    handoff: boolean;
    /**
     * Transitions: drill position at `count` plus the offset then (the body
     * is base + root(u)). Loops and rests: the offset (body - drill).
     */
    baseX: number;
    baseZ: number;
    /** The correction span this event lies in: count clock a..b and the corrections there (raw offset minus target). */
    a: number;
    b: number;
    oaX: number;
    oaZ: number;
    obX: number;
    obZ: number;
    /** A live change's transition, until `resolveLive` gives it its root travel. */
    live?: LiveRef;
}

export interface MarcherPlan {
    /**
     * The events, with every live change's swap standing in for it
     * (`sites`); `resolveSites` puts in the changes that are built.
     */
    events: PlanEvent[];
    /** The live changes, in count order (fork #1682). */
    sites?: LiveSite[];
    /** Count boundaries (K + 1). */
    counts: number;
    /** Heading at each count boundary (K + 1): `headingAt` turns between them. */
    headings: Float64Array;
    /** `PlanInput.turnSpan`, or null when every turn spans its count. */
    turnSpan?: Float64Array | null;
    /**
     * `PlanInput.travel`. Replaced on a plan that is kept when the path bends
     * differently between counts (`planShow`): only `headingAt` reads it.
     */
    travel?: TravelFacing;
    /** True when a wind direction change in this plan needs the lazy `turns/` pack. */
    needsTurns?: boolean;
}

type State =
    | { type: "attention" }
    | { type: "marktime" }
    | {
          type: "move";
          family: Family;
          dir: Direction;
          pick: Pick;
          d: number;
          dx: number;
          dz: number;
      };

const clipsOf = (m: Manifest): ManifestClip[] =>
    Array.isArray(m) ? m : m.clips;

interface ManifestIndex {
    len: number;
    byName: Map<string, ManifestClip>;
    hasCrab: boolean;
}

const manifestIndexCache = new WeakMap<object, ManifestIndex>();

/**
 * Per-manifest name index and crab-clip flag, kept in sync when live changes
 * append entries to `manifest.clips` after the index is first built.
 */
function manifestIndex(manifest: Manifest): ManifestIndex {
    const key = manifest as object;
    const clips = clipsOf(manifest);
    let idx = manifestIndexCache.get(key);
    if (!idx || clips.length < idx.len) {
        const byName = new Map<string, ManifestClip>();
        let hasCrab = false;
        for (let i = 0; i < clips.length; i++) {
            const c = clips[i];
            if (!byName.has(c.name)) byName.set(c.name, c);
            if (!hasCrab && c.gait === "crab") hasCrab = true;
        }
        idx = { len: clips.length, byName, hasCrab };
        manifestIndexCache.set(key, idx);
    } else if (clips.length > idx.len) {
        const { byName } = idx;
        for (let i = idx.len; i < clips.length; i++) {
            const c = clips[i];
            if (!byName.has(c.name)) byName.set(c.name, c);
            if (!idx.hasCrab && c.gait === "crab") idx.hasCrab = true;
        }
        idx.len = clips.length;
    }
    return idx;
}

/** Whether the manifest has the crab clips (they load only for shows with percussion). */
function hasCrabClips(manifest: Manifest): boolean {
    return manifestIndex(manifest).hasCrab;
}

function clipByName(manifest: Manifest, name: string): ManifestClip {
    const c = manifestIndex(manifest).byName.get(name);
    if (!c) throw new Error(`planner: no clip ${name}`);
    return c;
}

/** The move's nearest exact size (its base), for change clips. */
const nearestBase = (p: Pick) => (p.weight < 0.5 ? p.baseA : p.baseB);
const isRest = (s: State) => s.type !== "move";
const restBase = (s: State) =>
    s.type === "marktime" ? "marktime" : "attention";

/** Drill sizes are never exact: play a size alone when the weight is within WEIGHT_SNAP of it. */
function snapPick(p: Pick): Pick {
    if (p.weight > 0 && p.weight < WEIGHT_SNAP)
        return {
            ...p,
            b: p.a,
            baseB: p.baseA,
            stepB: p.stepA,
            weight: 0,
            d: p.stepA,
        };
    if (p.weight > 1 - WEIGHT_SNAP && p.weight < 1)
        return {
            ...p,
            a: p.b,
            baseA: p.baseB,
            stepA: p.stepB,
            weight: 0,
            d: p.stepB,
        };
    return p;
}

/** `a mod 2` in [0, 2). */
const mod2 = (a: number) => ((a % 2) + 2) % 2;

/** The signed angle from `a` to `b`, the short way round (radians). */
function angleDelta(a: number, b: number): number {
    let d = (b - a) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    else if (d < -Math.PI) d += 2 * Math.PI;
    return d;
}

/**
 * The heading at count clock `c` from headings at each count boundary. The
 * headings are unwrapped (#993): a turn across a count goes evenly by their
 * plain difference, so 0 to 2pi is a full spin. A turn spanning part of its
 * count (an instant turn, a snap) holds, then eases into the boundary over
 * that last part, the short way round: an instant spin doesn't whirl.
 */
function headingFrom(
    headings: Float64Array,
    c: number,
    turnSpan?: Float64Array | null,
): number {
    const last = headings.length - 1;
    if (last <= 0) return headings[0] ?? 0;
    if (!(c > 0)) return headings[0];
    if (c >= last) return headings[last];
    const k = Math.floor(c);
    const h0 = headings[k];
    const span = turnSpan?.[k + 1] ?? 1;
    if (span <= 0) return h0;
    const u = c - k;
    if (span >= 1) return h0 + (headings[k + 1] - h0) * u;
    return h0 + angleDelta(h0, headings[k + 1]) * snapped(u, span);
}

/** How far a turn over the last `span` of a count has eased at `u` of the way through it. */
function snapped(u: number, span: number): number {
    const x = Math.min(Math.max((u - (1 - span)) / span, 0), 1);
    return x * x * (3 - 2 * x);
}

/** The heading a step landing at count clock `c` goes by: its own direction in a travel. */
function stepHeadingAt(
    input: PlanInput,
    headings: Float64Array,
    c: number,
): number {
    const own = input.travel?.stepHeading[Math.ceil(c)] ?? Number.NaN;
    return Number.isNaN(own) ? headingFrom(headings, c, input.turnSpan) : own;
}

/**
 * The marcher's steps: the counts split or joined by pace. Step i runs
 * over count clock t[i]..t[i+1] from pos[i] to pos[i+1].
 */
interface Steps {
    n: number;
    t: Float64Array;
    /** x, z at each step boundary, interleaved. */
    pos: Float64Array;
    /** Steps per count. */
    rate: Float64Array;
    /** Steps per minute, for the clips' tempo. */
    bpm: Float64Array;
    /** The heading the legs step relative to: the heading at the step's landing. */
    heading: Float64Array;
    feet: FeetSettings[];
    dot: DotMode[];
    /** How a change of direction landing on this step goes. */
    turnStyle: DirectionChange[];
}

/**
 * Splits or joins the counts by pace. In half time two counts of the same
 * kind (moving, or holding) make one step, paired from the start of each
 * run; an odd count left over is a step of its own. In double time each
 * count is two steps, the dot halfway between them.
 */
function buildSteps(input: PlanInput, headings: Float64Array): Steps {
    const { positions, bpm } = input;
    const K = positions.length / 2 - 1;
    const dotArr = Array.isArray(input.dotMode) ? input.dotMode : null;
    const dotConst: DotMode =
        typeof input.dotMode === "string" ? input.dotMode : "foot";
    const turnArr = Array.isArray(input.directionChange)
        ? input.directionChange
        : null;
    const turnConst: DirectionChange =
        typeof input.directionChange === "string"
            ? input.directionChange
            : "direct";
    // Fast path when all steps are single-time (no `feet` array or none half/double)
    let allSingle = !input.feet;
    if (!allSingle && input.feet) {
        allSingle = true;
        for (let k = 0; k < K; k++) {
            const p = input.feet[k]?.pace;
            if (p === "half" || p === "double") {
                allSingle = false;
                break;
            }
        }
    }
    if (allSingle) {
        const t = new Float64Array(K + 1);
        const pos = new Float64Array((K + 1) * 2);
        const rate = new Float64Array(K);
        const spm = new Float64Array(K);
        const heading = new Float64Array(K);
        const feet: FeetSettings[] = new Array(K);
        const dot: DotMode[] = new Array(K);
        const turnStyle: DirectionChange[] = new Array(K);
        pos[0] = positions[0];
        pos[1] = positions[1];
        const fixedHeading =
            typeof input.heading === "number" ? input.heading : null;
        for (let k = 0; k < K; k++) {
            t[k + 1] = k + 1;
            pos[(k + 1) * 2] = positions[(k + 1) * 2];
            pos[(k + 1) * 2 + 1] = positions[(k + 1) * 2 + 1];
            rate[k] = 1;
            spm[k] = bpm[k];
            heading[k] =
                fixedHeading !== null
                    ? fixedHeading
                    : stepHeadingAt(input, headings, k + 1);
            feet[k] = input.feet?.[k] ?? DEFAULT_FEET;
            dot[k] = dotArr ? (dotArr[k] ?? "foot") : dotConst;
            turnStyle[k] = turnArr ? (turnArr[k] ?? "direct") : turnConst;
        }
        return { n: K, t, pos, rate, bpm: spm, heading, feet, dot, turnStyle };
    }
    const feetOf = (k: number) => input.feet?.[k] ?? DEFAULT_FEET;
    const dotOf = (k: number): DotMode =>
        dotArr ? (dotArr[k] ?? "foot") : dotConst;
    const moving = (k: number) =>
        Math.hypot(
            positions[(k + 1) * 2] - positions[k * 2],
            positions[(k + 1) * 2 + 1] - positions[k * 2 + 1],
        ) > REST_EPS;
    const t: number[] = [0];
    const pos: number[] = [positions[0], positions[1]];
    const rate: number[] = [];
    const spm: number[] = [];
    const feet: FeetSettings[] = [];
    const dot: DotMode[] = [];
    const turnOf = (k: number): DirectionChange =>
        turnArr ? (turnArr[k] ?? "direct") : turnConst;
    const turnStyle: DirectionChange[] = [];
    /** A step of count k's settings ending at count clock `end`, on the drill there. */
    const push = (k: number, end: number, r: number) => {
        const i = Math.floor(end - 1e-9);
        const u = end - i;
        t.push(end);
        pos.push(
            positions[i * 2] + (positions[(i + 1) * 2] - positions[i * 2]) * u,
            positions[i * 2 + 1] +
                (positions[(i + 1) * 2 + 1] - positions[i * 2 + 1]) * u,
        );
        rate.push(r);
        spm.push(bpm[k] * r);
        feet.push(feetOf(k));
        dot.push(dotOf(k));
        turnStyle.push(turnOf(k));
    };
    let k = 0;
    while (k < K) {
        const pace = feetOf(k).pace;
        if (
            pace === "half" &&
            k + 1 < K &&
            feetOf(k + 1).pace === "half" &&
            moving(k) === moving(k + 1)
        ) {
            push(k, k + 2, 0.5);
            k += 2;
        } else if (pace === "double") {
            push(k, k + 0.5, 2);
            push(k, k + 1, 2);
            k += 1;
        } else {
            push(k, k + 1, 1);
            k += 1;
        }
    }
    const n = rate.length;
    const heading = new Float64Array(n);
    for (let i = 0; i < n; i++)
        heading[i] = stepHeadingAt(input, headings, t[i + 1]);
    return {
        n,
        t: Float64Array.from(t),
        pos: Float64Array.from(pos),
        rate: Float64Array.from(rate),
        bpm: Float64Array.from(spm),
        heading,
        feet,
        dot,
        turnStyle,
    };
}

/** Applies the 50-yard-line slide rule to a slide `dir` (same as `travelDirection`). */
function applySlideSense(dir: Direction, sense: SlideSense): Direction {
    if (!sense) return dir;
    const { phi } = dir;
    if (sense === "toward") {
        if (dir.family !== "backward") return dir;
        return { family: "forward", legYaw: phi, phi };
    }
    if (dir.family === "backward") return dir;
    return { family: "backward", legYaw: phi - Math.sign(phi) * Math.PI, phi };
}

/** The states of every step from the drill and the Feet settings. */
function stepStates(input: PlanInput, steps: Steps): State[] {
    const { manifest, heightClass } = input;
    const { pos: positions, bpm, heading, feet, n: K } = steps;
    const crab = input.crab === true && hasCrabClips(manifest);
    const out: State[] = new Array(K);
    const pickOpts = { height: heightClass, bpm: 120 };
    if (crab) {
        for (let k = 0; k < K; k++) {
            const dx = positions[(k + 1) * 2] - positions[k * 2];
            const dz = positions[(k + 1) * 2 + 1] - positions[k * 2 + 1];
            const d = Math.hypot(dx, dz);
            if (!(d > REST_EPS)) {
                out[k] = {
                    type:
                        feet[k].onHolds === "stand" ? "attention" : "marktime",
                };
                continue;
            }
            const dir = crabDirection(dx, dz, heading[k]);
            const family = dir.family as Family;
            pickOpts.bpm = bpm[k];
            const pick = snapPick(pickBlend(manifest, family, d, pickOpts));
            out[k] = { type: "move", family, dir, pick, d, dx, dz };
        }
        return out;
    }
    // Non-crab: compute travelDirection once per moving step, then apply
    // the 50-yard-line slide rule per run of consecutive slide steps.
    const dirs: (Direction | null)[] = new Array(K);
    const dArr = new Float64Array(K);
    const dxArr = new Float64Array(K);
    const dzArr = new Float64Array(K);
    const slideSide = new Int8Array(K);
    for (let k = 0; k < K; k++) {
        const dx = positions[(k + 1) * 2] - positions[k * 2];
        const dz = positions[(k + 1) * 2 + 1] - positions[k * 2 + 1];
        const d = Math.hypot(dx, dz);
        dArr[k] = d;
        dxArr[k] = dx;
        dzArr[k] = dz;
        if (!(d > REST_EPS)) {
            dirs[k] = null;
            continue;
        }
        const dir = travelDirection(dx, dz, heading[k]);
        dirs[k] = dir;
        if (dx !== 0 && isSlide(dir)) slideSide[k] = dx > 0 ? 1 : -1;
    }
    let k = 0;
    while (k < K) {
        const side = slideSide[k];
        if (side === 0) {
            k++;
            continue;
        }
        let end = k + 1;
        while (end < K && slideSide[end] === side) end++;
        const x0 = Math.abs(positions[k * 2]);
        const x1 = Math.abs(positions[end * 2]);
        const sense: SlideSense =
            x1 < x0 - REST_EPS ? "toward" : x1 > x0 + REST_EPS ? "away" : null;
        if (sense) {
            for (let i = k; i < end; i++)
                dirs[i] = applySlideSense(dirs[i]!, sense);
        }
        k = end;
    }
    for (let i = 0; i < K; i++) {
        const dir = dirs[i];
        if (!dir) {
            out[i] = {
                type: feet[i].onHolds === "stand" ? "attention" : "marktime",
            };
            continue;
        }
        const family = dir.family as Family;
        pickOpts.bpm = bpm[i];
        const pick = snapPick(pickBlend(manifest, family, dArr[i], pickOpts));
        out[i] = {
            type: "move",
            family,
            dir,
            pick,
            d: dArr[i],
            dx: dxArr[i],
            dz: dzArr[i],
        };
    }
    return out;
}

/** The blend weight of a crossfade at `u` in [0, 1] of its count. */
export function crossfadeWeight(u: number): number {
    return turnEase(u);
}

interface Draft {
    kind: EventKind;
    clip: string;
    clip2: string | null;
    weight: number;
    legYaw: number | [number, number, number, number];
    /** Keep travel fixed while only the wind player's facing changes. */
    followTravel?: boolean;
    phaseStart: number;
    rate: number;
    foot: Foot;
    root: TurnedPair | ClipPair | null;
    /** Crossfades: the fade window. */
    fadeStart?: number;
    fadeEnd?: number;
    /** The second step of a two-step crossfade: no event of its own. */
    continued?: boolean;
    /** See `PlanEvent.prep`. */
    prep?: number | null;
    /** See `PlanEvent.handoff`. */
    handoff?: boolean;
    /** A live change: its clip, the drill's move, and the swap standing in for it. */
    live?: LiveRef & { swap: Draft; centered: boolean };
}

/** A single clip's root travel as a pair (for change and mark time clips). */
function soloPair(manifest: Manifest, name: string): ClipPair {
    const c = clipByName(manifest, name);
    return { a: name, b: null, weight: 0, clipA: c, clipB: c };
}

/** Root travel at u of a transition's step, in the marcher's frame. */
export function rootAt(
    manifest: Manifest,
    pair: TurnedPair | ClipPair,
    u: number,
): [number, number] {
    return turnRoot(manifest, pair as TurnedPair, u);
}

const PROGRESS_STEPS = 30;
const progressCache = new WeakMap<object, Float64Array | null>();

/**
 * How far along its own path a transition's root travel is at `u`, 0 to 1
 * by length. A root that doesn't travel gives `u` itself.
 */
export function rootProgress(
    manifest: Manifest,
    pair: TurnedPair | ClipPair,
    u: number,
): number {
    let table = progressCache.get(pair);
    if (table === undefined) {
        const acc = new Float64Array(PROGRESS_STEPS + 1);
        let [px, pz] = rootAt(manifest, pair, 0);
        for (let i = 1; i <= PROGRESS_STEPS; i++) {
            const [x, z] = rootAt(manifest, pair, i / PROGRESS_STEPS);
            acc[i] = acc[i - 1] + Math.hypot(x - px, z - pz);
            px = x;
            pz = z;
        }
        const total = acc[PROGRESS_STEPS];
        if (total < 1e-4) table = null;
        else {
            for (let i = 0; i <= PROGRESS_STEPS; i++) acc[i] /= total;
            table = acc;
        }
        progressCache.set(pair, table);
    }
    if (!table) return u;
    const x = Math.min(Math.max(u, 0), 1) * PROGRESS_STEPS;
    const i = Math.min(Math.floor(x), PROGRESS_STEPS - 1);
    return table[i] + (table[i + 1] - table[i]) * (x - i);
}

/** The headings at each count boundary from `PlanInput.heading`. */
function headingsOf(input: PlanInput): Float64Array {
    const K = input.positions.length / 2 - 1;
    if (typeof input.heading !== "number") {
        if (input.heading.length !== K + 1)
            throw new Error(
                `planner: ${input.heading.length} headings for ${K + 1} count boundaries`,
            );
        return input.heading;
    }
    return new Float64Array(K + 1).fill(input.heading);
}

/** Blend weights round to this for a live change's key. */
const LIVE_WEIGHT_STEP = 0.1;

/**
 * A halt keeps the closing leg on its line: the residual turn that
 * squares the legs waits until the foot has closed, the last fifth
 * of the step, instead of easing through the clip's swing window.
 */
function lateTurn(pair: TurnedPair): TurnedPair {
    return pair.kind === "stepoff"
        ? pair
        : {
              ...pair,
              window: [HALT_TURN_START, 1],
              legYaw: [pair.legYaw[0], pair.legYaw[1], HALT_TURN_START, 1],
          };
}

/** Crab left into crab right or back, the travel turning more than STOP_GO_TURN. */
function sharpCrabTurn(
    from: State & { type: "move" },
    to: State & { type: "move" },
): boolean {
    const a = from.family;
    const b = to.family;
    if (!isCrabFamily(a) || !isCrabFamily(b) || a[4] === b[4]) return false;
    const cos = (from.dx * to.dx + from.dz * to.dz) / (from.d * to.d);
    return Math.acos(Math.max(-1, Math.min(1, cos))) > STOP_GO_TURN;
}

const unturned = (st: State) =>
    st.type !== "move" || Math.abs(st.dir.legYaw) <= TURN_EPS;
const baseOf = (st: State) =>
    st.type === "move" ? nearestBase(st.pick) : "marktime";
const yawOf = (st: State) => (st.type === "move" ? st.dir.legYaw : 0);
const isFlatSpan = (e: PlanEvent) => e.oaX === e.obX && e.oaZ === e.obZ;
const inPhase = (e: PlanEvent, d: Draft) => {
    const off = mod2((e.phaseStart - d.phaseStart) * d.rate);
    return Math.min(off, 2 - off) < 1e-9;
};

/** Plans one marcher's clips and body placement for the whole show. */
// eslint-disable-next-line max-lines-per-function
export function planMarcher(input: PlanInput): MarcherPlan {
    const { manifest, heightClass: h } = input;
    const sfx = classSuffix(h);
    const byName = manifestIndex(manifest).byName;
    const has = (base: string) => byName.has(base + sfx);
    const headings = headingsOf(input);
    const steps = buildSteps(input, headings);
    const { t: T, pos: positions } = steps;
    const states = stepStates(input, steps);
    const K = states.length;

    // 1. Clip drafts per step, and the raw offset (body - drill) at each boundary.
    const drafts: Draft[] = new Array(K);
    const ox = new Float64Array(K + 1);
    const oz = new Float64Array(K + 1);
    let prev: State = { type: "attention" };
    let parity = 0; // the running loop's time on this step: 0 or 1 (in steps)
    let prevYaw = 0;
    let prevRate = steps.rate[0] ?? 1;
    let foot: Foot = "left"; // the current move's step-off foot
    // a stop-and-go's go, played on the step after its still count
    let pendingGo = null as { from: string; to: string } | null;
    /** A smooth reversal's clips for the next steps (`reversal`). */
    let pendingRev: string[] = [];
    // the first step (the stop) of each stop-and-go
    const stopGos: number[] = [];
    // whether any wind direction change needs clips from the lazy `turns/` pack
    let needsTurns = false;
    let deferredTurn = false;

    // Hoisted step helpers: avoid allocating closures per step.
    let k = 0;
    let rate = 1;
    let dur = 1;
    let p = 0;
    let moveFoot: Foot = "left";

    const loopOf = (st: State, yaw: Draft["legYaw"]): Draft =>
        st.type === "move"
            ? {
                  kind: "loop",
                  clip: st.pick.a,
                  clip2: st.pick.weight > 0 ? st.pick.b : null,
                  weight: st.pick.weight,
                  legYaw: yaw,
                  phaseStart: T[k] - p * dur,
                  rate,
                  foot: moveFoot,
                  root: null,
              }
            : {
                  kind: "rest",
                  clip: restBase(st) + sfx,
                  clip2: null,
                  weight: 0,
                  legYaw: 0,
                  // attention is still; only mark time's phase matters
                  phaseStart: st.type === "attention" ? 0 : T[k] - p * dur,
                  rate,
                  foot: st.type === "attention" ? "left" : moveFoot,
                  root: null,
              };

    // A facing cue turns the torso while the feet keep their field direction.
    const facingStep = (from: State, to: State): Draft | null => {
        if (
            input.crab ||
            from.type !== "move" ||
            to.type !== "move" ||
            rate !== 1 ||
            prevRate !== 1
        )
            return null;
        // as `headingAt` plays it: a turn inside its count goes the short way
        const [h0, h1] = [steps.heading[k - 1], steps.heading[k]];
        const instant = (input.turnSpan?.[Math.round(T[k + 1])] ?? 1) < 1;
        const turn = Math.abs(instant ? angleDelta(h0, h1) : h1 - h0);
        if (
            turn <= SHARP_TURN ||
            turn > PLACE_TURN + 1e-6 ||
            Math.hypot(from.dx - to.dx, from.dz - to.dz) >= 1e-5 ||
            (from.family === "backward") !== (to.family === "backward")
        )
            return null;

        const a = from.pick;
        const b = to.pick;
        const plain = (name: string) => name.replace(/^slide[LR]/, "");
        const loop = loopOf(to, to.dir.legYaw);
        if (
            plain(a.a) === plain(b.a) &&
            Math.abs(a.weight - b.weight) < 1e-6 &&
            (!a.weight || plain(a.b) === plain(b.b))
        ) {
            return { ...loop, followTravel: true };
        }
        // Different strides need a full step to blend in the same frame.
        if (
            a.weight ||
            b.weight ||
            !byName.has(plain(a.a)) ||
            !byName.has(plain(b.a))
        )
            return null;
        return {
            ...loop,
            kind: "crossfade",
            clip: plain(a.a),
            clip2: plain(b.a),
            legYaw: to.family === "backward" ? to.dir.legYaw : to.dir.phi,
            followTravel: true,
            fadeStart: T[k],
            fadeEnd: T[k + 1],
        };
    };

    const transitionAt = (pair: ClipPair, at: number): Draft => ({
        kind: "transition",
        clip: pair.a,
        clip2: null,
        weight: 0,
        legYaw: 0,
        phaseStart: T[at],
        rate,
        foot: moveFoot,
        root: pair,
    });

    /**
     * The old move's last step (k - 1) becomes `clip`, which moves the
     * body by its own travel instead of the drill's.
     */
    const lastStepBy = (clip: ClipPair) => {
        drafts[k - 1] = transitionAt(clip, k - 1);
        const [rx, rz] = rootAt(manifest, clip, 1);
        const cos = Math.cos(steps.heading[k - 1]);
        const sin = Math.sin(steps.heading[k - 1]);
        ox[k] =
            ox[k - 1] +
            rx * cos +
            rz * sin -
            (positions[k * 2] - positions[(k - 1) * 2]);
        oz[k] =
            oz[k - 1] -
            rx * sin +
            rz * cos -
            (positions[k * 2 + 1] - positions[(k - 1) * 2 + 1]);
    };

    const stopAndGo = (
        from: State,
        to: State,
    ): { draft: Draft; go: { from: string; to: string } } | null => {
        if (
            from.type !== "move" ||
            to.type !== "move" ||
            !sharpCrabTurn(from, to)
        )
            return null;
        const last = drafts[k - 1];
        const next = states[k + 1];
        if (
            k === 0 ||
            !last ||
            last.kind !== "loop" ||
            last.continued ||
            last.rate !== rate ||
            next?.type !== "move" ||
            next.family !== to.family ||
            steps.rate[k + 1] !== rate
        )
            return null;
        // the old move's last step started at loop time p ^ 1
        const two = (p ^ 1) === 1 ? "2" : "";
        const old = nearestBase(from.pick);
        const stop = `stop${two}_${old}`;
        const hold = `hold${two}_${old}`;
        const go = `go${two}_${nearestBase(to.pick)}`;
        if (!has(stop) || !has(hold) || !has(go)) return null;
        // the stop moves the body by its own travel, not the drill's
        lastStepBy(soloPair(manifest, stop + sfx));
        stopGos.push(k - 1);
        return {
            draft: transitionAt(soloPair(manifest, hold + sfx), k),
            go: { from: hold + sfx, to: go + sfx },
        };
    };

    const reversal = (
        from: State,
        to: State,
    ): { draft: Draft; next: string[] } | null => {
        if (
            from.type !== "move" ||
            to.type !== "move" ||
            !sharpCrabTurn(from, to)
        )
            return null;
        const last = drafts[k - 1];
        const st1 = states[k + 1];
        const st2 = states[k + 2];
        if (
            k === 0 ||
            !last ||
            last.kind !== "loop" ||
            last.continued ||
            last.rate !== rate ||
            st1?.type !== "move" ||
            st1.family !== to.family ||
            steps.rate[k + 1] !== rate ||
            st2?.type !== "move" ||
            st2.family !== to.family ||
            steps.rate[k + 2] !== rate
        )
            return null;
        const two = (p ^ 1) === 1 ? "b" : "";
        const pair = `${nearestBase(from.pick)}__${nearestBase(to.pick)}`;
        const n0 = `rev0${two}_${pair}`;
        const n1 = `rev1${two}_${pair}`;
        const n2 = `rev2${two}_${pair}`;
        const n3 = `rev3${two}_${pair}`;
        if (!has(n0) || !has(n1) || !has(n2) || !has(n3)) return null;
        // the old move's last step moves the body by its own travel
        lastStepBy(soloPair(manifest, n0 + sfx));
        return {
            draft: transitionAt(soloPair(manifest, n1 + sfx), k),
            next: [n2 + sfx, n3 + sfx],
        };
    };

    const transition = (pair: TurnedPair | ClipPair): Draft => {
        const turned: TurnedPair | ClipPair =
            "legYaw" in pair ? lateTurn(pair) : pair;
        return {
            kind: "transition",
            clip: turned.a,
            clip2: turned.b && turned.weight > 0 ? turned.b : null,
            weight: turned.b ? turned.weight : 0,
            legYaw: "legYaw" in turned ? (turned as TurnedPair).legYaw : 0,
            phaseStart: T[k],
            rate,
            foot: moveFoot,
            root: turned,
        };
    };

    const change = (from: string, to: string): Draft | null => {
        const base = `${p === 0 ? "change" : "change2"}_${from}__${to}`;
        return has(base) ? transition(soloPair(manifest, base + sfx)) : null;
    };

    // the loop a state plays alone (its nearest size), for a crossfade
    const soloLoop = (st: State) =>
        st.type === "move"
            ? st.pick.weight < 0.5
                ? st.pick.a
                : st.pick.b
            : restBase(st) + sfx;

    /**
     * The swap from `from` into `to` on this step, and whether it's centered
     * on the boundary (it then starts on the old move's last step, which
     * `crossfade` makes part of it). Leaves the drafts as they are.
     */
    const swapFor = (
        from: State,
        to: State,
    ): { swap: Draft; centered: boolean } => {
        const a = soloLoop(from);
        const b = soloLoop(to);
        const last = drafts[k - 1];
        const centered =
            k > 0 &&
            last !== undefined &&
            last.kind === "loop" &&
            !last.continued &&
            last.rate === rate;
        const fade: Draft = {
            kind: "crossfade",
            clip: a,
            clip2: b === a ? null : b,
            weight: 0,
            legYaw: [yawOf(from), yawOf(to), 0, 1],
            phaseStart: centered ? last.phaseStart : T[k] - p * dur,
            rate,
            foot: moveFoot,
            root: null,
            // a swap on the count, not a blend: a blend of two step cycles
            // slides the feet through a count, which reads as a glitch; a
            // swap reads as the plain fallback it is (owner, 2026-12-11)
            fadeStart: T[k],
            fadeEnd: T[k],
            // the old move's last landing, at boundary k, is the prep step
            prep: centered ? mod2((T[k] - last.phaseStart) * rate) : null,
        };
        return { swap: fade, centered };
    };

    const crossfade = (from: State, to: State): Draft => {
        const { swap: fade, centered } = swapFor(from, to);
        if (centered) {
            drafts[k - 1] = fade;
            return { ...fade, continued: true };
        }
        return fade;
    };

    const turnedAt = (
        name: string,
        y0: number,
        y1: number,
        at: number,
    ): Draft => {
        const fullName = name + sfx;
        const c = clipByName(manifest, fullName);
        const window = c.turn_window ?? [0, 1];
        const root: TurnedPair = {
            a: fullName,
            b: null,
            weight: 0,
            clipA: c,
            clipB: c,
            built: 0,
            // nonzero whenever the legs turn, so turnRoot turns the travel
            residual: Math.max(Math.abs(y0), Math.abs(y1)),
            window,
            pivot: c.turn_pivot ?? [0, 0],
            kind: "turn",
            legYaw: [y0, y1, window[0], window[1]],
        };
        return {
            kind: "transition",
            clip: fullName,
            clip2: null,
            weight: 0,
            legYaw: root.legYaw,
            phaseStart: T[at],
            rate,
            foot: moveFoot,
            root,
        };
    };

    const liveLoopOf = (st: State) => {
        if (st.type !== "move")
            return { a: restBase(st) + sfx, a2: null, w: 0, yaw: 0 };
        const w =
            Math.round(st.pick.weight / LIVE_WEIGHT_STEP) * LIVE_WEIGHT_STEP;
        return w <= 0
            ? { a: st.pick.a, a2: null, w: 0, yaw: st.dir.legYaw }
            : w >= 1
              ? { a: st.pick.b, a2: null, w: 0, yaw: st.dir.legYaw }
              : { a: st.pick.a, a2: st.pick.b, w, yaw: st.dir.legYaw };
    };

    const liveTurn = (from: State, to: State): Draft | null => {
        if (!input.liveChange || k === 0) return null;
        if (from.type === "attention" || to.type === "attention") return null;
        const A = liveLoopOf(from);
        const B = liveLoopOf(to);
        const turn =
            from.type === "move" && to.type === "move"
                ? Math.abs(
                      angleDelta(
                          Math.atan2(from.dx, from.dz),
                          Math.atan2(to.dx, to.dz),
                      ),
                  )
                : 0;
        const corner =
            steps.turnStyle[k] === "corner" &&
            from.type === "move" &&
            to.type === "move" &&
            !isCrabFamily(from.family) &&
            !isCrabFamily(to.family) &&
            turn > SHARP_TURN &&
            turn <= PLACE_TURN + 1e-6;
        const got = input.liveChange(
            {
                a: A.a,
                a2: A.a2,
                wa: A.w,
                b: B.a,
                b2: B.a2,
                wb: B.w,
                yawA: A.yaw,
                yawB: B.yaw,
                fromCount: p === 0 ? 1 : 2,
                corner,
            },
            moveFoot === "right",
        );
        if (!got) return null;
        // Planned once, built or not (fork #1682): the swap stands in until
        // it's built, and no root travel yet, so the raw offset carries on as
        // the swap's would. Both ends are anchors (a one-count transition),
        // so the plan past the change is the same whichever plays.
        return {
            kind: "transition",
            clip: got.name,
            clip2: null,
            weight: 0,
            legYaw: [got.residual[0], got.residual[1], 0, 1],
            phaseStart: T[k],
            rate,
            foot: moveFoot,
            root: null,
            live: {
                name: got.name,
                dX: positions[(k + 1) * 2] - positions[k * 2],
                dZ: positions[(k + 1) * 2 + 1] - positions[k * 2 + 1],
                ...swapFor(from, to),
            },
        };
    };

    const windTurn = (from: State, to: State): Draft | null => {
        if (from.type !== "move" || to.type !== "move") return null;
        if (isCrabFamily(from.family) || isCrabFamily(to.family)) return null;
        const a = turnMove(from);
        const b = turnMove(to);
        if (!a || !b || a.name === b.name) return null;
        const turn = Math.abs(
            angleDelta(turnTravel(a) * DEG, turnTravel(b) * DEG),
        );
        if (turn < 1e-6) return null;
        const last = drafts[k - 1];
        if (
            k === 0 ||
            !last ||
            last.kind !== "loop" ||
            last.continued ||
            last.rate !== rate
        )
            return null;
        const pair = `${a.name}__${b.name}`;
        if (turn > PLACE_TURN + 1e-6) {
            const restep = `restep${p === 1 ? "2" : ""}_${pair}`;
            if (!has(restep)) {
                if (isTurnsPackPair(a, b)) {
                    needsTurns = true;
                    if (input.deferTurns) deferredTurn = true;
                }
                return null;
            }
            // count 8 places the platform: the loop's landing at boundary k
            drafts[k - 1] = {
                ...last,
                prep: mod2((T[k] - last.phaseStart) * rate),
            };
            return turnedAt(restep, a.residual, b.residual, k);
        }
        // the old move's last step started at loop time p ^ 1
        const place = `place${(p ^ 1) === 1 ? "2" : ""}_${pair}`;
        // "Round the corner" (Show settings) closes the foot to the planted
        // one first, where the corner is square and the clip is there
        const round = `round${p === 1 ? "2" : ""}_${pair}`;
        const cut =
            steps.turnStyle[k] === "corner" && has(round)
                ? round
                : `cut${p === 1 ? "2" : ""}_${pair}`;
        if (!has(place) || !has(cut)) {
            if (isTurnsPackPair(a, b)) {
                needsTurns = true;
                if (input.deferTurns) deferredTurn = true;
            }
            return null;
        }
        const mid = (a.residual + b.residual) / 2;
        const placed = turnedAt(place, a.residual, mid, k - 1);
        drafts[k - 1] = placed;
        // the placement moves the body by its own travel, not the drill's
        const [rx, rz] = rootAt(manifest, placed.root!, 1);
        const cos = Math.cos(steps.heading[k - 1]);
        const sin = Math.sin(steps.heading[k - 1]);
        ox[k] =
            ox[k - 1] +
            rx * cos +
            rz * sin -
            (positions[k * 2] - positions[(k - 1) * 2]);
        oz[k] =
            oz[k - 1] -
            rx * sin +
            rz * cos -
            (positions[k * 2 + 1] - positions[(k - 1) * 2 + 1]);
        return turnedAt(cut, mid, b.residual, k);
    };

    for (k = 0; k < K; k++) {
        const s = states[k];
        rate = steps.rate[k];
        dur = 1 / rate;
        // the loop's time on this step, before this step updates it
        p = parity;
        // a move (or mark time) from attention steps off on this step's foot
        if (prev.type === "attention" && s.type !== "attention")
            foot = steps.feet[k].stepOffFoot;
        moveFoot = foot;
        let draft: Draft;

        if (pendingRev.length > 0 && s.type === "move") {
            draft = transitionAt(soloPair(manifest, pendingRev.shift()!), k);
            prevYaw = s.dir.legYaw;
            parity ^= 1;
        } else if (pendingGo && s.type === "move") {
            const go = soloPair(manifest, pendingGo.to);
            draft = {
                ...transitionAt(go, k),
                clip: pendingGo.from,
                clip2: pendingGo.to,
                handoff: true,
                fadeStart: T[k] + GO_HANDOFF[0] * dur,
                fadeEnd: T[k] + GO_HANDOFF[1] * dur,
            };
            pendingGo = null;
            prevYaw = s.dir.legYaw;
            parity ^= 1;
        } else if (s.type === "move") {
            if (prev.type === "attention") {
                draft = transition(
                    turnedClips(manifest, s.pick, s.dir, "stepoff"),
                );
                parity = 0; // stepoff covers this step; the loop starts at time 0 next step
                prevYaw = s.dir.legYaw;
            } else {
                const sameMove =
                    prev.type === "move" &&
                    prev.family === s.family &&
                    Math.abs(prev.d - s.d) <= SIZE_JUMP &&
                    prevRate === rate;
                const yaw = s.dir.legYaw;
                const facing = facingStep(prev, s);
                if (facing) {
                    draft = facing;
                } else if (sameMove && Math.abs(yaw - prevYaw) <= SHARP_TURN) {
                    // the same move, drifting: ease the legs over half a loop
                    draft = loopOf(
                        s,
                        Math.abs(yaw - prevYaw) > 1e-6
                            ? [prevYaw, yaw, p / 2, p / 2 + 0.5]
                            : yaw,
                    );
                } else {
                    // from mark time, the hand-made change clip when it exists
                    const fromMarkTime =
                        prev.type === "marktime" && unturned(s)
                            ? change("marktime", baseOf(s))
                            : null;
                    const rev = fromMarkTime ? null : reversal(prev, s);
                    if (rev) pendingRev = rev.next;
                    deferredTurn = false;
                    const wind = fromMarkTime || rev ? null : windTurn(prev, s);
                    const live =
                        fromMarkTime || rev || wind || deferredTurn
                            ? null
                            : liveTurn(prev, s);
                    const stopGo =
                        fromMarkTime || rev || wind || live || deferredTurn
                            ? null
                            : stopAndGo(prev, s);
                    if (stopGo) pendingGo = stopGo.go;
                    draft =
                        fromMarkTime ??
                        rev?.draft ??
                        wind ??
                        live ??
                        stopGo?.draft ??
                        crossfade(prev, s);
                }
                prevYaw = s.dir.legYaw;
                parity ^= 1;
            }
        } else if (prev.type === "move") {
            if (s.type === "attention") {
                draft = transition(
                    turnedClips(
                        manifest,
                        prev.pick,
                        prev.dir,
                        parity === 0 ? "halt" : "halt2",
                    ),
                );
            } else {
                draft =
                    (unturned(prev)
                        ? change(nearestBase(prev.pick), "marktime")
                        : null) ??
                    liveTurn(prev, s) ??
                    crossfade(prev, s);
                parity ^= 1;
            }
        } else if (prev.type === "attention" && s.type === "marktime") {
            draft = transition(soloPair(manifest, `stepoff_marktime${sfx}`));
            parity = 0;
        } else if (prev.type === "marktime" && s.type === "attention") {
            draft = transition(
                soloPair(
                    manifest,
                    `${parity === 0 ? "halt" : "halt2"}_marktime${sfx}`,
                ),
            );
        } else {
            draft = loopOf(s, 0);
            if (s.type === "marktime") parity ^= 1;
        }
        drafts[k] = draft;

        // Raw offset: loops and rests keep it (they travel exactly the drill's
        // vector, or nothing); a transition moves the body by its root travel,
        // turned to the heading, while the drill moves by its own vector.
        let nx = ox[k];
        let nz = oz[k];
        if (draft.kind === "transition" && draft.root) {
            const [rx, rz] = rootAt(manifest, draft.root, 1);
            const cos = Math.cos(steps.heading[k]);
            const sin = Math.sin(steps.heading[k]);
            const dx = positions[(k + 1) * 2] - positions[k * 2];
            const dz = positions[(k + 1) * 2 + 1] - positions[k * 2 + 1];
            nx += rx * cos + rz * sin - dx;
            nz += -rx * sin + rz * cos - dz;
        }
        ox[k + 1] = nx;
        oz[k + 1] = nz;
        prev = s;
        prevRate = rate;
    }

    // 2. Targets: where the body should be against the drill at each
    // boundary. Foot on the dot: half the step's stride behind the dot after
    // a moving step (the ankle on the dot, the weight between the feet), on
    // the dot after a rest. Body center: on the dot.
    const tx = new Float64Array(K + 1);
    const tz = new Float64Array(K + 1);
    for (let k = 1; k <= K; k++) {
        if (states[k - 1].type !== "move" || steps.dot[k - 1] !== "foot")
            continue;
        tx[k] = -0.5 * (positions[k * 2] - positions[(k - 1) * 2]);
        tz[k] = -0.5 * (positions[k * 2 + 1] - positions[(k - 1) * 2 + 1]);
    }

    // 3. Anchors, where the correction pins the body to its target: the
    // boundaries next to a rest step, the ends, and at least every
    // MAX_ANCHOR_SPAN steps inside long runs (between two loop steps, never
    // across a transition). Foot on the dot also pins both ends of a step
    // whose target changes (a step-off, a close, a new direction or size), so
    // the half step behind swings to the new direction from count 8 to
    // count 1. Body center pins both ends of each of its steps.
    const anchor = new Uint8Array(K + 1);
    anchor[0] = 1;
    anchor[K] = 1;
    for (let b = 1; b < K; b++) {
        const before = drafts[b - 1];
        const after = drafts[b];
        if (
            (before.kind === "rest" && isRest(states[b - 1])) ||
            (after.kind === "rest" && isRest(states[b]))
        )
            anchor[b] = 1;
    }
    for (let b = 1; b <= K; b++) {
        if (steps.dot[b - 1] === "body") {
            anchor[b - 1] = anchor[b] = 1;
            continue;
        }
        if (Math.hypot(tx[b] - tx[b - 1], tz[b] - tz[b - 1]) <= TARGET_EPS)
            continue;
        anchor[b - 1] = anchor[b] = 1;
    }
    // A one-count change makes up its own difference from the drill inside
    // its count: spread back over the loop steps before it, the body left
    // its line ahead of the change, on the far side from the new path
    // (docs/3d/technique.md, "Foot on the dot"). A smooth reversal and a
    // stop-and-go are several counts built as one and keep their spans.
    for (let k = 0; k < K; k++) {
        const d = drafts[k];
        if (d.kind !== "transition" || /^(rev\d|stop|hold|go)/.test(d.clip))
            continue;
        anchor[k] = anchor[k + 1] = 1;
    }
    // A loop can land short of half a drill step. Spread the difference
    // over the adjacent strides without moving the dot during the cue.
    if (input.landingReach) {
        for (let k = 1; k < K; k++) {
            if (!drafts[k].followTravel) continue;
            for (const b of [k, k + 1]) {
                const st = states[b - 1];
                if (steps.dot[b - 1] !== "foot" || st.type !== "move") continue;
                const { a, b: other, weight } = st.pick;
                const first = input.landingReach(a);
                const second = weight ? input.landingReach(other) : first;
                if (first === undefined || second === undefined) continue;
                const reach = first + (second - first) * weight;
                tx[b] = (-st.dx * reach) / st.d;
                tz[b] = (-st.dz * reach) / st.d;
                anchor[b] = 1;
            }
        }
    }
    // the correction at each boundary: raw offset minus target
    const cx = new Float64Array(K + 1);
    const cz = new Float64Array(K + 1);
    for (let k = 0; k <= K; k++) {
        cx[k] = ox[k] - tx[k];
        cz[k] = oz[k] - tz[k];
    }
    // A stop-and-go's stop and still count keep the correction they start
    // with, so the standing foot stays put. The go makes up the difference
    // by itself (pinned at its end), once the free foot lifts: the body is
    // back with the drill on the next count (`bodyAt`).
    for (const k of stopGos) {
        anchor[k] = anchor[k + 1] = anchor[k + 2] = 1;
        if (k + 3 <= K) anchor[k + 3] = 1;
        cx[k + 1] = cx[k + 2] = cx[k];
        cz[k + 1] = cz[k + 2] = cz[k];
    }
    let last = 0;
    for (let b = 1; b <= K; b++) {
        if (anchor[b]) {
            last = b;
            continue;
        }
        if (
            b - last >= MAX_ANCHOR_SPAN &&
            drafts[b - 1].kind === "loop" &&
            drafts[b].kind === "loop"
        ) {
            anchor[b] = 1;
            last = b;
        }
    }

    // 4. Events: one per transition step; consecutive loop or rest steps
    // with the same clip state merge, within one anchor span. Spans are
    // written as count clock values. Twice where the plan has live changes
    // (fork #1682): with each change's swap standing in for it, the events
    // played until it's built, and with the change itself. Neither merges
    // across where the two differ, so each change's events swap in whole.
    const nextAnchor = (from: number) => {
        let x = from + 1;
        while (x < K && !anchor[x]) x++;
        return Math.min(x, K);
    };
    // eslint-disable-next-line max-lines-per-function -- the merge rules, kept together
    const emit = (list: readonly Draft[], split: Uint8Array | null) => {
        const events: PlanEvent[] = [];
        let a = 0;
        let b = nextAnchor(0);
        for (let k = 0; k < K; k++) {
            if (k >= b) {
                a = b;
                b = nextAnchor(b);
            }
            const d = list[k];
            const heading = steps.heading[k];
            if (d.continued) {
                // the second step of a centered fade: the same fade, but in its
                // own correction span when an anchor splits the fade (the body
                // swings to the new direction during count 1)
                const fade = events[events.length - 1];
                if (fade && fade.a !== T[a])
                    events.push({
                        ...fade,
                        count: T[k],
                        heading,
                        baseX: ox[k],
                        baseZ: oz[k],
                        a: T[a],
                        b: T[b],
                        oaX: cx[a],
                        oaZ: cz[a],
                        obX: cx[b],
                        obZ: cz[b],
                    });
                continue;
            }
            const isTransition = d.kind === "transition";
            const oneStep = isTransition || d.kind === "crossfade";
            const lastEvent = events[events.length - 1];
            // The correction is constant across this step (the offset doesn't
            // change between its anchors): then a span change doesn't matter.
            const sameSpan =
                lastEvent &&
                (lastEvent.a === T[a] ||
                    (lastEvent.b === T[a] &&
                        isFlatSpan(lastEvent) &&
                        cx[a] === lastEvent.obX &&
                        cz[a] === lastEvent.obZ &&
                        cx[b] === cx[a] &&
                        cz[b] === cz[a]));
            const mergeable =
                !oneStep &&
                !d.followTravel &&
                !lastEvent?.followTravel &&
                !split?.[k] &&
                lastEvent &&
                lastEvent.kind === d.kind &&
                sameSpan &&
                lastEvent.clip === d.clip &&
                lastEvent.clip2 === d.clip2 &&
                lastEvent.rate === d.rate &&
                lastEvent.foot === d.foot &&
                lastEvent.prep === (d.prep ?? null) &&
                Math.abs(lastEvent.heading - heading) < 1e-9 &&
                Math.abs(lastEvent.weight - d.weight) < 1e-6 &&
                typeof lastEvent.legYaw === "number" &&
                typeof d.legYaw === "number" &&
                Math.abs(lastEvent.legYaw - d.legYaw) < 1e-6 &&
                inPhase(lastEvent, d) &&
                Math.abs(lastEvent.baseX - ox[k]) < 1e-9 &&
                Math.abs(lastEvent.baseZ - oz[k]) < 1e-9;
            if (mergeable) {
                if (lastEvent.a !== T[a]) {
                    // extend the event's flat span
                    lastEvent.b = T[b];
                    lastEvent.obX = cx[b];
                    lastEvent.obZ = cz[b];
                }
                continue;
            }
            const event: PlanEvent = {
                count: T[k],
                rate: d.rate,
                heading,
                foot: d.foot,
                kind: d.kind,
                clip: d.clip,
                clip2: d.clip2,
                weight: d.weight,
                legYaw: d.legYaw,
                ...(d.followTravel ? { followTravel: true } : {}),
                phaseStart: d.phaseStart,
                root: d.root,
                prep: d.prep ?? null,
                handoff: d.handoff ?? false,
                fadeStart: d.fadeStart ?? T[k],
                fadeEnd: d.fadeEnd ?? T[k + 1],
                baseX: isTransition ? positions[k * 2] + ox[k] : ox[k],
                baseZ: isTransition ? positions[k * 2 + 1] + oz[k] : oz[k],
                a: T[a],
                b: T[b],
                oaX: cx[a],
                oaZ: cz[a],
                obX: cx[b],
                obZ: cz[b],
            };
            if (d.live)
                event.live = {
                    name: d.live.name,
                    dX: d.live.dX,
                    dZ: d.live.dZ,
                };
            events.push(event);
        }
        return events;
    };
    const liveAt: number[] = [];
    for (let k = 0; k < K; k++) if (drafts[k].live) liveAt.push(k);
    let events: PlanEvent[];
    let sites: LiveSite[] | null = null;
    if (liveAt.length === 0) events = emit(drafts, null);
    else {
        // where each change and its swap differ: its own step, and the old
        // move's last step when the swap is centered on the boundary
        const split = new Uint8Array(K + 1);
        const swapped = drafts.slice();
        const spans: [number, number][] = [];
        for (const k of liveAt) {
            const { swap, centered } = drafts[k].live!;
            if (centered) {
                swapped[k - 1] = swap;
                swapped[k] = { ...swap, continued: true };
            } else swapped[k] = swap;
            const first = centered ? k - 1 : k;
            split[first] = split[k + 1] = 1;
            spans.push([T[first], T[k + 1]]);
        }
        events = emit(swapped, split);
        const built = emit(drafts, split);
        sites = [];
        let i = 0;
        let j = 0;
        for (const [from, to] of spans) {
            while (events[i].count < from) i++;
            while (built[j].count < from) j++;
            const at = i;
            const live: PlanEvent[] = [];
            while (i < events.length && events[i].count < to) i++;
            while (j < built.length && built[j].count < to)
                live.push(built[j++]);
            const change = live[live.length - 1];
            sites.push({
                clip: change.clip,
                row: eventRows(change)[0],
                from,
                to,
                at,
                standIn: i - at,
                live,
            });
        }
    }
    return {
        events,
        ...(sites ? { sites } : {}),
        counts: input.positions.length / 2,
        headings,
        turnSpan: input.turnSpan ?? null,
        ...(input.travel ? { travel: input.travel } : {}),
        ...(needsTurns ? { needsTurns: true } : {}),
    };
}

/**
 * Where the whole performer faces at count clock `c` (radians about +Y):
 * the plan's headings at the count boundaries, turning the short way
 * between them, or the way the path points while they face their travel.
 */
export function headingAt(plan: MarcherPlan, c: number): number {
    const own = plan.travel?.at(c) ?? null;
    if (own === null) return headingFrom(plan.headings, c, plan.turnSpan);
    // an instant turn out of it snaps at the end of the count, as from any facing
    const k = Math.floor(c);
    const span = plan.turnSpan?.[k + 1] ?? 1;
    if (span <= 0 || span >= 1 || c - k <= 1 - span) return own;
    // The way round is chosen as the snap starts: chosen again as the path bends, it could flip
    const start = plan.travel?.at(k + 1 - span) ?? own;
    const from = start + angleDelta(start, own);
    const to = start + angleDelta(start, plan.headings[k + 1]);
    return from + (to - from) * snapped(c - k, span);
}

/** Index of the event covering count clock `c`, starting the search at `hint`. */
export function eventIndexAt(plan: MarcherPlan, c: number, hint = 0): number {
    const ev = plan.events;
    if (ev.length === 0) return -1;
    let i = Math.min(Math.max(hint, 0), ev.length - 1);
    if (c >= ev[i].count && (i + 1 >= ev.length || c < ev[i + 1].count))
        return i;
    // binary search: the last event with count <= c
    let lo = 0;
    let hi = ev.length - 1;
    if (c < ev[0].count) return 0;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ev[mid].count <= c) lo = mid;
        else hi = mid - 1;
    }
    i = lo;
    return i;
}

/**
 * Where the body is at count clock `c`, given the drill position then
 * (`drillX`, `drillZ`). Writes x, z into `out`.
 */
export function bodyAt(
    manifest: Manifest,
    plan: MarcherPlan,
    index: number,
    c: number,
    drillX: number,
    drillZ: number,
    out: { x: number; z: number },
): void {
    const e = plan.events[index];
    if (!e) {
        out.x = drillX;
        out.z = drillZ;
        return;
    }
    // a go catches up from the lift of the free foot, easing in and out
    const from = e.handoff ? e.fadeStart : e.a;
    const span = e.b - from;
    let t = span > 0 ? Math.min(Math.max((c - from) / span, 0), 1) : 0;
    if (e.handoff) t = t * t * (3 - 2 * t);
    let cx = -(e.oaX + (e.obX - e.oaX) * t);
    let cz = -(e.oaZ + (e.obZ - e.oaZ) * t);
    if (e.kind === "transition" && e.root) {
        const u = Math.min(Math.max((c - e.count) * e.rate, 0), 1);
        const [rx, rz] = rootAt(manifest, e.root, u);
        if (!e.handoff && e.a === e.count && span * e.rate <= 1 + 1e-9) {
            // A change that makes up its own difference from the drill does
            // it as it travels, not evenly over the count: a body that
            // stays put and then goes (a reversal) would otherwise be taken
            // out toward the dot and brought back.
            t = rootProgress(manifest, e.root, u);
            cx = -(e.oaX + (e.obX - e.oaX) * t);
            cz = -(e.oaZ + (e.obZ - e.oaZ) * t);
        }
        const cos = Math.cos(e.heading);
        const sin = Math.sin(e.heading);
        out.x = e.baseX + rx * cos + rz * sin + cx;
        out.z = e.baseZ - rx * sin + rz * cos + cz;
    } else {
        out.x = drillX + e.baseX + cx;
        out.z = drillZ + e.baseZ + cz;
    }
}

/**
 * Gives a live change's transition (`PlanEvent.live`) its root travel from
 * the built clip's manifest entry, and ends its correction where that travel
 * leaves the body: as `planMarcher` would have planned it with the clip
 * built. False while the clip isn't in the manifest. Done once per event.
 */
export function resolveLive(manifest: Manifest, e: PlanEvent): boolean {
    if (e.root || !e.live) return true;
    if (!manifestIndex(manifest).byName.has(e.live.name)) return false;
    const pair = soloPair(manifest, e.live.name);
    const [rx, rz] = rootAt(manifest, pair, 1);
    const cos = Math.cos(e.heading);
    const sin = Math.sin(e.heading);
    e.obX += rx * cos + rz * sin - e.live.dX;
    e.obZ += -rx * sin + rz * cos - e.live.dZ;
    e.root = pair;
    return true;
}

/**
 * `plan` with the live changes `use` picks played (resolved, `resolveLive`)
 * and the swap standing in for the rest. A change whose clip isn't in the
 * manifest yet keeps its swap. Returns `plan` itself when none is picked.
 */
export function resolveSites(
    plan: MarcherPlan,
    manifest: Manifest,
    use: (site: LiveSite, index: number) => boolean,
): MarcherPlan {
    const sites = plan.sites;
    if (!sites || sites.length === 0) return plan;
    let events: PlanEvent[] | null = null;
    let from = 0;
    sites.forEach((site, i) => {
        if (!use(site, i)) return;
        const change = site.live[site.live.length - 1];
        if (!resolveLive(manifest, change)) return;
        events ??= [];
        for (let k = from; k < site.at; k++) events.push(plan.events[k]);
        for (const e of site.live) events.push(e);
        from = site.at + site.standIn;
    });
    if (!events) return plan;
    const out: PlanEvent[] = events;
    for (let k = from; k < plan.events.length; k++) out.push(plan.events[k]);
    return { ...plan, events: out };
}

/** The bake row of `clip` with a prep landing on the platform at loop time `landing`. */
export function prepName(clip: string, landing: number): string {
    return `${clip}~prep${landing}`;
}

const MIRROR = "~mirror";

/**
 * The bake row of `clip` played off the right foot: baked from the clip's
 * mirrored partner (`mirrorClip.ts`), so slides and turns keep their travel
 * while the feet swap. It goes before any prep suffix.
 */
export function mirrorRow(clip: string): string {
    return clip + MIRROR;
}

/** Whether a row plays mirrored, and the row without the mirror marker. */
export function plainRow(row: string): { row: string; mirrored: boolean } {
    const i = row.indexOf(MIRROR);
    return i < 0
        ? { row, mirrored: false }
        : {
              row: row.slice(0, i) + row.slice(i + MIRROR.length),
              mirrored: true,
          };
}

/**
 * The rows an event plays: its clips, mirrored when its move stepped off
 * on the right foot, and as prep rows when it carries a prep step.
 */
export function eventRows(e: PlanEvent): [string, string | null] {
    const row = (c: string) => {
        const footed = e.foot === "right" ? mirrorRow(c) : c;
        return e.prep === null ? footed : prepName(footed, e.prep);
    };
    return [row(e.clip), e.clip2 ? row(e.clip2) : null];
}

/**
 * The rows `plan` plays that bake with the show: its events', and those its
 * built changes play around them (`MarcherPlan.sites`), but not the changes'
 * own rows, which go in the pool as they're built (`livePool.ts`).
 */
export function* planRows(plan: MarcherPlan): Generator<string> {
    for (const e of plan.events) {
        const [a, b] = eventRows(e);
        yield a;
        if (b) yield b;
    }
    for (const site of plan.sites ?? [])
        for (let i = 0; i < site.live.length - 1; i++) {
            const [a, b] = eventRows(site.live[i]);
            yield a;
            if (b) yield b;
        }
}

/** Every row a set of plans bakes with the show (`planRows`). */
export function plannedClips(plans: Iterable<MarcherPlan>): Set<string> {
    const out = new Set<string>();
    for (const p of plans) for (const r of planRows(p)) out.add(r);
    return out;
}
