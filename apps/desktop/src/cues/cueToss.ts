/**
 * The Toss tool (docs/timeline/ui.md, UI-38): one gesture writes a toss from its release count to
 * its catch count for everyone selected who can toss, whatever they hold. Flags, rifles and sabres
 * each get their own toss, in one write.
 *
 * - Who can toss is read on the release count: what each performer holds there (`heldAt`),
 *   Equipment cues included.
 * - Which toss a group gets is its single, or its toss for the Rotations chosen where it has one
 *   (rifles have a double). Rotations are never worked out from the counts: the library gives
 *   every toss the same length, so the counts say nothing about them.
 * - Each group's toss lands by the rule every Position write follows (`planLibrarySet`).
 *
 * Pure, so the lane's drag, the commands and the tests read the same answers.
 */
import { heldAt, type CompiledCues, type CueValue } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueEdit } from "@/hooks/queries/useCues";
import { planInTurn } from "./cueAlike";
import { equipmentSetIsEmpty } from "./equipment";
import {
    POSITION_GROUPS,
    planLibrarySet,
    tossCounts,
    tossRotations,
    tossValueFor,
    tossesFor,
} from "./libraryCues";

/** The things that can be tossed, in the Position tab's order: a flag, a rifle, a sabre */
export const TOSS_CARRIES = POSITION_GROUPS.filter(
    (held) => tossesFor(held).length > 0,
);

/** The most turns any toss in the library takes: the Rotations choice has one entry for each */
export const TOSS_ROTATIONS: readonly number[] = [
    ...new Set(
        TOSS_CARRIES.flatMap((held) =>
            tossesFor(held).map((value) => tossRotations(value) ?? 1),
        ),
    ),
].sort((a, b) => a - b);

/** One group of a toss: who holds the same thing, and the toss they get */
export interface TossGroup {
    readonly held: (typeof TOSS_CARRIES)[number];
    readonly value: CueValue;
    readonly marcherIds: readonly number[];
    /** Whether this group has a toss for more than one turn (rifles) */
    readonly hasDouble: boolean;
}

/**
 * Who of `marcherIds` can toss on `count`, in groups by what they hold there, in the Position
 * tab's order; each with its toss for `rotations` turns. Empty when none of them holds a flag, a
 * rifle or a sabre on that count.
 */
export function tossGroupsAt(
    compiled: CompiledCues,
    marcherIds: readonly number[],
    count: number,
    rotations = 1,
): TossGroup[] {
    const groups: TossGroup[] = [];
    for (const held of TOSS_CARRIES) {
        const value = tossValueFor(held, rotations);
        if (!value) continue;
        const ids = marcherIds.filter(
            (id) => heldAt(compiled, id, count) === held,
        );
        if (ids.length === 0) continue;
        groups.push({
            held,
            value,
            marcherIds: ids,
            hasDouble: tossesFor(held).some(
                (toss) => (tossRotations(toss) ?? 1) > 1,
            ),
        });
    }
    return groups;
}

/** The counts a toss of `groups` takes when none are given: the longest of their own */
export const tossLength = (groups: readonly TossGroup[]): number =>
    Math.max(1, ...groups.map((group) => tossCounts(group.value, null)));

/**
 * Writing a toss for `groups` on `beatId`, as one undo step: each group's own toss, for `length`
 * counts (left out, each value's own). Null when nobody tosses or nothing changes.
 */
export function planToss({
    cues,
    groups,
    beatId,
    length,
    labelFor,
    relabelFor = labelFor,
}: {
    cues: readonly DatabaseCue[];
    groups: readonly TossGroup[];
    beatId: number;
    /** The counts from release to catch, at least 1; left out, each toss's own */
    length?: number | null;
    /** The label for a new cue with these performers */
    labelFor: (marcherIds: readonly number[]) => string | null;
    /** The label for a cue now holding these performers */
    relabelFor?: (marcherIds: readonly number[]) => string | null;
}): CueEdit | null {
    return planInTurn(
        cues,
        groups.map((group) => (now: readonly DatabaseCue[]) => {
            const plan = planLibrarySet({
                cues: now,
                value: group.value,
                length: length == null ? null : Math.max(1, Math.round(length)),
                marcherIds: group.marcherIds,
                beatId,
                labelFor,
                relabelFor,
            });
            return equipmentSetIsEmpty(plan) ? null : plan;
        }),
    );
}
