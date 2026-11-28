/**
 * What Equipment cues put in each performer's hands over the show, as the figures read it
 * (fork #1368): one key that changes only when what someone holds does, and from it the pieces
 * each holds and from which count, by the 3D View's own rule (`slotEquipment`).
 *
 * Pure: no three.js, React or database.
 */
import { heldAt, type PerformerCarry } from "@openmarch/core";
import { slotEquipment } from "@/view3d/core/marchers/equipmentSpans";
import type { Carry } from "@/view3d/core/instruments/catalog";
import type { SilkShapeId } from "@/view3d/core/sizes/silkShapes";
import type { ShowCues } from "@/cues/showCues";
import type { FigureEquipmentOf, FigurePerformer } from "./figureLooks";

/** The compiled cues and the show's flags, all the figures read of the cues. */
export interface FigureCues {
    readonly compiled: ShowCues["compiled"];
    readonly flags: readonly { value: string; shape: SilkShapeId }[];
}

/** One Equipment segment as the figures read it: from, to, value, what the value counts as. */
type EquipmentRow = [number, number, string | null, PerformerCarry];

/**
 * Each performer's Equipment over the show, as one key that changes only when what they hold
 * does (a cue edit elsewhere leaves it alone): rows only for performers an Equipment cue reaches, and
 * the show flags' values and silk shapes. Null until the cues have compiled.
 */
export function equipmentKeyOf(
    performers: readonly FigurePerformer[],
    cues: FigureCues | null,
): string | null {
    if (!cues) return null;
    const rows: [number, EquipmentRow[]][] = [];
    for (const p of performers) {
        const all = cues.compiled.segments(p.id, "equipment");
        // only performers a cue reaches; everyone else holds their own all show
        if (!all.some((seg) => seg.cueId !== null)) continue;
        const segments = all
            .filter((seg) => seg.to > seg.from)
            .map(
                (seg): EquipmentRow => [
                    seg.from,
                    seg.to,
                    seg.value,
                    heldAt(cues.compiled, p.id, seg.from),
                ],
            );
        if (segments.length > 0) rows.push([p.id, segments]);
    }
    if (rows.length === 0) return "";
    const flags = cues.flags.map((f) => [f.value, f.shape]);
    return JSON.stringify({ rows, flags });
}

/**
 * What `equipmentKeyOf` wrote, as `showFigureLooks` reads it: the 3D View's own rule for the
 * piece a value puts in hand (`slotEquipment`). A show flag is the 6 ft flag in its silk shape;
 * its design isn't on figures yet (#1385), so it's left out of the look.
 */
export function equipmentOfKey(key: string): FigureEquipmentOf | undefined {
    if (!key) return undefined;
    const { rows, flags } = JSON.parse(key) as {
        rows: [number, EquipmentRow[]][];
        flags: [string, SilkShapeId][];
    };
    const byId = new Map(rows);
    const shapeOf = new Map(flags);
    const flagOf = (value: string) => {
        const shape = shapeOf.get(value);
        return shape === undefined ? undefined : { shape, artwork: 0 };
    };
    const plain = (carry: Carry | null): Carry | null => {
        if (!carry || carry.artwork === undefined) return carry;
        const { artwork: _, ...rest } = carry;
        return rest;
    };
    return (id, base) => {
        const segments = byId.get(id);
        if (!segments) return null;
        // what each value counts as holding, on its count (all `slotEquipment` asks)
        const holds = new Map(segments.map(([from, , , h]) => [from, h]));
        const equipment = slotEquipment(
            segments.map(([from, to, value]) => ({
                from,
                to,
                value,
                kind: "lasting",
                label: "",
                settings: {},
                cueId: null,
            })),
            (count) => holds.get(count) ?? "none",
            base,
            flagOf,
        );
        return equipment
            ? { ...equipment, carries: equipment.carries.map(plain) }
            : null;
    };
}
