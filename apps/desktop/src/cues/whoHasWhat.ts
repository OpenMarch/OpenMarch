/**
 * Who has what on a count (docs/timeline/ui.md, UI-35): the people a cue tab is about, split by
 * what they each have of its kind on the playhead's count. The cue tab's chips count them and
 * select them, the field's selection readout words the split, and the field draws the Equipment
 * answer as a pip beside each dot.
 *
 * Who it is about is the lanes' _subject_ (`kindRows.ts`): the selected who take that kind of
 * cue, or with none of them selected, everyone who does.
 *
 * - **Equipment:** the value a cue gives them (a catalog item, one of the show's flags, nothing).
 *   With no Equipment cue in effect, or one that says "Their own instrument", they are on their
 *   own (`OWN`), whatever their section holds. So a show with no cue is everyone on their own, and
 *   a guard handed a flag by a cue counts under Flag, as their bar in the lane says.
 * - **Facing:** where they face, as one of the four directions, or the angle between them. During
 *   a turn it is where the turn takes them, as the readout says it (`selectionDoes.ts`).
 * - **Visible:** on the field or off it.
 * - **Position, Posture:** the value they have, their default included (horns up with no cue), as
 *   the chips press it (UI-36). Someone holding nothing has no position (`NO_POSE`).
 *
 * Read from the compile the lanes draw (`showCues.ts`). Each performer's segment is found by a
 * binary search, so a count costs the number of performers times the logarithm of their cues, and
 * moving the playhead through a show with a cue on every count stays cheap. Pure.
 */
import {
    cueLibraryValue,
    EQUIPMENT_NONE,
    EQUIPMENT_USUAL,
    VISIBLE_OFF,
    type CompiledCues,
    type CueSegment,
} from "@openmarch/core";
import type { CueChoice, CueKind } from "./cueChoice";
import { equipmentValueOfChoice } from "./equipment";
import { DIRECTION_DEGREES, directionOf } from "./facing";
import { equipmentToneOf, type LaneTone } from "./kindRows";
import {
    isLibraryKind,
    offeredToss,
    poseToneOf,
    type LibraryKind,
} from "./libraryCues";

/** A Position or Posture value as its chip names it: an old double is its thing's one toss */
const writtenValueId = (id: string): string => {
    const value = cueLibraryValue(id);
    return value ? offeredToss(value).id : id;
};

/** The key of everyone on their own instrument: no Equipment cue in effect for them */
export const OWN = "usual";
/** The key of everyone with no Position: they hold nothing to have one of */
export const NO_POSE = "none";

/** Everyone in the subject with one value */
export interface HasGroup {
    /**
     * What they have: an Equipment value id or `OWN`; a direction ("front", "back", "side1",
     * "side2") or "angle:<degrees>"; "on" or "off"; a Position or Posture value id, or `NO_POSE`
     */
    readonly key: string;
    /** Ascending */
    readonly ids: readonly number[];
    /** Facing: the angle, in degrees from 0 up to 360 */
    readonly degrees?: number;
}

export interface HasWhat {
    readonly kind: CueKind;
    /** Who it is about: the selected who take this kind of cue, or everyone who does. Ascending */
    readonly subject: readonly number[];
    /** Whether the subject is a selection (false: everyone, with none of them selected) */
    readonly selected: boolean;
    /** A group per value someone has, the largest first; equal ones in the subject's order */
    readonly groups: readonly HasGroup[];
}

/** What the rule reads of a stored cue */
type Cue = {
    readonly id: number;
    readonly type: string;
    readonly value: string;
};

/**
 * The segment in effect at `count`'s click: the last that has started. A change still under way
 * (a `transition`) counts only with `turning` (Facing, which reads where the turn takes them);
 * otherwise what was there before it still holds, as core's `cueValueAt` reads it. A binary
 * search: segments are in order of where they start.
 */
export function segmentOn(
    segments: readonly CueSegment[],
    count: number,
    turning = false,
): CueSegment | undefined {
    let low = 0;
    let high = segments.length - 1;
    let at = -1;
    while (low <= high) {
        const mid = (low + high) >> 1;
        if (segments[mid]!.from <= count) {
            at = mid;
            low = mid + 1;
        } else high = mid - 1;
    }
    if (!turning)
        while (
            at >= 0 &&
            segments[at]!.kind === "transition" &&
            segments[at]!.to > count
        )
            at--;
    return at < 0 ? undefined : segments[at];
}

/** The Equipment cues that say "Their own instrument", found once per list of cues */
const OWN_CUES = new WeakMap<readonly Cue[], ReadonlySet<number>>();
function ownCuesOf(cues: readonly Cue[]): ReadonlySet<number> {
    const known = OWN_CUES.get(cues);
    if (known) return known;
    const own = new Set<number>();
    for (const cue of cues)
        if (cue.type === "equipment" && cue.value === EQUIPMENT_USUAL)
            own.add(cue.id);
    OWN_CUES.set(cues, own);
    return own;
}

/** What a cue has one performer hold at `count`, or null on their own instrument */
function heldByCue(
    compiled: CompiledCues,
    ownCues: ReadonlySet<number>,
    id: number,
    count: number,
): { readonly value: string | null } | null {
    const seg = segmentOn(compiled.segments(id, "equipment"), count);
    if (
        !seg ||
        seg.cueId === null ||
        seg.kind === "default" ||
        ownCues.has(seg.cueId)
    )
        return null;
    return { value: seg.value };
}

/** An angle from 0 up to 360, whole spins dropped, to tell two facings apart */
const turned = (degrees: number) =>
    (((Math.round(degrees * 1000) / 1000) % 360) + 360) % 360;

/** The key of a facing: its direction, or its angle between the four */
const facingKey = (degrees: number) =>
    directionOf(degrees) ?? `angle:${turned(degrees)}`;

/**
 * The group a choice in a cue tab stands for, or null for one that stands for none: a 45° turn
 * turns each performer from where they are, so nobody "has" it.
 */
export function choiceKey(choice: CueChoice): string | null {
    switch (choice.kind) {
        case "equipment":
            return choice.choice === "usual"
                ? OWN
                : equipmentValueOfChoice(choice.choice);
        case "facing":
            if (choice.choice.kind === "angle")
                return facingKey(choice.choice.degrees);
            return choice.choice.kind in DIRECTION_DEGREES
                ? choice.choice.kind
                : null;
        case "visible":
            return choice.on ? "on" : "off";
        case "position":
        case "posture":
            return choice.value;
    }
}

export function whoHasWhat({
    kind,
    compiled,
    cues,
    takers,
    selectedIds,
    count,
}: {
    kind: CueKind;
    compiled: CompiledCues;
    /** The show's cues, the list the compile was made from */
    cues: readonly Cue[];
    /** Everyone who takes this kind of cue: the performers, and for Facing and Visible the props */
    takers: readonly number[];
    /** Who is selected; those who take no cue of this kind are left out. None of them: everyone */
    selectedIds: readonly number[];
    count: number;
}): HasWhat {
    const takes = new Set(takers);
    const picked = [...new Set(selectedIds)].filter((id) => takes.has(id));
    const selected = picked.length > 0;
    const subject = (selected ? picked : [...takes]).sort((a, b) => a - b);
    const ownCues = kind === "equipment" ? ownCuesOf(cues) : null;
    const groups = new Map<string, { ids: number[]; degrees?: number }>();
    const put = (key: string, id: number, degrees?: number) => {
        const group = groups.get(key);
        if (group) group.ids.push(id);
        else
            groups.set(
                key,
                degrees === undefined ? { ids: [id] } : { ids: [id], degrees },
            );
    };
    for (const id of subject) {
        if (ownCues) {
            const held = heldByCue(compiled, ownCues, id, count);
            put(held ? (held.value ?? EQUIPMENT_NONE) : OWN, id);
        } else if (kind === "facing") {
            const segments = compiled.segments(id, "facing");
            const seg = segmentOn(segments, count, true);
            const usual = segments[0]?.fromDegrees ?? segments[0]?.degrees ?? 0;
            const at = seg?.degrees ?? usual;
            put(facingKey(at), id, turned(at));
        } else if (isLibraryKind(kind)) {
            const seg = segmentOn(compiled.segments(id, kind), count);
            // An old double is the one toss its thing has (`offeredToss`), as its chip is
            put(seg?.value ? writtenValueId(seg.value) : NO_POSE, id);
        } else {
            const seg = segmentOn(compiled.segments(id, "visible"), count);
            put(seg?.value === VISIBLE_OFF ? "off" : "on", id);
        }
    }
    return {
        kind,
        subject,
        selected,
        // A stable sort: equal groups stay in the subject's order
        groups: [...groups]
            .map(([key, group]): HasGroup => ({ key, ...group }))
            .sort((a, b) => b.ids.length - a.ids.length),
    };
}

/** Whether they don't all have the same: only then do the chips count and the readout split */
export const isSplit = (has: HasWhat | null): has is HasWhat =>
    has !== null && has.groups.length > 1;

/**
 * Who a chip counts: everyone in the subject with one of `keys` (a chip that stands for a menu
 * has its entries' keys), in ascending order. Nobody while the subject isn't split: a chip only
 * counts when there is something to tell apart.
 */
export function idsWith(
    has: HasWhat | null,
    keys: readonly (string | null)[],
): readonly number[] {
    if (!isSplit(has)) return [];
    const wanted = new Set(keys);
    const ids = has.groups
        .filter((group) => wanted.has(group.key))
        .flatMap((group) => group.ids);
    return ids.sort((a, b) => a - b);
}

/**
 * The field's Equipment pips at `count`: the tone of what each of `usual`'s performers holds by a
 * cue, as the lanes color that cue's bar. Performers on their own instrument have none.
 */
export function equipmentPipsAt({
    compiled,
    cues,
    usual,
    count,
}: {
    compiled: CompiledCues;
    cues: readonly Cue[];
    /** Each performer's own tone (`ShowCues.usual`): who can have a pip */
    usual: ReadonlyMap<number, LaneTone>;
    count: number;
}): Map<number, LaneTone> {
    const ownCues = ownCuesOf(cues);
    const pips = new Map<number, LaneTone>();
    for (const [id, tone] of usual) {
        const held = heldByCue(compiled, ownCues, id, count);
        if (held) pips.set(id, equipmentToneOf(held.value, tone));
    }
    return pips;
}

/**
 * The field's Position or Posture pips at `count` (UI-36): the tone of the value each of `ids`
 * has, as the lanes color its bar. Whoever is on their default (horns up, neutral: a segment no
 * cue set, or a cue that sets the default again) has none, so the pips are the ones doing
 * something else.
 */
export function posePipsAt({
    kind,
    compiled,
    ids,
    count,
}: {
    kind: LibraryKind;
    compiled: CompiledCues;
    /** Who can have a pip: the performers */
    ids: Iterable<number>;
    count: number;
}): Map<number, LaneTone> {
    const pips = new Map<number, LaneTone>();
    for (const id of ids) {
        const seg = segmentOn(compiled.segments(id, kind), count);
        if (!seg || seg.cueId === null || seg.value === null) continue;
        const tone = poseToneOf(seg.value);
        // The group's home value is what they do with no cue: no pip
        if (tone !== "pose0") pips.set(id, tone);
    }
    return pips;
}
