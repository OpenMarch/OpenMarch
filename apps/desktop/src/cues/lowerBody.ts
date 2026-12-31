/**
 * Lower body cues (cue type `posture`, ADR 0015's 2026-12-31 amendment): what a performer's legs do while
 * they stand on their dot. They stand, stand in a dance position, or go into a plié, a lunge, a
 * bar lunge or a kneel until their next one; a rond de jambe takes its counts and ends standing.
 * They fit every performer, whatever they hold.
 *
 * The menus offer each shape as a choice (`LOWER_BODY_KEYS`); what the choices leave out (another
 * angle, the other foot) is the cue's settings, changed from its own menu. Which shape a value and
 * its settings make is the 3D View's own answer (`postureOf`, `rondOf`), so a choice is ticked
 * exactly when the performers are drawn in it. Pure, as `position.ts` is.
 */
import {
    cueLibraryValue,
    cueSettings,
    type CompiledCues,
    type CueSegment,
    type CueSettingField,
    type TravelPath,
} from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import type { LowerBodyKey } from "@/shortcuts/definitions";
import { ROND_LEAST } from "@/view3d/core/marchers/posturePlan";
import {
    KNEEL_ROUND,
    directionOf,
    postureOf,
    rondOf,
} from "@/view3d/core/marchers/postures";
import {
    editedPerformers,
    emptyPlan,
    landOn,
    planInSteps,
    sameCueKind,
    type EquipmentSet,
} from "./equipment";
import { isMove } from "./position";

type Settings = Readonly<Record<string, unknown>>;
/** What a cue sets: its value and its settings. */
export interface LowerBodyShape {
    readonly value: string;
    readonly settings: Settings;
}

const valueOf = (name: string) => `builtin:posture.${name}`;
export const LOWER_BODY_STANDING = valueOf("neutral");
const POSITION = valueOf("position");
const PLIE = valueOf("plie");
const KNEEL = valueOf("kneel");
const ROND = valueOf("rondDeJambe");

/** The Lower body values, in the order a cue's Change to lists them. */
export const LOWER_BODY_VALUES = [
    LOWER_BODY_STANDING,
    POSITION,
    PLIE,
    valueOf("lunge"),
    valueOf("barLunge"),
    KNEEL,
    ROND,
] as const;

/** A value's name in the strings: `lunge` for `builtin:posture.lunge`. Null for a value of another type. */
export const lowerBodyValueName = (value: string | null): string | null =>
    (LOWER_BODY_VALUES as readonly (string | null)[]).includes(value)
        ? value!.slice(valueOf("").length)
        : null;

/** The ways a lunge goes that have a name, degrees from the way the performer faces, 90 to their left. */
export const DIRECTIONS = {
    Forward: 0,
    ForwardLeft: 45,
    Left: 90,
    BackLeft: 135,
    Back: 180,
    BackRight: 225,
    Right: 270,
    ForwardRight: 315,
} as const;
export type DirectionName = keyof typeof DIRECTIONS;

/** How far round from straight ahead `degrees` is, 0 to 180. */
const roundFromAhead = (degrees: number) => Math.min(degrees, 360 - degrees);

/** The named ways value `value` goes: a kneel's front foot goes no further round than a hip opens. */
export const directionsFor = (value: string): DirectionName[] =>
    (Object.keys(DIRECTIONS) as DirectionName[]).filter(
        (name) =>
            value !== KNEEL || roundFromAhead(DIRECTIONS[name]) <= KNEEL_ROUND,
    );

/** What the choice `key` sets; a plié and a position take the rest from how the performers stand (`shapeFrom`). */
export function shapeOfKey(key: LowerBodyKey): LowerBodyShape {
    const position = /^position(\d)$/.exec(key);
    if (position)
        return { value: POSITION, settings: { position: position[1] } };
    const directed = /^(lunge|barLunge|kneel)(\w+)$/.exec(key);
    if (directed)
        return {
            value: valueOf(directed[1]!),
            settings: { direction: DIRECTIONS[directed[2] as DirectionName] },
        };
    switch (key) {
        case "demiPlie":
            return { value: PLIE, settings: { depth: "demi" } };
        case "grandPlie":
            return { value: PLIE, settings: { depth: "grand" } };
        case "rondOut":
            return {
                value: ROND,
                settings: { way: "outward", height: "ground" },
            };
        case "rondIn":
            return {
                value: ROND,
                settings: { way: "inward", height: "ground" },
            };
        case "rondOutAir":
            return { value: ROND, settings: { way: "outward", height: "air" } };
        case "rondInAir":
            return { value: ROND, settings: { way: "inward", height: "air" } };
        default:
            return { value: LOWER_BODY_STANDING, settings: {} };
    }
}

/** A shape's settings, those it leaves out at their defaults. */
const inFull = ({ value, settings }: LowerBodyShape) =>
    cueSettings(cueLibraryValue(value), settings);

/** The shape by the name the 3D View has for it: two that are drawn alike have one. */
export const drawnAs = ({ value, settings }: LowerBodyShape): string =>
    rondOf(value, inFull({ value, settings })) ??
    postureOf(value, inFull({ value, settings }));

/** The shape `marcherId` is in on `count`; on their way into another, the one they came from. */
export function lowerBodyAt(
    compiled: CompiledCues,
    marcherId: number,
    count: number,
): LowerBodyShape {
    let now: CueSegment | null = null;
    for (const seg of compiled.segments(marcherId, "posture")) {
        if (seg.from > count) break;
        // out of a rond de jambe they stand
        if (seg.kind !== "transition") now = seg;
    }
    return now?.value
        ? { value: now.value, settings: now.settings ?? {} }
        : { value: LOWER_BODY_STANDING, settings: {} };
}

/**
 * What choosing `key` sets for a performer in the shape `now`: a plié is in the dance position
 * they stand in, and a dance position keeps the foot they have in front.
 */
export function shapeFrom(
    key: LowerBodyKey,
    now: LowerBodyShape,
): LowerBodyShape {
    const shape = shapeOfKey(key);
    const placed = now.value === POSITION || now.value === PLIE;
    if (!placed || (shape.value !== PLIE && shape.value !== POSITION))
        return shape;
    const { position, foot } = inFull(now);
    return {
        value: shape.value,
        settings: {
            ...(shape.value === PLIE &&
                position !== "standing" && { position }),
            ...(foot === "right" && { foot }),
            ...shape.settings,
        },
    };
}

/** Whether every one of `marcherIds` is in the shape `key` sets on `count`. A rond de jambe can always go again. */
export function lowerBodyAlready({
    compiled,
    key,
    marcherIds,
    count,
}: {
    compiled: CompiledCues;
    key: LowerBodyKey;
    marcherIds: readonly number[];
    count: number;
}): boolean {
    if (isMove(shapeOfKey(key).value)) return false;
    return (
        marcherIds.length > 0 &&
        marcherIds.every((id) => {
            const now = lowerBodyAt(compiled, id, count);
            return drawnAs(now) === drawnAs(shapeFrom(key, now));
        })
    );
}

/** The choice a cue's shape is, when it is one of them exactly; else null, and its settings name it. */
export function keyOfShape(
    shape: LowerBodyShape,
    keys: readonly LowerBodyKey[],
): LowerBodyKey | null {
    const drawn = drawnAs(shape);
    return (
        keys.find((key) => {
            const own = shapeOfKey(key);
            if (own.value !== shape.value) return false;
            // the foot is a detail of the shape, not its name
            const { foot } = inFull(shape);
            return (
                drawnAs({ ...own, settings: { ...own.settings, foot } }) ===
                drawn
            );
        }) ?? null
    );
}

/** The direction, degrees, a lunge or kneel goes; null for any other shape. */
export function directionOfShape(shape: LowerBodyShape): number | null {
    const { direction } = inFull(shape);
    return direction === undefined ? null : directionOf(direction, 0);
}

/** The dance position a position or a plié is in: "1" to "6", or "standing". Null for any other shape. */
export function positionOfShape(shape: LowerBodyShape): string | null {
    const { position } = inFull(shape);
    return position === undefined ? null : String(position);
}

/** The setting `key` a shape has, and what it can be; null for one its value doesn't take, or that changes nothing in this shape. */
export function shapeChoices(
    shape: LowerBodyShape,
    key: "position" | "depth" | "foot" | "way" | "height",
): { now: string; options: readonly string[] } | null {
    const field = cueLibraryValue(shape.value)?.settings?.find(
        (f): f is Extract<CueSettingField, { kind: "choice" }> =>
            f.key === key && f.kind === "choice",
    );
    if (!field) return null;
    // 1st, 2nd and 6th have no foot in front
    if (key === "foot") {
        const position = positionOfShape(shape);
        if (position !== null && !["3", "4", "5"].includes(position))
            return null;
    }
    const now = String(inFull(shape)[key]);
    return {
        now: field.options.includes(now) ? now : String(field.default),
        options: field.options,
    };
}

/** The length a new cue of `value` starts with: null (until the next one), or a rond de jambe's own counts in the `room` there is. */
export function lowerBodyLength(value: string, room: number): number | null {
    if (!isMove(value)) return null;
    const own = cueLibraryValue(value)?.defaultLength ?? 1;
    return Math.max(1, Math.min(own, room));
}

/**
 * Setting shapes for groups of performers on `beatId`, as one undo step: each leaves the other
 * Lower body cue of the kind (lasting, or with a length) they have there and joins the cue there
 * that does the same, or gets a new one.
 */
export function planLowerBodySet({
    cues,
    groups,
    beatId,
    labelFor,
    relabelFor = labelFor,
}: {
    cues: readonly DatabaseCue[];
    groups: readonly {
        readonly shape: LowerBodyShape;
        readonly length: number | null;
        readonly marcherIds: readonly number[];
    }[];
    beatId: number;
    labelFor: (marcherIds: readonly number[]) => string | null;
    relabelFor?: (marcherIds: readonly number[]) => string | null;
}): EquipmentSet {
    return planInSteps(
        cues,
        groups.map(({ shape, length, marcherIds }) => (now) => {
            const plan = emptyPlan();
            if (marcherIds.length === 0) return plan;
            const target = landOn({
                cues: now,
                type: "posture",
                beatId,
                length,
                sameKind: sameCueKind(length),
                value: shape.value,
                matches: (c) =>
                    drawnAs(c) === drawnAs(shape) &&
                    c.length === length &&
                    c.transition === null,
                marcherIds,
                relabelFor,
                plan,
            });
            if (!target)
                plan.newCues.push({
                    type: "posture",
                    beatId,
                    value: shape.value,
                    settings: { ...shape.settings },
                    marcherIds: [...marcherIds],
                    label: labelFor(marcherIds),
                    ...(length !== null && { length }),
                });
            else {
                const joined = editedPerformers(target, marcherIds, "add");
                if (joined)
                    plan.modifiedCues.push({
                        id: target.id,
                        marcherIds: joined,
                        label: relabelFor(joined),
                    });
            }
            return plan;
        }),
    );
}

/** `settings` as value `value` takes them: those it has a field for, as far as they fit it. */
function carriedOver(value: string, settings: Settings): Settings {
    const out: Record<string, unknown> = {};
    for (const field of cueLibraryValue(value)?.settings ?? []) {
        const own = settings[field.key];
        if (own === undefined) continue;
        if (field.kind === "choice" && !field.options.includes(String(own)))
            continue;
        // further round than a kneel goes: it faces ahead instead
        if (
            field.key === "direction" &&
            value === KNEEL &&
            roundFromAhead(directionOf(own, 0)) > KNEEL_ROUND
        )
            continue;
        out[field.key] = own;
    }
    return out;
}

/**
 * Changing cue `cueId` to another shape (`value`, Change to), or some of its settings, as one undo
 * step. It keeps its count, its performers and the settings the new shape takes. A rond de jambe
 * starts with its own length in the `room` there is; what replaces one lasts. Nothing when the cue
 * isn't a Lower body cue or nothing changes.
 */
export function planLowerBodyChange({
    cues,
    cueId,
    value: to,
    settings: set = {},
    room,
    relabelFor,
}: {
    cues: readonly DatabaseCue[];
    cueId: number;
    value?: string;
    settings?: Settings;
    room: number;
    relabelFor: (marcherIds: readonly number[]) => string | null;
}): EquipmentSet {
    const plan = emptyPlan();
    const cue = cues.find((c) => c.id === cueId);
    if (!cue || cue.type !== "posture") return plan;
    const value = to ?? cue.value;
    if (lowerBodyValueName(value) === null) return plan;
    const settings = {
        ...(value === cue.value
            ? cue.settings
            : carriedOver(value, cue.settings)),
        ...set,
    };
    if (value === cue.value && drawnAs(cue) === drawnAs({ value, settings }))
        return plan;
    const length =
        isMove(value) === isMove(cue.value)
            ? cue.length
            : lowerBodyLength(value, room);
    // lasting to a length or back: they leave their other cue of the new kind there
    if ((length === null) !== (cue.length === null))
        landOn({
            cues,
            type: "posture",
            beatId: cue.beatId,
            length,
            sameKind: sameCueKind(length),
            value,
            matches: () => false,
            marcherIds: cue.marcherIds,
            except: cue.id,
            relabelFor,
            plan,
        });
    // a rond de jambe starts on its count, with no change to time
    const transition =
        cueLibraryValue(value)?.defaultTransition === undefined
            ? null
            : cue.transition;
    plan.modifiedCues.push({
        id: cue.id,
        settings,
        ...(value !== cue.value && { value }),
        ...(length !== cue.length && { length }),
        ...(transition !== cue.transition && { transition }),
    });
    return plan;
}

/**
 * Whether performers on `path` march all through counts `from` to `to`, so a shape there never
 * shows: legs only leave the step on a stop. A rond de jambe needs most of its counts there, up
 * to its last.
 */
export function marchesThrough(
    path: TravelPath | undefined,
    { from, to, value }: { from: number; to: number; value: string | null },
): boolean {
    if (!path || value === null || value === LOWER_BODY_STANDING) return false;
    const still = (count: number) => (path.steps[count] ?? null) === null;
    const first = Math.floor(from);
    const last = Math.ceil(to) - 1;
    let run = 0;
    while (last - run >= first && still(last - run)) run++;
    if (isMove(value)) return run < Math.max(1, ROND_LEAST * (to - from));
    for (let c = first; c <= last; c++) if (still(c)) return false;
    return true;
}
