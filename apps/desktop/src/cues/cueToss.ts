/**
 * One toss for people holding different things (docs/timeline/ui.md, UI-40): a toss added on a
 * Color Guard row gives the flags the flag's toss, the rifles the rifle's and the sabres the
 * sabre's, in one write (`addEntries`, `planAdd`).
 *
 * - Who can toss is read on the release count: what each performer holds there (`heldAt`),
 *   Equipment cues included.
 * - There is one toss per thing held (`tossFor`). Its rotations are its length in counts unless
 *   they are given, up to the most that thing takes (`libraryWrite`): ten counts is a 10× for a
 *   rifle and a 4× for a flag.
 *
 * Pure, so the add menu and the tests read the same answers.
 */
import { heldAt, type CompiledCues, type CueValue } from "@openmarch/core";
import { POSITION_GROUPS, tossFor } from "./libraryCues";

/** The things that can be tossed, in the Position tab's order: a flag, a rifle, a sabre */
export const TOSS_CARRIES = POSITION_GROUPS.filter(
    (held) => tossFor(held) !== undefined,
);

/** One group of a toss: who holds the same thing, and the toss they get */
export interface TossGroup {
    readonly held: (typeof TOSS_CARRIES)[number];
    readonly value: CueValue;
    readonly marcherIds: readonly number[];
}

/**
 * Who of `marcherIds` can toss on `count`, in groups by what they hold there, in the Position
 * tab's order; each with its toss. Empty when none of them holds a flag, a rifle or a sabre on
 * that count.
 */
export function tossGroupsAt(
    compiled: CompiledCues,
    marcherIds: readonly number[],
    count: number,
): TossGroup[] {
    const groups: TossGroup[] = [];
    for (const held of TOSS_CARRIES) {
        const value = tossFor(held);
        if (!value) continue;
        const ids = marcherIds.filter(
            (id) => heldAt(compiled, id, count) === held,
        );
        if (ids.length > 0) groups.push({ held, value, marcherIds: ids });
    }
    return groups;
}
