/**
 * What the cues do to each performer's figure over the show (fork #1368), as the 3D View works
 * it out: the piece Equipment cues put in their hands (`slotEquipment`) and how Position cues
 * have them hold it, horns up, down or at their side (`windowHornEvents`, `heldHornEvents`). One
 * key changes only when either does, and from it each performer's pieces and hold events.
 *
 * Only what changes a figure's outline from above is baked into its picture: the piece and its
 * hold. Facing, lights and the rest draw over the picture, so they never multiply the pictures
 * (ADR 0019).
 *
 * Pure: no three.js, React or database.
 */
import { heldAt, type CueSegment, type PerformerCarry } from "@openmarch/core";
import {
    heldHornEvents,
    slotEquipment,
} from "@/view3d/core/marchers/equipmentSpans";
import type { HornEvent } from "@/view3d/core/marchers/hornChannel";
import type { Carry } from "@/view3d/core/instruments/catalog";
import type { HoldState } from "@/view3d/core/instruments/holds";
import type { SilkShapeId } from "@/view3d/core/sizes/silkShapes";
import {
    DEFAULT_HOLD,
    windowHornEvents,
} from "@/view3d/window/performers/windowHorn";
import type { ShowCues } from "@/cues/showCues";
import type { FigureChannelOf, FigurePerformer } from "./figureLooks";

/** The compiled cues, their counts' lengths and the show's flags: all the figures read of cues. */
export interface FigureCues {
    readonly compiled: ShowCues["compiled"];
    /** Seconds per count `k`, for snaps keyed in fixed time */
    readonly secondsPerCount: (k: number) => number;
    readonly flags: readonly { value: string; shape: SilkShapeId }[];
}

/** One Equipment segment as the figures read it: from, to, value, what the value counts as. */
type EquipmentRow = [number, number, string | null, PerformerCarry];
/** One hold event: from, to, the hold, a transition's start hold (null for a hold). */
type HornRow = [number, number, HoldState, HoldState | null];

interface PerformerRows {
    /** Equipment, for a performer an Equipment cue reaches */
    e?: EquipmentRow[];
    /** Hold events, for a performer a Position cue moves off the default hold */
    h?: HornRow[];
}

/**
 * Each performer's Equipment and hold events over the show, as one key that changes only when
 * what they hold or how does (a cue edit elsewhere leaves it alone): rows only for performers a
 * cue reaches, and the show flags' values and silk shapes. "" when no cue changes a figure; null
 * until the cues have compiled.
 */
export function figureCueKeyOf(
    performers: readonly FigurePerformer[],
    cues: FigureCues | null,
): string | null {
    if (!cues) return null;
    const rows: [number, PerformerRows][] = [];
    for (const p of performers) {
        const out: PerformerRows = {};
        const equipment = cues.compiled.segments(p.id, "equipment");
        // everyone no Equipment cue reaches holds their own all show
        if (equipment.some((seg) => seg.cueId !== null))
            out.e = equipment
                .filter((seg) => seg.to > seg.from)
                .map((seg) => [
                    seg.from,
                    seg.to,
                    seg.value,
                    heldAt(cues.compiled, p.id, seg.from),
                ]);
        const events = windowHornEvents(
            cues.compiled.segments(p.id, "position"),
            { secondsPerCount: cues.secondsPerCount },
        );
        if (events.some((e) => e.state !== DEFAULT_HOLD || e.fromState))
            out.h = events.map((e) => [e.from, e.to, e.state, e.fromState]);
        if (out.e?.length || out.h) rows.push([p.id, out]);
    }
    if (rows.length === 0) return "";
    const flags = cues.flags.map((f) => [f.value, f.shape]);
    return JSON.stringify({ rows, flags });
}

/** A show flag's design isn't on figures yet (#1385): it stays out of the look. */
const plain = (carry: Carry | null): Carry | null => {
    if (!carry || carry.artwork === undefined) return carry;
    const { artwork: _, ...rest } = carry;
    return rest;
};

const segmentOf = ([from, to, value]: EquipmentRow): CueSegment => ({
    from,
    to,
    value,
    kind: "lasting",
    label: "",
    settings: {},
    cueId: null,
});

/**
 * What `figureCueKeyOf` wrote, as `showFigureLooks` reads it, by the 3D View's own rules: the
 * piece a value puts in hand (`slotEquipment`; a show flag is the 6 ft flag in its silk shape)
 * and each piece's holds, a change of piece starting on the default hold (`heldHornEvents`).
 */
export function figureChannelOfKey(key: string): FigureChannelOf | undefined {
    if (!key) return undefined;
    const { rows, flags } = JSON.parse(key) as {
        rows: [number, PerformerRows][];
        flags: [string, SilkShapeId][];
    };
    const byId = new Map(rows);
    const shapeOf = new Map(flags);
    const flagOf = (value: string) => {
        const shape = shapeOf.get(value);
        return shape === undefined ? undefined : { shape, artwork: 0 };
    };
    return (id, base) => {
        const row = byId.get(id);
        if (!row) return null;
        // what each value counts as holding, on its count (all `slotEquipment` asks)
        const holds = new Map((row.e ?? []).map(([from, , , h]) => [from, h]));
        const equipment = row.e
            ? slotEquipment(
                  row.e.map(segmentOf),
                  (count) => holds.get(count) ?? "none",
                  base,
                  flagOf,
              )
            : null;
        const events: HornEvent[] = (
            row.h ?? [[0, 0, DEFAULT_HOLD, null] as HornRow]
        ).map(([from, to, state, fromState]) => ({
            from,
            to,
            state,
            fromState,
        }));
        if (equipment)
            return {
                carries: equipment.carries.map(plain),
                events: heldHornEvents(events, equipment, DEFAULT_HOLD),
            };
        if (!row.h || !base) return null;
        return {
            carries: [base],
            events: events.map((e) => ({ ...e, held: 0 })),
        };
    };
}
