/**
 * Visible cues (fork #1245): a marcher or prop goes off the field, or comes back on, at a count,
 * at once. Everyone is on the field before their first Visible cue. Pure: no React or database.
 */
import {
    VISIBLE_OFF,
    VISIBLE_ON,
    visibleAt,
    type CompiledCues,
} from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import {
    editedPerformers,
    emptyPlan,
    landOn,
    type EquipmentSet,
} from "./equipment";

/**
 * Putting `marcherIds` on the field (`on`) or off it from `beatId`: they leave their other
 * Visible cues of that sort on that count (a cue left with nobody is deleted), then join the cue
 * there that does the same, or a new one is made. With `length` it is for that many counts, and
 * then what was there shows again (UI-41); without, from that count on. One undo step.
 */
export function planVisibleSet({
    cues,
    on,
    length = null,
    marcherIds,
    beatId,
    labelFor,
    relabelFor = labelFor,
}: {
    cues: readonly DatabaseCue[];
    on: boolean;
    /** Counts it lasts; null from that count on */
    length?: number | null;
    marcherIds: readonly number[];
    beatId: number;
    labelFor: (marcherIds: readonly number[]) => string | null;
    relabelFor?: (marcherIds: readonly number[]) => string | null;
}): EquipmentSet {
    const plan = emptyPlan();
    if (marcherIds.length === 0) return plan;
    const value = on ? VISIBLE_ON : VISIBLE_OFF;
    const target = landOn({
        cues,
        type: "visible",
        beatId,
        length,
        // One lasting and one with counts can share a count, as Position's can
        sameKind: (c) => (c.length === null) === (length === null),
        value,
        matches: (c) => c.value === value && c.length === length,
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
            type: "visible",
            beatId,
            value,
            settings: {},
            ...(length === null ? {} : { length }),
            marcherIds: [...marcherIds],
            label: labelFor(marcherIds),
        });
    return plan;
}

/** Whether every one of `marcherIds` is already on the field (`on`), or off it, at `count`. */
export function visibleAlready({
    compiled,
    on,
    marcherIds,
    count,
}: {
    compiled: CompiledCues;
    on: boolean;
    marcherIds: readonly number[];
    count: number;
}): boolean {
    return (
        marcherIds.length > 0 &&
        marcherIds.every((id) => visibleAt(compiled, id, count) === on)
    );
}
