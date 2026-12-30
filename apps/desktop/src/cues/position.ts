/**
 * Position cues (ADR 0015 D-3; fork #1297): how a performer holds what they hold. Horns up, sticks
 * in, a flag at right shoulder, a rifle toss. A lasting cue sets a position from its count; a
 * momentary one (a spin, a toss) plays for its length. A value fits only the equipment it names,
 * so a cue is made for the selected performers holding that at its count.
 *
 * A numbered toss released on count c is caught on the click of c + its length. Its natural length
 * is the 3D View's (`naturalSeconds`): what its number's height takes, in whole counts at the
 * tempo of the counts it is in the air over. After a toss the performer stays in its catch
 * position until their next lasting cue, as the 3D View plays it (`positionAfter`). The rules
 * here are pure, so the commands, the menus, the lane and their tests read the same answers.
 */
import {
    CUE_LIBRARY,
    cueLibraryValue,
    cueSettingNumber,
    cueSettings,
    cueValueAt,
    currentCueValueId,
    heldAt,
    type CompiledCues,
    type CueSegment,
    type CueSettingField,
    type CueValue,
    type PerformerCarry,
} from "@openmarch/core";
import type {
    DatabaseCue,
    ModifiedCueArgs,
    NewCueArgs,
} from "@/db-functions/cues";
import {
    guardMoveOf,
    guardPositionOf,
    holdOf,
    isHoldState,
} from "@/view3d/core/guard";
import { naturalSeconds, wholeLoopCounts } from "@/view3d/core/guard/sample";
import {
    hornEventAt,
    planHorn,
    planHornChannel,
    type HornPlan,
    type HornEvent,
} from "@/view3d/core/marchers/hornChannel";
import {
    editedPerformers,
    emptyPlan,
    landOn,
    sameCueKind,
    type CueChange,
    type EquipmentSet,
} from "./equipment";

const PREFIX = "builtin:";

/** Every Position value in the library, in its order: horns, sticks, then flag, rifle and sabre. */
export const POSITION_VALUES: readonly CueValue[] = CUE_LIBRARY.filter(
    (v) => v.type === "position",
);

const KEYS: ReadonlySet<string> = new Set(
    POSITION_VALUES.map((v) => v.id.slice(PREFIX.length)),
);

/**
 * A Position value's key: "rifle.rightFlat" for `builtin:rifle.rightFlat`. An id the library has
 * renamed gives its new key. Null for anything else.
 */
export function positionKeyOf(valueId: string | null): string | null {
    if (!valueId?.startsWith(PREFIX)) return null;
    const key = currentCueValueId(valueId).slice(PREFIX.length);
    return KEYS.has(key) ? key : null;
}

/** The value id of the Position value `key`. */
export const positionValueId = (key: string): string => `${PREFIX}${key}`;

/** The Position values that fit someone holding any of `carries`, in the library's order. */
export const positionValuesFor = (
    carries: Iterable<PerformerCarry>,
): readonly CueValue[] => {
    const held = new Set(carries);
    return POSITION_VALUES.filter((v) => v.fits.some((c) => held.has(c)));
};

/** What each of `marcherIds` holds on `count`, each carry once. */
export const carriesAt = (
    compiled: CompiledCues,
    marcherIds: readonly number[],
    count: number,
): PerformerCarry[] => [
    ...new Set(marcherIds.map((id) => heldAt(compiled, id, count))),
];

/** Which of `marcherIds` the value fits on `count`: those holding the equipment it names. */
export function whoFits({
    compiled,
    valueId,
    marcherIds,
    count,
}: {
    compiled: CompiledCues;
    valueId: string;
    marcherIds: readonly number[];
    count: number;
}): number[] {
    const fits = cueLibraryValue(valueId)?.fits ?? [];
    return marcherIds.filter((id) =>
        fits.includes(heldAt(compiled, id, count)),
    );
}

/** The Position values that fit someone holding every one of `carries` (none for no carries). */
export const positionValuesForAll = (
    carries: Iterable<PerformerCarry>,
): readonly CueValue[] => {
    const held = [...new Set(carries)];
    if (held.length === 0) return [];
    return POSITION_VALUES.filter((v) => held.every((c) => v.fits.includes(c)));
};

/**
 * Of `marcherIds`, who cue `cue` can take: for a Position cue, those holding what its value names
 * on its count (`fits`), and the rest (`skipped`), whom the compile would leave out. Any other
 * cue takes everyone.
 */
export function splitByFit({
    compiled,
    cue,
    marcherIds,
    countOf,
    cues,
    showEnd,
    leastFor,
}: {
    compiled: CompiledCues;
    cue: Pick<DatabaseCue, "type" | "value" | "beatId"> &
        Partial<Pick<DatabaseCue, "id" | "length">>;
    marcherIds: readonly number[];
    countOf: (beatId: number) => number | undefined;
    /**
     * The show's cues and the count after its last: with them, a performer who has less room
     * there than the value's least length (`minLengthOf`) is skipped too. Their next cue would
     * cut it short of what it plays whole at.
     */
    cues?: readonly DatabaseCue[];
    showEnd?: number;
    /** A performer's own least length there (`leastLengthFor`); the library's when left out */
    leastFor?: (marcherId: number) => number;
}): { fits: number[]; skipped: number[] } {
    const count = countOf(cue.beatId);
    if (cue.type !== "position" || count === undefined)
        return { fits: [...marcherIds], skipped: [] };
    const leastOf = (id: number) =>
        cue.length == null ? 1 : (leastFor?.(id) ?? minLengthOf(cue.value));
    const fits = whoFits({
        compiled,
        valueId: cue.value,
        marcherIds,
        count,
    }).filter(
        (id) =>
            leastOf(id) <= 1 ||
            cues === undefined ||
            showEnd === undefined ||
            positionRoom({
                cues,
                marcherIds: [id],
                beatId: cue.beatId,
                exceptId: cue.id,
                countOf,
                showEnd,
            }) >= leastOf(id),
    );
    return { fits, skipped: marcherIds.filter((id) => !fits.includes(id)) };
}

/** What the 3D View's planner makes of each performer's Position segments, kept per compile. */
const PLANS = new WeakMap<CompiledCues, Map<number, HornPlan>>();

/** The tempo only times a snap, which no answer here reads. */
const PLAN_OPTIONS = {
    defaultState: "up",
    secondsPerCount: () => 0.5,
} as const;

/** The show's cues and where they start: what a compile hides under a momentary cue. */
export type CuesUnder = Pick<TossPlace, "cues" | "countOfBeat">;

/**
 * A performer's Position segments as if cue `cueId` weren't there. The compile shows nothing of
 * what is under a momentary cue: a lasting cue that starts during it shows only from its end. So
 * the counts the cue took are filled with what was underneath: the position before it, and from
 * each lasting cue of theirs that starts in them (`under`'s cues, that fit what they hold there),
 * that cue's. Without `under` they are left empty, which reads as the position before.
 */
function segmentsWithout(
    compiled: CompiledCues,
    marcherId: number,
    cueId: number,
    under?: CuesUnder,
): CueSegment[] {
    const out: CueSegment[] = [];
    for (const seg of compiled.segments(marcherId, "position")) {
        if (seg.cueId !== cueId) {
            out.push(seg);
            continue;
        }
        if (!under) continue;
        let below: CueSegment | undefined = out.findLast(
            (s) => s.kind === "lasting" || s.kind === "default",
        );
        let from = seg.from;
        const starts = under.cues
            .filter(
                (c) =>
                    c.type === "position" &&
                    c.length === null &&
                    c.id !== cueId &&
                    c.marcherIds.includes(marcherId),
            )
            .map((c) => ({ cue: c, at: under.countOfBeat.get(c.beatId) }))
            .filter(
                (c): c is { cue: DatabaseCue; at: number } =>
                    c.at !== undefined &&
                    c.at >= seg.from &&
                    c.at < seg.to &&
                    whoFits({
                        compiled,
                        valueId: c.cue.value,
                        marcherIds: [marcherId],
                        count: c.at,
                    }).length > 0,
            )
            .sort((a, b) => a.at - b.at);
        for (const { cue, at } of starts) {
            if (below && at > from) out.push({ ...below, from, to: at });
            below = {
                from: at,
                to: seg.to,
                kind: "lasting",
                value: currentCueValueId(cue.value),
                label: "",
                settings: cue.settings ?? {},
                cueId: cue.id,
            };
            from = at;
        }
        if (below) out.push({ ...below, from, to: seg.to });
    }
    return out;
}

interface PlayedPlan {
    readonly segments: readonly CueSegment[];
    readonly events: readonly HornEvent[];
}

/** What is worked out of a compiled show with one of its cues left out */
interface WithoutCue {
    /** By performer and cue left out */
    readonly plans: Map<string, PlayedPlan>;
    /** `leastLengthFor`'s answers, by value, performer, count and cue left out */
    readonly least: Map<string, number>;
}
const WITHOUT_CUE = new WeakMap<CompiledCues, WeakMap<object, WithoutCue>>();

/**
 * Kept per compile and the cues it is read with (`under`; the compile itself stands for none): a
 * drag or a menu asks the same of every performer on a cue again and again, and each plan is
 * the performer's whole show.
 */
function withoutCue(compiled: CompiledCues, under?: CuesUnder): WithoutCue {
    let byCues = WITHOUT_CUE.get(compiled);
    if (!byCues) WITHOUT_CUE.set(compiled, (byCues = new WeakMap()));
    const cues = under?.cues ?? compiled;
    let kept = byCues.get(cues);
    if (!kept)
        byCues.set(cues, (kept = { plans: new Map(), least: new Map() }));
    return kept;
}

/** A performer's Position segments, as if cue `withoutCueId` weren't there, and what is played of them. */
function planOf(
    compiled: CompiledCues,
    marcherId: number,
    withoutCueId?: number,
    under?: CuesUnder,
): PlayedPlan {
    if (withoutCueId === undefined)
        return {
            segments: compiled.segments(marcherId, "position"),
            events: wholePlanOf(compiled, marcherId).events,
        };
    const { plans } = withoutCue(compiled, under);
    const key = `${marcherId}:${withoutCueId}`;
    let plan = plans.get(key);
    if (!plan) {
        const segments = segmentsWithout(
            compiled,
            marcherId,
            withoutCueId,
            under,
        );
        plan = { segments, events: planHornChannel(segments, PLAN_OPTIONS) };
        plans.set(key, plan);
    }
    return plan;
}

/**
 * Whether the change or move `event`, still going on `count`, has brought the performer to the
 * position it ends in by then. An event can run on past the count its position takes effect on:
 * - a spin settles for a count after its cue's end, and a position that arrives by that end takes
 *   effect on its own click (`HornWork.arrives`), inside the settle;
 * - a position with no counts before it (on a catch, or where a momentary cue ends) changes over
 *   a snap that starts on its click. The compile has the position from that click, so its
 *   segment starts where the change does; a change leading into a count is a `transition`
 *   segment, or ends before the next one starts.
 * A toss has arrived only at its catch, where its event ends.
 */
function arrivedBy(
    event: HornEvent,
    segments: readonly CueSegment[],
    count: number,
): boolean {
    if (event.work)
        return event.work.arrives !== undefined && count >= event.work.arrives;
    const segment = segments.find((s) => s.from <= count && count < s.to);
    return (
        segment !== undefined &&
        segment.kind !== "transition" &&
        segment.from === event.from
    );
}

/** The planner's whole answer for a performer's Position segments, kept per compile. */
function wholePlanOf(compiled: CompiledCues, marcherId: number): HornPlan {
    let plans = PLANS.get(compiled);
    if (!plans) PLANS.set(compiled, (plans = new Map()));
    let plan = plans.get(marcherId);
    if (!plan)
        plans.set(
            marcherId,
            (plan = planHorn(
                compiled.segments(marcherId, "position"),
                PLAN_OPTIONS,
            )),
        );
    return plan;
}

/**
 * The cues of `marcherId`'s that the 3D View leaves out for want of room to prepare (a parallel
 * toss needs half a count before its release, `GuardMove.minPrep`), each with the counts it
 * needs: nothing plays for them and the position underneath stays. It is the planner's own list
 * (`planHorn`'s `unplayed`), so the rule is written once. One case the planner can't see, since
 * it doesn't know pieces, is added here: the piece came into their hands inside that prep (the
 * 3D View drops the toss there too, `heldHornEvents`). The plan is made at one tempo, which only
 * times a snap.
 */
export function unpreparedCues(
    compiled: CompiledCues,
    marcherId: number,
): ReadonlyMap<number, number> {
    const out = new Map<number, number>();
    for (const left of wholePlanOf(compiled, marcherId).unplayed)
        if (left.cueId !== null) out.set(left.cueId, left.needs);
    const held = compiled.segments(marcherId, "equipment");
    for (const seg of compiled.segments(marcherId, "position")) {
        const needs = guardMoveOf(seg.value)?.minPrep ?? 0;
        if (seg.cueId === null || !(needs > 0) || out.has(seg.cueId)) continue;
        // the equipment they hold on its release: given to them how long before?
        const piece = held.findLast((h) => h.from <= seg.from);
        if (piece && piece.from > 0 && piece.from > seg.from - needs)
            out.set(seg.cueId, needs);
    }
    return out;
}

/**
 * The last lasting or default position of `segments` at or before `count`: what is underneath. A
 * spin that keeps going until the next cue is not one: they are in the position it started from.
 */
function lastingIn(
    segments: readonly CueSegment[],
    count: number,
): string | null {
    let under: string | null = null;
    for (const seg of segments) {
        if (seg.from > count) break;
        if (
            (seg.kind === "lasting" || seg.kind === "default") &&
            guardMoveOf(seg.value) === null
        )
            under = seg.value;
    }
    return under;
}

/** The last lasting or default value at or before `count`: what the compile has underneath. */
const compiledUnder = (
    compiled: CompiledCues,
    marcherId: number,
    count: number,
): string | null => lastingIn(compiled.segments(marcherId, "position"), count);

/** Where a performer is read: on a count, and without which cue (`positionAfter`). */
type PositionPlace = [
    compiled: CompiledCues,
    marcherId: number,
    count: number,
    withoutCueId?: number,
    under?: CuesUnder,
];

/**
 * `positionAfter` and `positionUnder`: they differ only on the count a position takes effect on
 * while the change to it still plays (`arrivedBy`), where `landed` says it has.
 */
function positionOn(
    landed: boolean,
    ...[compiled, marcherId, count, withoutCueId, under]: PositionPlace
): string | null {
    const { segments, events } = planOf(
        compiled,
        marcherId,
        withoutCueId,
        under,
    );
    const event = events[hornEventAt(events, count)];
    const going = event.fromState !== null && count < event.to;
    const arrived = landed && going && arrivedBy(event, segments, count);
    const ref = going && !arrived ? event.fromState! : event.state;
    if (!isHoldState(ref)) return `${PREFIX}${ref}`;
    // without that cue, the one that arrived isn't in the compile: the cue hides it
    if (arrived && withoutCueId !== undefined)
        return lastingIn(segments, count);
    const now = cueValueAt(compiled, marcherId, "position", count);
    // under a spin or a toss it's the position underneath
    return now !== null && guardMoveOf(now) === null && !isMomentaryOnly(now)
        ? now
        : compiledUnder(compiled, marcherId, count);
}

/**
 * The Position value a performer is in on `count`, as the 3D View plays it. It is the planner's
 * own answer (`planHornChannel`), so the rule is written once: a toss is caught in its move's end
 * position, and the performer stays there until their next lasting cue, whatever cue was
 * underneath the toss. In the air, and during a change leading into a count, they are still in
 * the position they came from; from the count a position takes effect on they are in it, also
 * right behind a spin or a toss, where the last of the move still plays (`arrivedBy`). Where the
 * planner holds a horn state (winds, a piece's default, a value with no pose yet), the compile's
 * value is the answer. `withoutCueId` reads it as if that cue weren't there: for a toss that is
 * being moved. With `under`, a lasting cue that starts during that cue counts from its own count
 * (`segmentsWithout`).
 */
export const positionAfter = (...place: PositionPlace): string | null =>
    positionOn(true, ...place);

/**
 * The position a spin or toss on `count` starts from: where the performer comes to that count in.
 * It is `positionAfter`, but for a position that takes effect on that very count behind another
 * move: the spin or toss plays over it, so they leave from where they were and settle into it.
 */
export const positionUnder = (...place: PositionPlace): string | null =>
    positionOn(false, ...place);

type NumberField = Extract<CueSettingField, { kind: "number" }>;

/** A toss's number field (`turns`, with its least, most and whole), or null for other values. */
export function tossTurnsField(valueId: string | null): NumberField | null {
    const value = valueId === null ? undefined : cueLibraryValue(valueId);
    const field = value?.settings?.find((f) => f.key === "turns");
    return field?.kind === "number" ? field : null;
}

/**
 * The number a cue's toss is thrown by: its own `turns`, else the value's default (an old id's, as
 * the double toss is a 2), kept inside the field's range. Null for a value without a number.
 */
export function tossNumberOf(
    cue: Pick<DatabaseCue, "value" | "settings">,
): number | null {
    const field = tossTurnsField(cue.value);
    if (!field) return null;
    return cueSettingNumber(
        field,
        cueSettings(cueLibraryValue(cue.value), cue.settings).turns,
    );
}

/**
 * Whether a value is something done, not a position held: a spin, a toss or a flourish. Its cue
 * starts momentary, at its natural length.
 */
export const isMove = (valueId: string): boolean =>
    cueLibraryValue(valueId)?.natural === "momentary";

/**
 * Whether a value is momentary only: a toss or a flourish, which always has a length. A spin's
 * cue may last instead: it keeps going until the performer's next lasting cue.
 */
export const isMomentaryOnly = (valueId: string): boolean => {
    const value = cueLibraryValue(valueId);
    return value?.natural === "momentary" && value.locked === true;
};

/**
 * The fewest counts a momentary cue of `valueId` plays whole at (`CueValue.minLength`: a sabre
 * flourish needs 3): the lane keeps a cue of it at least that long. 1 for every other value.
 */
export const minLengthOf = (valueId: string): number =>
    Math.max(1, cueLibraryValue(valueId)?.minLength ?? 1);

/**
 * The figures (the coordinator's call, 2026-12-14): moves that are one shape drawn once, which a
 * shorter cue doesn't play at all, only a twitch into their grips and back. A drop spin or a
 * double time is not one: any number of counts of it is that many turns. A named list, since the
 * move registry can't say it: the flutter and the flag's double time are both a one-count loop
 * that starts from the choke, and only one of them is a figure.
 */
const FIGURES: ReadonlySet<string> = new Set([
    "builtin:flag.cone",
    "builtin:flag.carve",
    "builtin:flag.flutter",
    "builtin:rifle.flourish",
    "builtin:sabre.flourish",
    "builtin:swing.circle",
    "builtin:swing.reverseCircle",
    "builtin:swing.lowSweep",
    "builtin:swing.overTop",
]);

/** Whether a value is a figure (`FIGURES`): its cue is kept long enough to draw it once. */
export const isFigure = (valueId: string): boolean =>
    FIGURES.has(currentCueValueId(valueId));

/**
 * The fewest counts a cue of `valueId` for `marcherId` on `count` is kept at: the library's
 * (`minLengthOf`), and for a figure the whole counts one figure takes over the position they are
 * actually in there (`wholeSpinCounts`: a flutter's 1, and 2 over overhead flat), which one
 * number in the library can't say. It is the planner's own line between a spin that turns and
 * one that is too short to (`shortCues`), not the value's starting length. `withoutCueId` leaves
 * the cue itself out of where they are.
 */
export function leastLengthFor(
    compiled: CompiledCues,
    {
        valueId,
        marcherId,
        count,
        withoutCueId,
        under,
    }: {
        valueId: string;
        marcherId: number;
        count: number | undefined;
        withoutCueId?: number;
        /** The show's cues, so a lasting cue under `withoutCueId` counts (`positionAfter`) */
        under?: CuesUnder;
    },
): number {
    const least = minLengthOf(valueId);
    if (!isFigure(valueId)) return least;
    const { least: kept } = withoutCue(compiled, under);
    const key = `${valueId}:${marcherId}:${count}:${withoutCueId}`;
    let whole = kept.get(key);
    if (whole === undefined) {
        whole =
            wholeLengthAt(compiled, {
                valueId,
                marcherId,
                count,
                withoutCueId,
                under,
                atLeast: least,
            }) ?? least;
        kept.set(key, whole);
    }
    return whole;
}

/** The longest cue a whole length is looked for at; past it the answer is the both-ends one */
const WHOLE_LENGTH_SEARCH = 32;

/**
 * The lasting position that takes effect for `marcherId` after count `start` and by count `end`:
 * the one a spin ending on `end` settles into (the planner absorbs its change). Their last
 * lasting cue starting in those counts that fits what they hold there; null for none, and
 * without the show's cues (`under`), which a compile hides under the spin itself.
 */
function arrivingBy(
    compiled: CompiledCues,
    marcherId: number,
    start: number,
    end: number,
    withoutCueId: number | undefined,
    under: CuesUnder | undefined,
): string | null {
    let latest: { at: number; value: string } | null = null;
    for (const cue of under?.cues ?? []) {
        if (
            cue.type !== "position" ||
            cue.length !== null ||
            // a spin that keeps going is no position to settle into
            isMove(cue.value) ||
            cue.id === withoutCueId ||
            !cue.marcherIds.includes(marcherId)
        )
            continue;
        const at = under!.countOfBeat.get(cue.beatId);
        if (at === undefined || at <= start || at > end) continue;
        if (latest && latest.at >= at) continue;
        if (
            whoFits({
                compiled,
                valueId: cue.value,
                marcherIds: [marcherId],
                count: at,
            }).length > 0
        )
            latest = { at, value: currentCueValueId(cue.value) };
    }
    return latest?.value ?? null;
}

/**
 * The fewest whole counts, `atLeast` or more, at which a cue of the spin or figure `valueId` for
 * `marcherId` on `count` turns one whole loop, as the 3D View plays it (`wholeLoopCounts`). The
 * loop depends on both ends: `from`, the position they come to its count in (a catch position
 * where they are staying in one, `positionUnder`), and `to`, the position that takes effect by
 * the cue's end (`arrivingBy`), or the one in effect on its count if none arrives. The end
 * depends on the length, so each length is tried against the position arriving by it: a rifle's
 * left spin out of right flat is 2 counts, into vertical arriving at its end 2 (1.5), into left
 * flat 2. Null for a value that is not a spin with a move.
 */
export function wholeLengthAt(
    compiled: CompiledCues,
    {
        valueId,
        marcherId,
        count,
        withoutCueId,
        under,
        atLeast = 1,
    }: Parameters<typeof leastLengthFor>[1] & { atLeast?: number },
): number | null {
    const from =
        count === undefined
            ? null
            : positionUnder(compiled, marcherId, count, withoutCueId, under);
    // what is in effect on its count: what they settle into where nothing arrives later
    const over =
        count === undefined
            ? null
            : positionAfter(compiled, marcherId, count, withoutCueId, under);
    const here = wholeSpinCounts({ valueId, from, to: over });
    if (here === null) return null;
    if (count !== undefined)
        for (let length = atLeast; length <= WHOLE_LENGTH_SEARCH; length += 1) {
            const to =
                arrivingBy(
                    compiled,
                    marcherId,
                    count,
                    count + length,
                    withoutCueId,
                    under,
                ) ?? over;
            if (length >= wholeSpinCounts({ valueId, from, to })!)
                return length;
        }
    return Math.max(atLeast, here);
}

/**
 * The cues of `marcherId`'s that the 3D View plays for less than one whole loop, each with the
 * whole counts one loop takes there: the spin changes into its grips and out again without
 * turning. The planner's own list (`planHorn`'s `short`), so the lane's too-short flag is what
 * the 3D View does: a figure under its least length, a drop spin over overhead flat at its usual
 * two counts, and a spin a later event cuts. The lane's own least-length math (`leastLengthFor`)
 * stays for what has to be answered before there is a plan: a drag's limit, a menu's lengths.
 */
export function shortCues(
    compiled: CompiledCues,
    marcherId: number,
): ReadonlyMap<number, number> {
    const out = new Map<number, number>();
    for (const { cueId, needs } of shortSpins(compiled, marcherId))
        out.set(cueId, needs);
    return out;
}

/**
 * `shortCues`, one by one, each with the count it starts on: a spin that keeps going plays again
 * after each toss laid over it, and only one of those stretches may be too short.
 */
export const shortSpins = (
    compiled: CompiledCues,
    marcherId: number,
): readonly { cueId: number; from: number; needs: number }[] =>
    wholePlanOf(compiled, marcherId).short.flatMap((spin) =>
        spin.cueId === null
            ? []
            : [
                  {
                      cueId: spin.cueId,
                      from: spin.release,
                      needs: Math.ceil(spin.needs - 1e-9),
                  },
              ],
    );

/**
 * The fewest counts Position cue `cue` is kept at on beat `beatId` (its own, or where it is being
 * moved to): the most any of its performers needs there (`leastLengthFor`), so the figure plays
 * whole for all of them.
 */
export function cueLeastLength(
    place: Pick<TossPlace, "compiled" | "countOfBeat" | "cues">,
    cue: Pick<DatabaseCue, "id" | "value" | "marcherIds">,
    beatId: number,
): number {
    const count = place.countOfBeat.get(beatId);
    return Math.max(
        minLengthOf(cue.value),
        ...cue.marcherIds.map((marcherId) =>
            leastLengthFor(place.compiled, {
                valueId: cue.value,
                marcherId,
                count,
                withoutCueId: cue.id,
                under: place,
            }),
        ),
    );
}

/**
 * The whole counts the spin or figure `valueId` needs to turn one whole loop over the position
 * `from`, as the 3D View plays it (`wholeLoopCounts`, which knows each move's changes and ways
 * in and out of a position): a cone or a carve 4, a flutter 1 and 2 over overhead flat, a flag's
 * double time 1 and 2 over a position it has a way for. `to` is the position it ends in where
 * another arrives by its end (`wholeLengthAt` finds it). Null for a value that is not a spin
 * with a move.
 */
export function wholeSpinCounts({
    valueId,
    from = null,
    to = from,
}: {
    valueId: string;
    from?: string | null;
    /** The position that takes effect by the cue's end; absent: the one it starts over */
    to?: string | null;
}): number | null {
    const move = guardMoveOf(valueId);
    if (move?.kind !== "spin") return null;
    const hold = (value: string | null) =>
        holdOf(move.family, guardPositionOf(value) ?? "up");
    return Math.ceil(
        wholeLoopCounts(move, { from: hold(from), to: hold(to) }) - 1e-9,
    );
}

/**
 * The natural length in counts of the spin or figure `valueId` over the position `from`: the
 * library's starting length, or more where one whole loop needs more there (`wholeSpinCounts`).
 * Never under the value's least length. Null for a value that is not a spin with a move.
 */
export function naturalSpinLength(at: {
    valueId: string;
    from?: string | null;
}): number | null {
    const whole = wholeSpinCounts(at);
    return whole === null
        ? null
        : Math.max(
              cueLibraryValue(at.valueId)?.defaultLength ?? 1,
              minLengthOf(at.valueId),
              whole,
          );
}

/**
 * The natural length in counts of the toss `valueId` thrown as a `turns`, from its release to its
 * catch: the 3D View's own time in the air (`naturalSeconds`), in whole counts as its `tossCounts`
 * takes them (never under one, an exact tie going to the fewer), so the lane offers the length the
 * toss looks right at. `secondsOfCount(k)` is how long the k-th count after the release lasts (0:
 * the release's own), so a toss over a tempo change is counted in real time. `from` is the
 * Position value the performer is in before it (their piece's default when it isn't one of that
 * piece's positions). Null for a value that is not a toss with a move, or without a tempo.
 */
export function naturalTossLength({
    valueId,
    turns,
    secondsOfCount,
    from = null,
}: {
    valueId: string;
    turns?: number;
    secondsOfCount: (k: number) => number;
    from?: string | null;
}): number | null {
    const move = guardMoveOf(valueId);
    if (!move?.air) return null;
    const start = guardPositionOf(from) ?? "up";
    const air = naturalSeconds(move, {
        from: holdOf(move.family, start),
        to: holdOf(move.family, (move.ends ?? start) as typeof start),
        turns,
    });
    let elapsed = 0;
    let last = 0;
    // a toss is a few seconds at most; the cap only guards a show with no tempo
    for (let k = 0; k < 256; k++) {
        const seconds = secondsOfCount(k);
        if (seconds > 0) last = seconds;
        if (!(last > 0)) return null;
        if (elapsed + last >= air) {
            const counts = k + (air - elapsed) / last;
            return Math.max(1, Math.ceil(counts - 0.5 - 1e-9));
        }
        elapsed += last;
    }
    return null;
}

/** What a toss's natural length is read from: the compiled show, its cues and its beats' lengths. */
export interface TossPlace {
    readonly compiled: CompiledCues;
    readonly cues: readonly DatabaseCue[];
    /** The compile's counts, in order: count `c` is `beatIds[c]`. */
    readonly beatIds: readonly number[];
    readonly countOfBeat: ReadonlyMap<number, number>;
    /** The show's beats, for each count's length in seconds */
    readonly beats: readonly {
        readonly id: number;
        readonly duration: number;
    }[];
}

/**
 * The natural length of the toss `valueId`, a `turns`, released by `marcherId` on beat `beatId`:
 * at the tempo of the counts from there on (past the show's last count, its last tempo), thrown
 * from the position they are in there. `withoutCueId` leaves that cue out of where they are (the
 * toss itself, when it is being moved). Null for a value that is not a toss with a move.
 */
export function naturalLengthAt(
    place: TossPlace,
    {
        beatId,
        marcherId,
        valueId,
        turns,
        withoutCueId,
    }: {
        beatId: number;
        marcherId: number;
        valueId: string;
        turns: number | null;
        withoutCueId?: number;
    },
): number | null {
    const at = place.countOfBeat.get(beatId);
    const from =
        at === undefined
            ? null
            : positionUnder(place.compiled, marcherId, at, withoutCueId, place);
    // a spin or figure: one whole loop from where they are into where they end, whatever the
    // tempo, and never under its starting length
    const spin = wholeLengthAt(place.compiled, {
        valueId,
        marcherId,
        count: at,
        withoutCueId,
        under: place,
        atLeast: Math.max(
            cueLibraryValue(valueId)?.defaultLength ?? 1,
            minLengthOf(valueId),
        ),
    });
    if (spin !== null) return spin;
    const durations = new Map(place.beats.map((b) => [b.id, b.duration]));
    // a beat past the stored counts: the show's last tempo
    const first = at ?? place.beatIds.length;
    return naturalTossLength({
        valueId,
        turns: turns ?? undefined,
        secondsOfCount: (k) =>
            durations.get(
                place.beatIds[Math.min(first + k, place.beatIds.length - 1)]!,
            ) ?? 0,
        from,
    });
}

const ROOM_TYPES: readonly string[] = ["position", "equipment"];

/**
 * How many counts a spin or toss for `marcherIds` starting on `beatId` has room for (fork #1297):
 * it ends no later than their next Position cue (the next lasting one is where its end edge stops,
 * the next momentary one would cut it in the air, `cueEdgeDrag`), their next change of piece
 * (after which it no longer fits them) and the show's last count. A count at least. `exceptId` is
 * the cue itself, left out.
 */
export function positionRoom({
    cues,
    marcherIds,
    beatId,
    exceptId,
    countOf,
    showEnd,
    types = ROOM_TYPES,
}: {
    cues: readonly DatabaseCue[];
    marcherIds: readonly number[];
    beatId: number;
    exceptId?: number;
    /** The cue types that end it: Position and Equipment; Equipment alone for a lasting cue's reach */
    types?: readonly string[];
    countOf: (beatId: number) => number | undefined;
    /** The count after the show's last */
    showEnd: number;
}): number {
    const start = countOf(beatId);
    if (start === undefined) return Infinity;
    const who = new Set(marcherIds);
    let end = showEnd;
    for (const other of cues) {
        if (other.id === exceptId) continue;
        if (!types.includes(other.type)) continue;
        if (!other.marcherIds.some((id) => who.has(id))) continue;
        const at = countOf(other.beatId);
        if (at !== undefined && at > start) end = Math.min(end, at);
    }
    return Math.max(1, end - start);
}

/** `length` counts, or as many as there is `room` for: a count at least. */
export const fitLength = (length: number, room: number): number =>
    Math.max(1, Math.min(length, room));

/**
 * A toss cue's natural length on beat `beatId` (its own by default), fitted to the room it has
 * there: what "at its natural length" means for a placed cue. One cue has one length, so it is
 * its first performer's. Null when its value is not a toss with a move.
 */
export function cueNaturalLength(
    place: TossPlace,
    cue: Pick<DatabaseCue, "id" | "value" | "settings" | "marcherIds">,
    {
        beatId,
        valueId = cue.value,
        turns = tossNumberOf(cue),
    }: { beatId: number; valueId?: string; turns?: number | null },
): { length: number; full: number } | null {
    const marcherId = cue.marcherIds[0];
    if (marcherId === undefined) return null;
    const full = naturalLengthAt(place, {
        beatId,
        marcherId,
        valueId,
        turns,
        withoutCueId: cue.id,
    });
    if (full === null) return null;
    const room = positionRoom({
        cues: place.cues,
        marcherIds: cue.marcherIds,
        beatId,
        exceptId: cue.id,
        countOf: (id) => place.countOfBeat.get(id),
        showEnd: place.beatIds.length,
    });
    // its least length wins over the room: cut shorter it wouldn't play at all, and a cue that
    // runs into the next one shows in the lane
    // A figure is its natural length or nothing: it is never cut to the room
    return {
        length: isFigure(valueId)
            ? full
            : Math.max(fitLength(full, room), minLengthOf(valueId)),
        full,
    };
}

/**
 * A move of Position cue `cue` (`change` names another beat and no length): a toss that was at
 * its natural length where it was gets its natural length where it lands, so a toss carried over
 * a tempo change still hangs as long as its number does, and a later number change still moves
 * its length. A length the designer set stays. Any other change comes back as it was.
 */
export function followNaturalLength(
    place: TossPlace,
    cue: DatabaseCue,
    change: CueChange,
): CueChange {
    if (
        cue.type !== "position" ||
        cue.length === null ||
        change.beatId === undefined ||
        change.beatId === cue.beatId ||
        change.length !== undefined
    )
        return change;
    const was = cueNaturalLength(place, cue, { beatId: cue.beatId });
    if (was?.length !== cue.length) return change;
    const next = cueNaturalLength(place, cue, { beatId: change.beatId });
    return next && next.length !== cue.length
        ? { ...change, length: next.length }
        : change;
}

/**
 * The length a new cue of `valueId` starts with: null (lasting) for a position, and for a toss or
 * spin its natural length (`natural`, null when it has none) or else the library's default.
 */
export function newPositionLength(
    valueId: string,
    natural: number | null,
): number | null {
    const value = cueLibraryValue(valueId);
    if (value?.natural !== "momentary") return null;
    return Math.max(natural ?? value.defaultLength ?? 1, minLengthOf(valueId));
}

const sameSettings = (
    a: Readonly<Record<string, unknown>>,
    b: Readonly<Record<string, unknown>>,
): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Setting Position `valueId` for `marcherIds` on `beatId`, as one undo step: a performer is in at
 * most one lasting and one momentary Position cue on a count, so they leave their other cue of
 * that kind there (a cue left with nobody is deleted). Then they join the cue there that does the
 * same (the value, its number and its length), or a new one is made. `length` null is lasting;
 * `turns` is a toss's number.
 */
export function planPositionSet({
    cues,
    valueId,
    turns,
    marcherIds,
    beatId,
    length,
    labelFor,
    relabelFor = labelFor,
}: {
    cues: readonly DatabaseCue[];
    valueId: string;
    turns?: number;
    marcherIds: readonly number[];
    beatId: number;
    length: number | null;
    labelFor: (marcherIds: readonly number[]) => string | null;
    relabelFor?: (marcherIds: readonly number[]) => string | null;
}): EquipmentSet {
    const plan = emptyPlan();
    if (marcherIds.length === 0) return plan;
    const field = tossTurnsField(valueId);
    const settings: Record<string, unknown> = field
        ? { turns: cueSettingNumber(field, turns) }
        : {};
    const target = landOn({
        cues,
        type: "position",
        beatId,
        length,
        sameKind: sameCueKind(length),
        value: valueId,
        matches: (c) =>
            currentCueValueId(c.value) === valueId &&
            c.length === length &&
            c.transition === null &&
            (field
                ? tossNumberOf(c) === settings.turns
                : sameSettings(c.settings, settings)),
        marcherIds,
        relabelFor,
        plan,
    });
    if (target) {
        const joined = editedPerformers(target, marcherIds, "add");
        if (joined)
            plan.modifiedCues.push({
                id: target.id,
                marcherIds: joined,
                label: relabelFor(joined),
            });
    } else
        plan.newCues.push({
            type: "position",
            beatId,
            value: valueId,
            settings,
            marcherIds: [...marcherIds],
            label: labelFor(marcherIds),
            ...(length !== null && { length }),
        });
    return plan;
}

/**
 * Setting Position `valueId` on `beatId` for several groups of performers, each with its own
 * length, as one undo step: where a selection's tosses differ in natural length (they throw from
 * different positions, or have different room), each length is a cue of its own. Each group is
 * set as `planPositionSet` sets it, one after another, and the plan is what changed in the end.
 */
export function planPositionSets({
    cues,
    valueId,
    turns,
    groups,
    beatId,
    labelFor,
    relabelFor = labelFor,
}: {
    cues: readonly DatabaseCue[];
    valueId: string;
    turns?: number;
    groups: readonly {
        readonly marcherIds: readonly number[];
        readonly length: number | null;
    }[];
    beatId: number;
    labelFor: (marcherIds: readonly number[]) => string | null;
    relabelFor?: (marcherIds: readonly number[]) => string | null;
}): EquipmentSet {
    let now: DatabaseCue[] = [...cues];
    const made: NewCueArgs[] = [];
    for (const { marcherIds, length } of groups) {
        const step = planPositionSet({
            cues: now,
            valueId,
            turns,
            marcherIds,
            beatId,
            length,
            labelFor,
            relabelFor,
        });
        const gone = new Set(step.deletedCueIds);
        const changed = new Map(step.modifiedCues.map((m) => [m.id, m]));
        now = now
            .filter((c) => !gone.has(c.id))
            .map((c) => {
                const change = changed.get(c.id);
                return change
                    ? {
                          ...c,
                          marcherIds: [...(change.marcherIds ?? c.marcherIds)],
                          label:
                              change.label === undefined
                                  ? c.label
                                  : change.label,
                      }
                    : c;
            });
        // groups differ in length, so a later one never joins a cue an earlier one made
        made.push(...step.newCues);
    }
    const plan = emptyPlan();
    const after = new Map(now.map((c) => [c.id, c]));
    for (const cue of cues) {
        const next = after.get(cue.id);
        if (!next) plan.deletedCueIds.push(cue.id);
        else if (next.marcherIds.join() !== cue.marcherIds.join())
            plan.modifiedCues.push({
                id: cue.id,
                marcherIds: next.marcherIds,
                label: next.label,
            });
    }
    plan.newCues.push(...made);
    return plan;
}

/** Whether a performer's lasting cue on `count` is a spin that keeps going, under any toss too. */
const keepsSpinning = (
    compiled: CompiledCues,
    marcherId: number,
    count: number,
): boolean => {
    const under = compiled
        .segments(marcherId, "position")
        .findLast(
            (s) =>
                s.from <= count &&
                (s.kind === "lasting" || s.kind === "default"),
        );
    return under?.kind === "lasting" && guardMoveOf(under.value) !== null;
};

/**
 * Whether every one of `marcherIds` is already in the lasting position `valueId` on `count`. A
 * toss or spin is never "already": it can be thrown again. Nor is the position under a spin that
 * keeps going: setting it is how the spin is stopped.
 */
export function positionAlready({
    compiled,
    valueId,
    marcherIds,
    count,
}: {
    compiled: CompiledCues;
    valueId: string;
    marcherIds: readonly number[];
    count: number;
}): boolean {
    if (isMove(valueId)) return false;
    return (
        marcherIds.length > 0 &&
        marcherIds.every(
            (id) =>
                positionAfter(compiled, id, count) === valueId &&
                !keepsSpinning(compiled, id, count),
        )
    );
}

/**
 * Whether the performers are in the lasting position `valueId` on `count` (`positionAlready`)
 * because a toss was caught in it, not because a cue put them there: the compile has another
 * position underneath for one of them.
 */
export const positionCaught = (at: {
    compiled: CompiledCues;
    valueId: string;
    marcherIds: readonly number[];
    count: number;
}): boolean =>
    positionAlready(at) &&
    at.marcherIds.some(
        (id) => compiledUnder(at.compiled, id, at.count) !== at.valueId,
    );

/** A toss's natural length for a value and number, on the cue's count; null when it has none. */
export type NaturalLength = (
    valueId: string,
    turns: number | null,
) => number | null;

/**
 * Changing what Position cue `cueId` sets to `valueId`, as one undo step. It keeps its count and
 * performers. Its number carries over to a value that takes one (inside that one's range) and is
 * dropped otherwise. A toss or spin starts with a length: a lasting position gets the new value's
 * starting length, and a cue that was at its natural length moves to the new natural one. A spin
 * that keeps going still does as another spin. A position that replaces a toss or spin lasts.
 * Nothing when the cue isn't a Position cue or
 * nothing changes.
 */
export function planPositionValue({
    cues,
    cueId,
    valueId,
    natural,
    least = minLengthOf,
    relabelFor,
}: {
    cues: readonly DatabaseCue[];
    cueId: number;
    valueId: string;
    natural: NaturalLength;
    /** The fewest counts the cue is kept at as that value (`cueLeastLength`); the library's when left out */
    least?: (valueId: string) => number;
    relabelFor: (marcherIds: readonly number[]) => string | null;
}): EquipmentSet {
    const plan = emptyPlan();
    const cue = cues.find((c) => c.id === cueId);
    const next = cueLibraryValue(valueId);
    if (!cue || cue.type !== "position" || next?.type !== "position")
        return plan;
    if (currentCueValueId(cue.value) === valueId) return plan;
    const field = tossTurnsField(valueId);
    const was = tossNumberOf(cue);
    const turns = field ? cueSettingNumber(field, was ?? field.default) : null;
    const settings: Record<string, unknown> = field ? { turns } : {};
    const wasNatural =
        cue.length !== null && natural(cue.value, was) === cue.length;
    const keepsGoing =
        cue.length === null && isMove(cue.value) && !isMomentaryOnly(valueId);
    const length = isMove(valueId)
        ? keepsGoing
            ? null
            : cue.length === null || wasNatural
              ? newPositionLength(valueId, natural(valueId, turns))
              : // a length the designer set stays, but never under what the new value needs
                Math.max(cue.length, least(valueId))
        : isMove(cue.value)
          ? null
          : cue.length;
    // A value that cuts takes no transition
    const transition =
        next.defaultTransition === undefined ? null : cue.transition;
    // Lasting to momentary or back: its performers leave their other cue of the new kind there
    if ((length === null) !== (cue.length === null))
        landOn({
            cues,
            type: "position",
            beatId: cue.beatId,
            length,
            sameKind: sameCueKind(length),
            value: valueId,
            matches: () => false,
            marcherIds: cue.marcherIds,
            except: cue.id,
            relabelFor,
            plan,
        });
    plan.modifiedCues.push({
        id: cue.id,
        value: valueId,
        settings,
        ...(length !== cue.length && { length }),
        ...(transition !== cue.transition && { transition }),
    });
    return plan;
}

/**
 * Throwing cue `cueId`'s toss by another number, as one undo step: `turns` is kept inside the
 * value's range and whole. A toss at its natural length moves to the new number's natural length;
 * a length the designer set stays. Nothing when the cue's value takes no number or it's that
 * number already.
 */
export function planTossNumber({
    cues,
    cueId,
    turns,
    natural,
}: {
    cues: readonly DatabaseCue[];
    cueId: number;
    turns: number;
    natural: NaturalLength;
}): EquipmentSet {
    const plan = emptyPlan();
    const cue = cues.find((c) => c.id === cueId);
    const field = cue ? tossTurnsField(cue.value) : null;
    if (!cue || cue.type !== "position" || !field) return plan;
    const was = tossNumberOf(cue);
    const next = cueSettingNumber(field, turns);
    if (was === next && cue.settings.turns === next) return plan;
    const fields: ModifiedCueArgs = {
        id: cue.id,
        settings: { ...cue.settings, turns: next },
    };
    if (cue.length !== null && natural(cue.value, was) === cue.length) {
        const length = natural(cue.value, next);
        if (length !== null && length !== cue.length) fields.length = length;
    }
    plan.modifiedCues.push(fields);
    return plan;
}
