/**
 * Plans the cues (ADR 0015) a drill's performer changes become: where they face, when they
 * kneel and what they hold. Pure: no database.
 *
 * - A change lands on its count's beat: count c of the drill is beat c + 1 of the plan, the
 *   compile's count c (beat 0 is page 0's: it has no length, so the compile has no count for it
 *   and drops a cue on it, and the app's own cues start on beat 1). So the state at the first set
 *   lands on beat 1, count 0, and holds from the start. Added to a show, it lands on beat 0
 *   instead, which becomes the lead-in's first count. A change on the show's last count, one past
 *   the stored beats, lands on the last beat instead.
 * - A march style has no cue; the plan says once how many changes it left out. Nor does a change
 *   of the picture a performer wears.
 * - A facing is a 1-count turn: front, back and the sides by name, any other angle as an angle.
 * - A kneel is a momentary kneel for as long as the source plays it. Other animations have no
 *   cue yet; each is a notice.
 * - Equipment is cut on its count. Equipment no cue carries is a notice, named by its generic name
 *   (an air blade, a baton) or, for an id the source's asset index doesn't list, by its number,
 *   and the performer keeps what they held. A switch to another instrument of the same
 *   kind (a baritone to a trombone) has no cue: an Equipment value names only the kind, and the
 *   3D View draws the instrument of the performer's section.
 * - Into a new show, a performer's state at the first set is left out where it's already
 *   OpenMarch's default (facing front, the section's usual equipment); added to a show, it's
 *   kept, since the show may leave them otherwise.
 * - Performers who change the same way on the same count share one cue.
 */
import {
    equipmentNameOf,
    type DrillCarry,
    type DrillPerformerChange,
    type DrillShow,
} from "@openmarch/drill-interop";
import { sectionCueCarry } from "@/view3d/core/marchers/hornChannel";

export interface PlannedCue {
    /** Beat ordinal in the plan; 0 is page 0's */
    beat: number;
    type: "facing" | "posture" | "equipment";
    value: string;
    settings?: Record<string, number>;
    /** Counts, for a momentary cue */
    length?: number;
    transition?: number;
    /** Source performer ids, in the drill's order */
    keys: string[];
}

/** A change no cue could carry, on the beat it was on */
export interface SkippedChange {
    kind: "animation" | "equipment";
    beat: number;
    /** The animation's name; the equipment's generic name, else its source id */
    label: string;
    /** How many performers */
    amount: number;
}

export interface PlannedCues {
    cues: PlannedCue[];
    skipped: SkippedChange[];
}

const FACING_NAMES: Readonly<Record<number, string>> = {
    0: "builtin:facing.front",
    90: "builtin:facing.side2",
    180: "builtin:facing.back",
    270: "builtin:facing.side1",
};

const isKneel = (name: string) => /^kneel\b/i.test(name.trim());

function facingCue(degrees: number): Pick<PlannedCue, "value" | "settings"> {
    const named = FACING_NAMES[Math.round(degrees)];
    if (named && Math.abs(degrees - Math.round(degrees)) < 1e-6)
        return { value: named };
    return {
        value: "builtin:facing.angle",
        settings: { degrees: Math.round(degrees * 10) / 10 },
    };
}

type Cue = Omit<PlannedCue, "keys" | "beat">;

/**
 * The cue one change becomes, a change no cue carries, or nothing when it's already the
 * default (`defaultCarry` is the performer's section's usual equipment, at the start only).
 */
function cueOf(
    change: DrillPerformerChange,
    defaultCarry: DrillCarry | undefined,
): Cue | { skip: SkippedChange["kind"]; label: string } | null {
    switch (change.kind) {
        case "facing": {
            const facing = facingCue(change.degrees);
            if (defaultCarry && facing.value === "builtin:facing.front")
                return null;
            return { type: "facing", ...facing, transition: 1 };
        }
        case "animation":
            if (!isKneel(change.name))
                return { skip: "animation", label: change.name };
            return {
                type: "posture",
                value: "builtin:posture.kneel",
                length: Math.max(1, change.until - change.count),
                transition: 1,
            };
        case "equipment":
            if (!change.carry)
                return {
                    skip: "equipment",
                    label: equipmentNameOf(change.source) ?? change.source,
                };
            if (change.carry === defaultCarry) return null;
            return {
                type: "equipment",
                value: `builtin:equipment.${change.carry}`,
            };
        case "style":
        case "picture":
            // No cue carries either; the plan says once how many there are
            return null;
    }
}

export function planDrillCues(
    show: DrillShow,
    options: {
        /** Each performer's section, as the plan names it */
        sectionOf: ReadonlyMap<string, string>;
        /** Plan beats after beat 0: a change past them is dropped */
        beats: number;
        /** Added to an existing show, so the state at the first set is all kept */
        appending: boolean;
    },
): PlannedCues {
    const cues = new Map<string, PlannedCue>();
    const skipped = new Map<string, SkippedChange>();
    const performers = new Set(show.performers.map((p) => p.id));
    /** The kind of thing each performer holds, by their last known equipment change */
    const holding = new Map<string, DrillCarry>();
    for (const change of show.changes ?? []) {
        if (!performers.has(change.performerId)) continue;
        if (change.kind === "equipment" && change.carry) {
            const held = holding.get(change.performerId);
            holding.set(change.performerId, change.carry);
            if (change.count > 0 && held === change.carry) continue;
        }
        let beat =
            change.count === 0 && options.appending ? 0 : change.count + 1;
        // The beats stop where the pages do: a change on the show's last count lands on its
        // last beat; anything further past is dropped
        const onLastCount = beat === options.beats + 1;
        if (onLastCount) beat = options.beats;
        else if (beat > options.beats) continue;
        // Defaults are left out only at the start of a new show
        const atStart = change.count === 0 && !options.appending;
        const cue = cueOf(
            change,
            atStart
                ? sectionCueCarry(
                      options.sectionOf.get(change.performerId) ?? "",
                  )
                : undefined,
        );
        if (!cue) continue;
        if ("skip" in cue) {
            const id = `${cue.skip}\u0000${beat}\u0000${cue.label}`;
            const found = skipped.get(id);
            if (found) found.amount++;
            else
                skipped.set(id, {
                    kind: cue.skip,
                    beat,
                    label: cue.label,
                    amount: 1,
                });
            continue;
        }
        // Moved onto the last beat, it replaces the performer's change of its kind already there
        if (onLastCount) {
            for (const [id, planned] of cues) {
                if (planned.beat !== beat || planned.type !== cue.type)
                    continue;
                planned.keys = planned.keys.filter(
                    (k) => k !== change.performerId,
                );
                if (planned.keys.length === 0) cues.delete(id);
            }
        }
        // Performers who change the same way on the same count share a cue
        const id = JSON.stringify([
            beat,
            cue.type,
            cue.value,
            cue.settings ?? null,
            cue.length ?? null,
            cue.transition ?? null,
        ]);
        const found = cues.get(id);
        if (found) found.keys.push(change.performerId);
        else cues.set(id, { ...cue, beat, keys: [change.performerId] });
    }
    return { cues: [...cues.values()], skipped: [...skipped.values()] };
}
