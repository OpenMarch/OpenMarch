/**
 * Position and Posture cues (ADR 0015 D-3; docs/timeline/ui.md, UI-36): the two kinds whose
 * choices are read straight from the core cue library (`CUE_LIBRARY`). A value added there shows
 * in its tab, its lane, the typed box, the readout and the command palette with no change here.
 *
 * - **Position** is how a performer holds what Equipment gives them, so a value fits only who
 *   holds the thing it names (`CueValue.fits`). The tab lists its values in groups, one per thing
 *   held, and a choice is written only for the performers it fits on that count.
 * - **Posture** is the body's own: every value fits every performer.
 *
 * A value is lasting (it changes over a lead-in of counts and holds until the next one) or a toss
 * or spin (momentary only: it takes its own counts, then what was there shows again).
 *
 * Pure, so the commands, the toolbar, the lanes and their tests read the same answers.
 */
import {
    CUE_LIBRARY,
    cueLibraryValue,
    cueSettings,
    defaultCueValue,
    heldAt,
    type CompiledCues,
    type CueSegment,
    type CueValue,
    type PerformerCarry,
} from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import {
    editedPerformers,
    emptyPlan,
    landOn,
    type EquipmentSet,
} from "./equipment";
import type { LaneTone, PoseTone } from "./kindRows";
import {
    isOffered,
    isTossValue,
    offeredToss,
    ROTATIONS,
    rotationsFor,
    tossWrite,
} from "./tossRotations";

export {
    clampRotations,
    followRotations,
    isOffered,
    isTossValue,
    offeredToss,
    ROTATIONS,
    rotationsFor,
    tossFor,
    tossRange,
    tossRotations,
    tossWrite,
} from "./tossRotations";

/** The cue kinds whose values come from the library */
export const LIBRARY_KINDS = ["position", "posture"] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

export const isLibraryKind = (kind: string): kind is LibraryKind =>
    (LIBRARY_KINDS as readonly string[]).includes(kind);

/** What Position's groups are of, in the order the tab lists them */
export const POSITION_GROUPS = [
    "winds",
    "battery",
    "flag",
    "rifle",
    "sabre",
] as const satisfies readonly PerformerCarry[];

/** A group of a kind's values: Position's by what is held, Posture's one */
export type LibraryGroupKey = (typeof POSITION_GROUPS)[number] | "posture";

export interface LibraryGroup {
    readonly key: LibraryGroupKey;
    /** In the library's order */
    readonly values: readonly CueValue[];
}

/** A kind's values, in the library's order */
export const libraryValues = (kind: LibraryKind): readonly CueValue[] =>
    CUE_LIBRARY.filter((value) => value.type === kind);

const GROUPS = new Map<LibraryKind, readonly LibraryGroup[]>();

/**
 * A kind's values in groups. Position has one group per thing held, in `POSITION_GROUPS`' order,
 * each with the values that fit it; a group nothing fits is left out. Posture is one group.
 */
export function libraryGroups(kind: LibraryKind): readonly LibraryGroup[] {
    const known = GROUPS.get(kind);
    if (known) return known;
    const values = libraryValues(kind);
    const groups: LibraryGroup[] =
        kind === "posture"
            ? [{ key: "posture", values }]
            : POSITION_GROUPS.map((key) => ({
                  key,
                  values: values.filter((value) => value.fits.includes(key)),
              })).filter((group) => group.values.length > 0);
    GROUPS.set(kind, groups);
    return groups;
}

/**
 * A value's key, for its name in the translations, its test ids and its command: the id without
 * its `builtin:` and with its dots folded into capitals ("builtin:horn.up" is "hornUp").
 */
export function valueKey(id: string): string {
    return id
        .replace(/^builtin:/, "")
        .replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) =>
            next ? next.toUpperCase() : "",
        );
}

/** Whether a value is a toss or a spin: momentary only, for its own counts */
export const isMomentaryValue = (value: CueValue | undefined): boolean =>
    value?.natural === "momentary";

/**
 * The values of `kind` a tab, a menu or a command offers: every one but an old double toss,
 * which is kept only so cues written with it still read (`tossRotations.ts`).
 */
export const offeredValues = (kind: LibraryKind): readonly CueValue[] =>
    libraryValues(kind).filter(isOffered);

/** The counts a toss or spin takes: its cue's, or the value's own */
export const tossCounts = (
    value: CueValue | undefined,
    length: number | null | undefined,
): number => Math.max(1, length ?? value?.defaultLength ?? 1);

/**
 * The counts a lasting value's change takes before its cue's count, from the stored transition:
 * a transition of L counts lands on the cue's count, so the change runs over the L − 1 counts
 * before it, as a Facing turn does (`turnCounts`). Null is the value's own; 0 is a snap.
 */
export const leadCounts = (
    value: CueValue | undefined,
    transition: number | null | undefined,
): number => Math.max(0, (transition ?? value?.defaultTransition ?? 1) - 1);

/**
 * The most counts a change landing on `count` can take for `marcherIds` (UI-36, UI-38): back to
 * their previous cue of the type and no further. A lasting cue before it is passed at its own
 * count, as the compile cuts the change there; a toss or spin where it ends, since the change
 * can't start while the equipment is in the air. The lane's lead-in drag and a typed lead-in
 * ("port 4") share this limit. `except` is the cue being changed.
 */
export function leadRoom({
    cues,
    type,
    marcherIds,
    count,
    countOf,
    except,
}: {
    cues: readonly DatabaseCue[];
    type: string;
    marcherIds: readonly number[];
    count: number;
    /** A beat's count, or undefined for one that isn't a count */
    countOf: (beatId: number) => number | undefined;
    except?: number;
}): number {
    const who = new Set(marcherIds);
    let floor = 0;
    for (const other of cues) {
        if (other.id === except || other.type !== type) continue;
        if (!other.marcherIds.some((id) => who.has(id))) continue;
        const at = countOf(other.beatId);
        if (at === undefined || at >= count) continue;
        floor = Math.max(floor, Math.min(count, at + (other.length ?? 0)));
    }
    return Math.max(0, count - floor);
}

/** The transition a change over `counts` counts before its cue is (0: a snap) */
export const transitionForLead = (counts: number): number =>
    Math.max(0, Math.round(counts)) + 1;

/** A transition as a cue stores it: null where it is the value's own */
export const storedTransition = (
    value: CueValue | undefined,
    transition: number | null | undefined,
): number | null =>
    transition == null || transition === (value?.defaultTransition ?? 1)
        ? null
        : transition;

/**
 * Whether `value` fits performer `id` on `count`: a Position value fits who holds the thing it
 * names there, as the compile reads it (`heldAt`); any other value fits everyone.
 */
export const fitsAt = (
    compiled: CompiledCues,
    value: CueValue,
    id: number,
    count: number,
): boolean =>
    value.type !== "position" ||
    value.fits.includes(heldAt(compiled, id, count));

/** What `ids` hold on `count`, each thing once */
export function carriesAt(
    compiled: CompiledCues,
    ids: readonly number[],
    count: number,
): Set<PerformerCarry> {
    const held = new Set<PerformerCarry>();
    for (const id of ids) held.add(heldAt(compiled, id, count));
    return held;
}

/**
 * The one thing everyone in `ids` holds on `count`, where it is something Position has a group
 * for (`POSITION_GROUPS`); null when they hold different things, or nothing. A lane names a row of
 * hand-picked cues by it ("Flag 12", UI-38).
 */
export function sharedCarry(
    compiled: CompiledCues,
    ids: readonly number[],
    count: number | undefined,
): (typeof POSITION_GROUPS)[number] | null {
    if (count === undefined || ids.length === 0) return null;
    const held = heldAt(compiled, ids[0]!, count);
    const group = POSITION_GROUPS.find((key) => key === held);
    if (!group) return null;
    for (let i = 1; i < ids.length; i++)
        if (heldAt(compiled, ids[i]!, count) !== held) return null;
    return group;
}

/** The groups of `kind` with a value that fits someone holding one of `held` */
export const groupsFor = (
    kind: LibraryKind,
    held: ReadonlySet<PerformerCarry>,
): readonly LibraryGroup[] =>
    kind === "posture"
        ? libraryGroups(kind)
        : libraryGroups(kind).filter((group) =>
              held.has(group.key as PerformerCarry),
          );

/**
 * The lane color of a value, by its place in its group: the group's home value (what its
 * performers do with no cue) is the plain gray, and the others take the colors in order, so no
 * two values of a group share one however many the library holds up to the table's size.
 */
const POSE_TONES: readonly PoseTone[] = [
    "pose0",
    "pose1",
    "pose2",
    "pose3",
    "pose4",
    "pose5",
];
const TONES = new Map<string, PoseTone>();
for (const kind of LIBRARY_KINDS)
    for (const group of libraryGroups(kind)) {
        const home = defaultCueValue(
            kind,
            group.key === "posture" ? "none" : group.key,
        );
        let next = 1;
        for (const value of group.values) {
            if (TONES.has(value.id)) continue;
            if (value.id === home) {
                TONES.set(value.id, "pose0");
                continue;
            }
            TONES.set(value.id, POSE_TONES[next]!);
            next = next === POSE_TONES.length - 1 ? 1 : next + 1;
        }
    }

/** The color a Position or Posture value's bars, legend dot and pips are drawn in */
export const poseToneOf = (value: string | null): LaneTone =>
    (value !== null ? TONES.get(value) : undefined) ?? "pose0";

/** A cue's settings with the value's defaults filled in, as one comparable string */
export const settingsKey = (
    value: CueValue | undefined,
    own: Readonly<Record<string, unknown>> | undefined,
): string => {
    const all = cueSettings(value, own ?? {});
    return JSON.stringify(
        Object.keys(all)
            .sort()
            .map((key) => [key, all[key]]),
    );
};

/** The segment in effect at `count`'s click, a change still under way left out (`cueValueAt`) */
function landedAt(
    segments: readonly CueSegment[],
    count: number,
): CueSegment | undefined {
    let landed: CueSegment | undefined;
    for (const seg of segments) {
        if (seg.from > count) break;
        if (seg.kind !== "transition" || seg.to <= count) landed = seg;
    }
    return landed;
}

/** Whether a segment's value is `value`: itself, or for a toss an old double of the same thing */
const sameValue = (id: string | null | undefined, value: CueValue): boolean => {
    if (id == null) return false;
    if (id === value.id) return true;
    const other = cueLibraryValue(id);
    return (
        other !== undefined &&
        isTossValue(other) &&
        offeredToss(other).id === value.id
    );
};

/**
 * Whether every one of `marcherIds` already has `value` at `count`; with `settings`, set the
 * same way too (the value's defaults filled in on both sides).
 */
export function libraryAlready({
    compiled,
    value,
    settings,
    marcherIds,
    count,
}: {
    compiled: CompiledCues;
    value: CueValue;
    settings?: Readonly<Record<string, unknown>>;
    marcherIds: readonly number[];
    count: number;
}): boolean {
    if (marcherIds.length === 0 || !isLibraryKind(value.type)) return false;
    const wanted = settings ? settingsKey(value, settings) : null;
    return marcherIds.every((id) => {
        const seg = landedAt(compiled.segments(id, value.type), count);
        return (
            sameValue(seg?.value, value) &&
            (wanted === null || settingsKey(value, seg?.settings) === wanted)
        );
    });
}

/**
 * The settings everyone in `marcherIds` has `value` set with at `count`, the value's defaults
 * filled in; null when they don't all have it, or have it set differently.
 */
export function sharedSettingsAt({
    compiled,
    value,
    marcherIds,
    count,
}: {
    compiled: CompiledCues;
    value: CueValue;
    marcherIds: readonly number[];
    count: number;
}): Record<string, unknown> | null {
    if (marcherIds.length === 0 || !isLibraryKind(value.type)) return null;
    let key: string | null = null;
    let shared: Record<string, unknown> | null = null;
    for (const id of marcherIds) {
        const seg = landedAt(compiled.segments(id, value.type), count);
        if (seg?.value !== value.id) return null;
        const own = settingsKey(value, seg.settings);
        if (key === null) {
            key = own;
            shared = cueSettings(value, seg.settings);
        } else if (key !== own) return null;
    }
    return shared;
}

/**
 * The value and settings a new cue of `value` stores. A toss turns once a count unless its
 * rotations are given (UI-40), and is always written as the one toss, never an old double; any
 * other value is stored as given.
 */
export function libraryWrite(
    value: CueValue,
    settings: Readonly<Record<string, unknown>> = {},
    /** A toss's counts */
    counts: number | null = null,
): { value: string; settings: Record<string, unknown> } {
    if (!isTossValue(value))
        return { value: value.id, settings: { ...settings } };
    const given = settings[ROTATIONS];
    return tossWrite(
        value,
        typeof given === "number"
            ? given
            : // An old double asked for by name keeps its two
              isOffered(value)
              ? rotationsFor(value, tossCounts(value, counts))
              : (cueSettings(value)[ROTATIONS] as number),
        settings,
    );
}

/** Whether two cues of a library kind are the same sort: both lasting, or both a toss or spin */
const sameSort = (length: number | null) => (cue: DatabaseCue) =>
    (cue.length === null) === (length === null);

/**
 * Setting a Position or Posture value for `marcherIds` on `beatId`, as one undo step. A lasting
 * value replaces their lasting cue of the kind on that count, and a toss or spin their other toss
 * or spin there, whatever its counts (a cue left with nobody is deleted). Then they join the cue
 * there that sets the same thing the same way (its settings, lead-in and counts), or a new one is
 * made. Who the value fits is the caller's to decide (`fitsAt`): everyone given is written. A
 * toss is stored with its rotations (`libraryWrite`).
 */
export function planLibrarySet({
    cues,
    value,
    settings = {},
    length,
    transition,
    marcherIds,
    beatId,
    labelFor,
    relabelFor = labelFor,
}: {
    cues: readonly DatabaseCue[];
    value: CueValue;
    settings?: Readonly<Record<string, unknown>>;
    /** A toss or spin's counts; left out, the value's own */
    length?: number | null;
    /** A lasting value's transition; left out or null, the value's own */
    transition?: number | null;
    marcherIds: readonly number[];
    beatId: number;
    labelFor: (marcherIds: readonly number[]) => string | null;
    relabelFor?: (marcherIds: readonly number[]) => string | null;
}): EquipmentSet {
    const plan = emptyPlan();
    if (marcherIds.length === 0 || !isLibraryKind(value.type)) return plan;
    const momentary = isMomentaryValue(value);
    const counts = momentary ? tossCounts(value, length) : null;
    const lead = momentary ? null : storedTransition(value, transition);
    const written = libraryWrite(value, settings, counts);
    const wanted = JSON.stringify(written.settings);
    const target = landOn({
        cues,
        type: value.type,
        beatId,
        length: counts,
        sameKind: sameSort(counts),
        value: written.value,
        matches: (cue) =>
            cue.value === written.value &&
            cue.length === counts &&
            cue.transition === lead &&
            JSON.stringify(cue.settings) === wanted,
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
            type: value.type,
            beatId,
            value: written.value,
            settings: written.settings,
            ...(counts === null ? {} : { length: counts }),
            ...(lead === null ? {} : { transition: lead }),
            marcherIds: [...marcherIds],
            label: labelFor(marcherIds),
        });
    return plan;
}

/** A library value by id, when it is one of `kind` */
export const libraryValueOf = (
    kind: LibraryKind,
    id: string,
): CueValue | undefined => {
    const value = cueLibraryValue(id);
    return value?.type === kind ? value : undefined;
};
