/**
 * What the selected performers do at a count (docs/timeline/ui.md, UI-31): the field's selection
 * readout in Animate. One entry per kind of cue that isn't at its default for them, in the
 * toolbar's tab order:
 *
 * - **Position:** how they hold what they hold, when it isn't that thing's home position (horns
 *   up, a flag at set). A toss or spin shows for its own counts.
 * - **Posture:** their body's, when it isn't neutral.
 * - **Facing:** where they face, when it isn't where they'd face with no cue. During a turn it is
 *   where the turn takes them.
 * - **Equipment:** what they hold, when it isn't their own section's usual.
 * - **Visible:** hidden, when they're off the field.
 *
 * When they don't all do the same (two values, or some on their default and some not) the kind's
 * entry is `mixed`. A kind whose cues none of them take, or where they're all on their default,
 * has no entry.
 *
 * An entry names the cue behind it when one cue sets it for all of them, so the readout can pick
 * it. Read from the same compile the lanes draw (`showCues.ts`). Pure.
 */
import {
    cueLibraryValue,
    defaultCueValue,
    heldAt,
    VISIBLE_OFF,
    type CompiledCues,
    type CueSegment,
} from "@openmarch/core";
import type { CueKind } from "./cueChoice";
import { LIBRARY_KINDS, offeredToss, type LibraryKind } from "./libraryCues";

export type DoesEntry =
    | {
          readonly kind: "equipment";
          readonly state: "set";
          /** The Equipment value held: a catalog item, a show's flag, or nothing */
          readonly value: string | null;
          /** The one cue that sets it for all of them, or null when several do */
          readonly cueId: number | null;
      }
    | {
          readonly kind: "facing";
          readonly state: "set";
          /** Where they face, in degrees (0 front, 90 side 2), unwrapped */
          readonly degrees: number;
          readonly cueId: number | null;
      }
    | {
          /** Off the field */
          readonly kind: "visible";
          readonly state: "set";
          readonly cueId: number | null;
      }
    | {
          /** A Position or Posture value that isn't their default */
          readonly kind: LibraryKind;
          readonly state: "set";
          /** The library value's id */
          readonly value: string;
          readonly cueId: number | null;
      }
    | { readonly kind: CueKind; readonly state: "mixed" };

/**
 * The segment in effect at `count`'s click: the last that has started. A change still under way
 * (a `transition`) counts only with `turning` (Facing, whose entry is where the turn takes them);
 * otherwise what was there before it still holds, as core's `cueValueAt` reads it.
 */
function segmentAt(
    segments: readonly CueSegment[],
    count: number,
    turning = false,
): CueSegment | undefined {
    let at: CueSegment | undefined;
    for (const seg of segments) {
        if (seg.from > count) break;
        if (turning || seg.kind !== "transition" || seg.to <= count) at = seg;
    }
    return at;
}

/** An angle as a direction that ignores whole spins, to tell two facings apart */
const turned = (degrees: number) =>
    (((Math.round(degrees * 1000) / 1000) % 360) + 360) % 360;

/** One performer's state for a kind: `key` tells two apart; null on their default */
interface One {
    readonly key: string;
    readonly cueId: number | null;
}

/** What they all do, from each one's state: nothing, one thing, or mixed */
function together(
    states: readonly (One | null)[],
): { key: string; cueId: number | null } | "mixed" | null {
    if (states.length === 0 || states.every((s) => s === null)) return null;
    const first = states[0];
    if (!first || states.some((s) => s === null || s.key !== first.key))
        return "mixed";
    const cueIds = new Set(states.map((s) => s!.cueId));
    return { key: first.key, cueId: cueIds.size === 1 ? first.cueId : null };
}

export function selectionDoes({
    compiled,
    usualValue,
    facingIds,
    selectedIds,
    count,
}: {
    compiled: CompiledCues;
    /** Each performer's usual Equipment value: who takes Equipment cues, and their default */
    usualValue: ReadonlyMap<number, string | null>;
    /** Everyone who takes Facing and Visible cues: performers and props */
    facingIds: Iterable<number>;
    selectedIds: readonly number[];
    count: number;
}): DoesEntry[] {
    const selected = [...new Set(selectedIds)];
    const turns = new Set(facingIds);
    const out: DoesEntry[] = [];

    const holders = selected.filter((id) => usualValue.has(id));
    // Position, then Posture: the performers', by what they hold on this count
    for (const kind of LIBRARY_KINDS) {
        const posed = holders.map((id): One | null => {
            const seg = segmentAt(compiled.segments(id, kind), count);
            const value = seg?.value ?? null;
            const usual = defaultCueValue(kind, heldAt(compiled, id, count));
            if (!seg || value === null || value === usual) return null;
            // An old double is its thing's one toss (`offeredToss`): one name for both
            const known = cueLibraryValue(value);
            return {
                key: known ? offeredToss(known).id : value,
                cueId: seg.cueId,
            };
        });
        const pose = together(posed);
        if (pose === "mixed") out.push({ kind, state: "mixed" });
        else if (pose)
            out.push({
                kind,
                state: "set",
                value: pose.key,
                cueId: pose.cueId,
            });
    }

    const turners = selected.filter((id) => turns.has(id));
    let degrees = 0;
    const faced = turners.map((id): One | null => {
        const segments = compiled.segments(id, "facing");
        const seg = segmentAt(segments, count, true);
        const usual = segments[0]?.fromDegrees ?? segments[0]?.degrees ?? 0;
        const at = seg?.degrees ?? usual;
        if (!seg || turned(at) === turned(usual)) return null;
        degrees = at;
        return { key: String(turned(at)), cueId: seg.cueId };
    });
    const facing = together(faced);
    if (facing === "mixed") out.push({ kind: "facing", state: "mixed" });
    else if (facing)
        out.push({
            kind: "facing",
            state: "set",
            degrees,
            cueId: facing.cueId,
        });

    const held = holders.map((id): One | null => {
        const seg = segmentAt(compiled.segments(id, "equipment"), count);
        const value = seg?.value ?? null;
        if (!seg || value === (usualValue.get(id) ?? null)) return null;
        return { key: value ?? "", cueId: seg.cueId };
    });
    const equipment = together(held);
    if (equipment === "mixed") out.push({ kind: "equipment", state: "mixed" });
    else if (equipment)
        out.push({
            kind: "equipment",
            state: "set",
            value: equipment.key === "" ? null : equipment.key,
            cueId: equipment.cueId,
        });

    const hidden = turners.map((id): One | null => {
        const seg = segmentAt(compiled.segments(id, "visible"), count);
        return seg?.value === VISIBLE_OFF
            ? { key: "off", cueId: seg.cueId }
            : null;
    });
    const visible = together(hidden);
    if (visible === "mixed") out.push({ kind: "visible", state: "mixed" });
    else if (visible)
        out.push({ kind: "visible", state: "set", cueId: visible.cueId });

    return out;
}
