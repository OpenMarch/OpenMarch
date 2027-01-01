/**
 * TEMPORARY (see ../README.md). What the scrub page shows, as its query
 * string says it, and the Horn/Equipment event that plays it: the same
 * event a Position cue makes in a show (`hornChannel.ts`), so the page
 * bakes and plays the rows a show would.
 */
import {
    cueLibraryValue,
    CUE_ALIAS_SETTINGS,
    currentCueValueId,
    type CueSegment,
} from "@openmarch/core";
import {
    GUARD_FAMILIES,
    guardMoveIn,
    holdOf,
    type GuardFamilyId,
    type HoldRef,
} from "@/view3d/core/guard";
import { peakOf, tossNumber } from "@/view3d/core/guard/arc";
import { frameOf } from "@/view3d/core/guard/frame";
import type { GuardMove } from "@/view3d/core/guard/move";
import { balancePoint } from "@/view3d/core/guard/pose";
import {
    naturalCounts,
    naturalSeconds,
    playedLength,
    sampleMove,
    tossNumberOf,
    type MoveContext,
    type MoveSample,
} from "@/view3d/core/guard/sample";
import { HOLD_STATES, type Hold } from "@/view3d/core/instruments/holds";
import {
    familyHornEvents,
    familyRef,
} from "@/view3d/core/marchers/equipmentSpans";
import {
    hornEventAt,
    planHornChannel,
    type HornEvent,
} from "@/view3d/core/marchers/hornChannel";
import { loweredEvents } from "@/view3d/core/guard/lowered";
import {
    planLowerBody,
    type LowerBodyPlan,
} from "@/view3d/core/marchers/lowerBody";
import type { MarcherPlan } from "@/view3d/core/marchers/planner";

/** The Lower body values, by the end of their ids. */
export const LEGS = [
    "neutral",
    "position",
    "plie",
    "kneel",
    "lunge",
    "barLunge",
    "rondDeJambe",
] as const;
export type Legs = (typeof LEGS)[number];

export const FEET = ["stand", "inPlace", "forward"] as const;
export type Feet = (typeof FEET)[number];
export const VIEWS = ["both", "front", "side"] as const;
export type View = (typeof VIEWS)[number];
export const ZOOMS = ["fit", "close"] as const;
/** What the views frame: the whole move from the ground up, or the hands' height. */
export type Zoom = (typeof ZOOMS)[number];
/** The slider's steps, counts. */
export const STEPS = [0.5, 0.25] as const;

export interface ScrubState {
    piece: GuardFamilyId;
    /** A move's id ("rifle.toss") or a position ("rifle.vertical", "up"). */
    move: string;
    /** The position the performer is in before a move; the position a change starts in. */
    from: HoldRef;
    /**
     * The position a move without an end position of its own (a spin)
     * settles into, when another arrives as its cue ends; null for the one
     * underneath. Ignored for a toss, which is caught in its own, and for a
     * change of position.
     */
    to: HoldRef | null;
    /** Counts: a move's cue length (a toss: from its release to its catch), or how long a change of position takes. */
    length: number;
    /** A toss's number: its whole turns in the air, 1 to 10. */
    turns: number;
    /**
     * The same move again, this many counts after the first one ends (0:
     * on the count of its catch); null for one move.
     */
    again: number | null;
    /**
     * A momentary position after the move: this position for two counts,
     * from two counts after the move ends; null for none. From the query
     * string only (`then=rifle.leftFlat`), for a sheet of what follows a
     * catch.
     */
    then: HoldRef | null;
    bpm: number;
    /** Counts from the first click; negative in a move's prep. */
    t: number;
    view: View;
    feet: Feet;
    /** What the lower body holds, for a performer who stands. */
    legs: Legs;
    /** Its settings, as `direction:135,foot:left`; the value's own defaults for the rest. */
    legsSet: string;
    /** The count from the first click a Lower body cue brings it in on; null for in it all along. */
    legsAt: number | null;
    step: number;
    zoom: Zoom;
}

/** The count clock of the first click: even, so the feet start a cycle on it. */
export const BASE_COUNT = 8;
/** An 8-to-5 step, meters. */
export const STEP_M = 0.5715;
export const FT = 0.3048;

export const PIECES = Object.keys(GUARD_FAMILIES) as GuardFamilyId[];

/** The moves of `piece`, from the registry. */
export const movesOf = (piece: GuardFamilyId): string[] =>
    Object.keys(GUARD_FAMILIES[piece].moves);

/**
 * The positions of `piece`: the registry's, then the horn states that
 * aren't one of them under another name.
 */
export function positionsOf(piece: GuardFamilyId): HoldRef[] {
    const ids = Object.keys(GUARD_FAMILIES[piece].positions) as HoldRef[];
    // named as a show's events name them (`familyRef`), so the page's rows have the names a show's do
    const named = new Set(ids.map((id) => familyRef(piece, id)));
    return [...ids, ...HOLD_STATES.filter((s) => !named.has(s))];
}

const pick = <T extends string>(
    all: readonly T[],
    v: string | null,
    d: T,
): T => (all.includes(v as T) ? (v as T) : d);
const numberOr = (v: string | null, d: number, min: number, max: number) => {
    const n = v === null || v === "" ? NaN : Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};

const BUILTIN = "builtin:";
/**
 * A move's or position's id as it is named today: a link saved before a
 * rename (`rifle.present`, `rifle.toss1`) still opens the same thing
 * (`CUE_VALUE_ALIASES`).
 */
const currentId = (id: string | null): string | null =>
    id === null ? null : currentCueValueId(BUILTIN + id).slice(BUILTIN.length);

/** Keep the input and saved link at the same number the selected toss plays. */
export function scrubTurns(
    piece: GuardFamilyId,
    id: string,
    setting: unknown,
): number {
    const move = guardMoveIn(id, piece);
    return move ? tossNumberOf(move, setting) : tossNumber(setting);
}

/** The state a query string names; anything missing or unknown takes its default. */
export function parseState(search: string): ScrubState {
    const q = new URLSearchParams(search);
    // sheet.mjs infers the piece from the move prefix when --piece is omitted.
    const requested = q.get("piece");
    const piece =
        requested === "swing" ? "swingFlag" : pick(PIECES, requested, "rifle");
    const positions = positionsOf(piece);
    const moves = movesOf(piece);
    const move = pick(
        [...moves, ...positions],
        currentId(q.get("move")),
        moves[0] ?? positions[0],
    );
    const to = currentId(q.get("to")) as HoldRef | null;
    // what an old id said with its name: the double toss was a 2
    const stored = CUE_ALIAS_SETTINGS[BUILTIN + q.get("move")]?.turns;
    const again = q.get("again");
    const from = pick(positions, currentId(q.get("from")), positions[0]);
    const turns = scrubTurns(piece, move, q.get("turns") ?? stored);
    const bpm = numberOr(q.get("bpm"), 120, 30, 300);
    return {
        piece,
        move,
        from,
        to: to !== null && positions.includes(to) ? to : null,
        // `length=natural`: the length the toss's number takes at the tempo
        length:
            q.get("length") === "natural"
                ? (naturalLength({ piece, move, from, turns, bpm }) ?? 2)
                : numberOr(q.get("length"), 2, 0.5, 64),
        turns,
        again:
            again === null || again === "" ? null : numberOr(again, 0, 0, 16),
        then: positions.includes(currentId(q.get("then")) as HoldRef)
            ? (currentId(q.get("then")) as HoldRef)
            : null,
        bpm,
        t: numberOr(q.get("t"), 0, -16, 128),
        view: pick(VIEWS, q.get("view"), "both"),
        feet: pick(FEET, q.get("feet"), "stand"),
        legs: pick(LEGS, q.get("legs"), "neutral"),
        legsSet: q.get("legsSet") ?? "",
        legsAt:
            q.get("legsAt") === null
                ? null
                : numberOr(q.get("legsAt"), 0, -4, 64),
        step: q.get("step") === "0.25" ? 0.25 : 0.5,
        zoom: pick(ZOOMS, q.get("zoom"), "fit"),
    };
}

/** The query string that names `s`. */
export function stateSearch(s: ScrubState): string {
    const q = new URLSearchParams({
        piece: s.piece,
        move: s.move,
        from: s.from,
        length: String(s.length),
        bpm: String(s.bpm),
        t: String(Math.round(s.t * 1000) / 1000),
        view: s.view,
    });
    if (s.to !== null) q.set("to", s.to);
    if (s.turns !== 1) q.set("turns", String(s.turns));
    if (s.again !== null) q.set("again", String(s.again));
    if (s.then !== null) q.set("then", s.then);
    if (s.feet !== "stand") q.set("feet", s.feet);
    if (s.legs !== "neutral") q.set("legs", s.legs);
    if (s.legsSet !== "") q.set("legsSet", s.legsSet);
    if (s.legsAt !== null) q.set("legsAt", String(s.legsAt));
    if (s.step !== 0.5) q.set("step", String(s.step));
    if (s.zoom !== "fit") q.set("zoom", s.zoom);
    return `?${q.toString()}`;
}

/** What the page says of a toss: its number, how long it is in the air and how high it goes. */
export interface TossFacts {
    /** Its number: whole turns in the air. */
    turns: number;
    /** Counts from its release to its catch. */
    length: number;
    /** The length a toss of its number takes at this tempo (`naturalCounts`). */
    natural: number;
    /** Counts from the first click to its catch: the release is count 0. */
    catchAt: number;
    /** Where its balance point peaks, meters above the ground, as baked. */
    peak: number;
    /** Where its number peaks by the table (`TOSS_PEAK`). */
    tablePeak: number;
    /** The seconds it is in the air as cued, and the seconds a toss of its number takes. */
    seconds: number;
    naturalSeconds: number;
    /** What is unreal about the cued time, or null: under 0.6 or over 1.6 times the natural time. */
    warning: string | null;
    /** Its height's nudge step, -2 to 2: what its row was baked at (`nudgeStep`). */
    nudge: number;
}

/** A cued time in the air under this share of the natural one is faster than a real toss; over the other, it hangs. */
const REAL_TOSS: readonly [number, number] = [0.6, 1.6];

/**
 * The length `turns` of `move` takes at `bpm` out of `from`: a toss's
 * natural length (`naturalCounts`). Null for anything but a toss.
 */
export function naturalLength(
    s: Pick<ScrubState, "piece" | "move" | "from" | "turns" | "bpm">,
): number | null {
    const move = guardMoveIn(s.move, s.piece);
    if (!move?.air) return null;
    return naturalCounts(
        move,
        {
            from: holdOf(s.piece, s.from),
            to: holdOf(s.piece, (move.ends ?? s.from) as HoldRef),
            turns: s.turns,
        },
        60 / s.bpm,
    );
}

export interface ScrubPlan {
    kind: "move" | "change" | "hold";
    piece: GuardFamilyId;
    /**
     * What the Horn/Equipment channel plays, in a show's count clock: for a
     * move, the events the planner makes of its cue (and of the same cue
     * again, with `again`), named as the piece names them.
     */
    events: HornEvent[];
    /** What the legs do, for a performer who stands (`planLowerBody`); null for nothing. */
    legs: LowerBodyPlan | null;
    /** The first and last count the page scrubs, from the first click. */
    start: number;
    end: number;
    move: GuardMove | null;
    /** What the sampler says of count `t`: in the air, each hand on the piece. Null for a position. */
    sample(t: number): MoveSample | null;
    /** The first toss's facts; null without a toss. */
    toss: TossFacts | null;
    /** Where the toss's number peaks by the table, meters above the ground: the orange line. Null without a toss. */
    peak: number | null;
    /** The highest either end of the piece gets, meters, for framing. */
    top: number;
}

/** How high each end of the piece is, meters, for a hold's instrument frame. */
function endsOf(piece: GuardFamilyId, inst: Hold["instrument"]) {
    // generous: the longest piece is the flag, 1.23 m above its origin and
    // 0.6 m below; a swing flag's pole runs 1.26 m on from the fist
    const reach =
        piece === "flag"
            ? [-0.6, 1.23]
            : piece === "swingFlag" || piece === "doubleSwingFlag"
              ? [-0.06, 1.26]
              : [-0.35, 0.65];
    const f = frameOf(inst);
    return reach.map((z) => balancePoint(f, z)[1]);
}

type PlanInput = Pick<
    ScrubState,
    | "piece"
    | "move"
    | "from"
    | "to"
    | "length"
    | "turns"
    | "again"
    | "then"
    | "bpm"
    | "feet"
    | "legs"
    | "legsSet"
    | "legsAt"
>;

/** The cue value that names hold `ref`: a guard position's, or the horn value of a hold state. */
const valueOf = (ref: HoldRef): string =>
    ref === "up"
        ? "builtin:horn.up"
        : ref === "carry"
          ? "builtin:horn.down"
          : ref === "trail"
            ? "builtin:horn.trail"
            : BUILTIN + ref;

/** The facts of `move`, a toss, played with `ctx` at `secondsPerCount`. */
function tossFacts(
    move: GuardMove,
    ctx: MoveContext,
    secondsPerCount: number,
): TossFacts {
    const { length } = ctx;
    const balance = move.air!.balance;
    let peak = -Infinity;
    for (let i = 0; i <= 400; i++)
        peak = Math.max(
            peak,
            balancePoint(
                frameOf(
                    sampleMove(move, ctx, (length * i) / 400).hold.instrument,
                ),
                balance,
            )[1],
        );
    // the number it plays: no higher than the piece's own table goes
    const turns = tossNumberOf(move, ctx.turns);
    const seconds = length * secondsPerCount;
    const natural = naturalSeconds(move, ctx);
    const share = seconds / natural;
    return {
        turns,
        length,
        natural: naturalCounts(move, ctx, secondsPerCount),
        catchAt: length,
        peak,
        tablePeak: peakOf(turns, move.air?.peaks),
        seconds,
        naturalSeconds: natural,
        warning:
            share < REAL_TOSS[0]
                ? "faster than a real toss"
                : share > REAL_TOSS[1]
                  ? "hangs longer than a real toss"
                  : null,
        nudge: ctx.nudge ?? 0,
    };
}

/**
 * The Position segments of a move's cue (its value `value`, played `length`
 * counts) out of position `from`, as the compile gives them for that cue on
 * count `BASE_COUNT`: the position underneath, the move, the same move
 * again with `again`, then `then` or the position `to`.
 */
function moveSegments(
    s: PlanInput,
    value: string,
    length: number,
    from: HoldRef,
    to: HoldRef,
): CueSegment[] {
    const settings = { turns: s.turns };
    const segment = (
        at: number,
        until: number,
        kind: CueSegment["kind"],
        v: string,
        cueId: number | null,
    ): CueSegment => ({
        from: at,
        to: until,
        kind,
        value: v,
        label: "",
        settings: kind === "momentary" ? settings : {},
        cueId,
    });
    const first = BASE_COUNT + length;
    const second = s.again === null ? null : first + s.again;
    const last = second === null ? first : second + length;
    const under = valueOf(from);
    return [
        segment(0, BASE_COUNT, "lasting", under, 1),
        segment(BASE_COUNT, first, "momentary", value, 2),
        ...(second !== null && second > first
            ? [segment(first, second, "lasting", under, 1)]
            : []),
        ...(second !== null
            ? [segment(second, last, "momentary", value, 3)]
            : []),
        // a momentary position two counts after the move, for two counts, as the compile gives one
        ...(s.then !== null
            ? [
                  segment(last, last + 2, "lasting", under, 1),
                  {
                      ...segment(
                          last + 2,
                          last + 2,
                          "transition",
                          valueOf(s.then),
                          5,
                      ),
                      snap: true,
                  },
                  {
                      ...segment(
                          last + 2,
                          last + 4,
                          "momentary",
                          valueOf(s.then),
                          5,
                      ),
                      settings: {},
                  },
                  segment(last + 4, last + 64, "lasting", under, 1),
              ]
            : // the position underneath going on, or another arriving as the cue ends
              to === from
              ? [segment(last, last + 64, "lasting", under, 1)]
              : [segment(last, last + 64, "lasting", valueOf(to), 4)]),
    ];
}

/**
 * The plan of `move` out of position `from`: its events as the planner
 * makes them of a Position cue on count `BASE_COUNT` (`planHornChannel`),
 * so the page shows what a show would. With `again`, the same cue a second
 * time that many counts after the first ends. A move without an end
 * position settles into `to`, arriving on the click its cue ends.
 */
function movePlan(
    s: PlanInput,
    move: GuardMove,
    from: HoldRef,
    to: HoldRef,
): BasePlan {
    const length = playedLength(move, s.length);
    const secondsPerCount = 60 / s.bpm;
    const segments = moveSegments(s, BUILTIN + move.id, length, from, to);
    const events = familyHornEvents(
        planHornChannel(segments, {
            defaultState: from,
            secondsPerCount: () => secondsPerCount,
        }),
        s.piece,
    );
    const works = events.filter((e) => e.work);
    const ctxOf = (e: HornEvent): MoveContext => ({
        ...e.work!,
        from: holdOf(s.piece, e.fromState ?? e.state),
        to: holdOf(s.piece, e.state),
    });
    const sample = (t: number): MoveSample | null => {
        const c = BASE_COUNT + t;
        const e = events[hornEventAt(events, c)];
        return e.work && c < e.to
            ? sampleMove(move, ctxOf(e), c - e.work.release)
            : null;
    };
    const start = works[0].from - BASE_COUNT;
    // a count past the last move's end (or the last change's), to see that nothing moves after it
    const end = Math.max(...events.map((e) => e.to)) - BASE_COUNT + 1;
    let top = 0;
    for (let t = start; t <= end; t += 1 / 16) {
        const c = BASE_COUNT + t;
        const e = events[hornEventAt(events, c)];
        const held = sample(t)?.hold ?? holdOf(s.piece, e.state);
        top = Math.max(top, ...endsOf(s.piece, held.instrument));
    }
    const toss = move.air
        ? tossFacts(move, ctxOf(works[0]), secondsPerCount)
        : null;
    return {
        kind: "move",
        piece: s.piece,
        events,
        start,
        end,
        move,
        sample,
        toss,
        peak: toss?.tablePeak ?? null,
        top: Math.max(top, toss?.peak ?? 0, toss?.tablePeak ?? 0),
    };
}

/** The event `plan` plays at count `t` from the first click. */
export const eventAt = (plan: ScrubPlan, t: number): HornEvent =>
    plan.events[hornEventAt(plan.events, BASE_COUNT + t)];

/** The marching plan of a performer who stands on their dot. */
export const STANDS = [
    { kind: "rest", clip: "attention", count: 0 },
] as unknown as MarcherPlan["events"];

const STANDING = `${BUILTIN}posture.neutral`;

/** The Lower body segments of `s` as the compile gives them, and the counts its cue's change spans. */
function legsSegments(s: PlanInput): { segments: CueSegment[]; span: number } {
    const value = `${BUILTIN}posture.${s.legs}`;
    const settings = Object.fromEntries(
        s.legsSet
            .split(",")
            .map((part) => part.split(":"))
            .filter((part) => part.length === 2),
    ) as Record<string, string>;
    const span = (cueLibraryValue(value)?.defaultTransition ?? 2) - 1;
    const segment = (
        from: number,
        to: number,
        kind: CueSegment["kind"],
        v: string,
        cueId: number | null,
    ): CueSegment => ({
        from,
        to,
        kind,
        value: v,
        label: "",
        settings,
        cueId,
    });
    if (s.legs === "rondDeJambe") {
        const at = BASE_COUNT + (s.legsAt ?? 0);
        const end = at + s.length;
        return {
            segments: [
                segment(0, at, "lasting", STANDING, null),
                segment(at, end, "momentary", value, 9),
                segment(end, 512, "lasting", STANDING, null),
            ],
            span: 0,
        };
    }
    if (s.legsAt === null)
        return { segments: [segment(0, 512, "lasting", value, 9)], span };
    const at = BASE_COUNT + s.legsAt;
    return {
        segments: [
            segment(0, at - span, "lasting", STANDING, null),
            segment(at - span, at, "transition", value, 9),
            segment(at, 512, "lasting", value, 9),
        ],
        span,
    };
}

/** The events and scrub range of `s`, and what the legs do meanwhile. */
export function planOf(s: PlanInput): ScrubPlan {
    const plan = armsPlan(s);
    if (s.feet !== "stand") return { ...plan, legs: null };
    const { segments, span } = legsSegments(s);
    const legs = planLowerBody(
        plan.events,
        s.piece,
        (c) => (c * 60) / s.bpm,
        s.legs === "neutral" ? null : { segments, events: STANDS, lead: 0 },
    );
    if (s.legs === "neutral") return { ...plan, legs };
    const rond = s.legs === "rondDeJambe";
    const at = rond ? (s.legsAt ?? 0) : s.legsAt;
    return {
        ...plan,
        legs,
        events: [...loweredEvents(plan.events, s.piece, legs?.postures ?? [])],
        // the change into the posture too
        start: at === null ? plan.start : Math.min(plan.start, at - span),
        end:
            at === null
                ? plan.end
                : Math.max(plan.end, at + (rond ? s.length : 1)),
    };
}

type BasePlan = Omit<ScrubPlan, "legs">;

/** The events and scrub range of `s`, standing. */
function armsPlan(s: PlanInput): BasePlan {
    const from = familyRef(s.piece, s.from);
    const move = guardMoveIn(s.move, s.piece);
    if (move)
        return movePlan(
            s,
            move,
            s.from,
            s.to === null || move.ends !== undefined ? s.from : s.to,
        );
    const to = familyRef(s.piece, s.move as HoldRef);
    const tops = [
        ...endsOf(s.piece, holdOf(s.piece, from).instrument),
        ...endsOf(s.piece, holdOf(s.piece, to).instrument),
    ];
    const base = {
        piece: s.piece,
        move: null,
        sample: () => null,
        toss: null,
        peak: null,
        top: Math.max(...tops),
    };
    if (to === from)
        return {
            ...base,
            kind: "hold",
            events: [{ from: 0, to: 0, state: to, fromState: null }],
            start: 0,
            // nothing to scrub standing; marching, a few counts of feet
            end: s.feet === "stand" ? 0 : s.length,
        };
    return {
        ...base,
        kind: "change",
        events: [
            { from: 0, to: 0, state: from, fromState: null },
            {
                from: BASE_COUNT,
                to: BASE_COUNT + s.length,
                state: to,
                fromState: from,
            },
            {
                from: BASE_COUNT + s.length,
                to: BASE_COUNT + s.length,
                state: to,
                fromState: null,
            },
        ],
        start: 0,
        end: s.length,
    };
}

/** The heights the views show, meters: [bottom, top]. */
export function framingOf(plan: ScrubPlan, zoom: Zoom): [number, number] {
    // close: from the hips to a raised hand
    if (zoom === "close") return [0.7, 2.2];
    // the ground, the whole performer and the piece at its highest
    return [-0.3, Math.max(2.75, plan.top + 0.3)];
}

/** The Feet row `feet` plays, of the one height class the page draws. */
export const FEET_ROW: Record<Feet, string> = {
    stand: "attention",
    inPlace: "marktime",
    forward: "8to5",
};
