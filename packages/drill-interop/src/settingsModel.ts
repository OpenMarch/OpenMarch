import type { DrillDocument } from "./document";
import {
    SHAPE_MODEL_MIN,
    type PictureSlot,
    type SettingsRecord,
} from "./settings";
import type {
    DrillCarry,
    DrillGrid,
    DrillInstrument,
    DrillPerformer,
    DrillPerformerChange,
    DrillTracks,
} from "./types";

/**
 * What the per-marker settings (`settings.ts`, `FORMAT.md` §2.10) mean for the show. The
 * reader there only reads bytes; this module decides what a record makes of a marker.
 */

/** Yards in one 8-to-5 step. */
const YARDS_PER_STEP = 0.625;

/**
 * Each marker's settings in force at count 0. The `VIS2` chunk after the count-0 frame holds a
 * record for every marker, and that record is taken. A marker that chunk does not name, or every
 * marker when that chunk was rejected (the first chunk read is then a later one, holding deltas),
 * takes its first record that sets a model. A later record that changes a model changes nothing
 * here.
 */
export function settingsAtStart(
    settings: DrillDocument["settings"],
): Map<string, SettingsRecord> {
    const start = new Map<string, SettingsRecord>();
    const chunks = settings ?? [];
    const first = chunks[0]?.count === 0 ? chunks[0] : undefined;
    for (const record of first?.records ?? []) {
        if (!start.has(record.markerId)) start.set(record.markerId, record);
    }
    for (const chunk of first ? chunks.slice(1) : chunks) {
        for (const record of chunk.records) {
            if (record.model === undefined || start.has(record.markerId)) {
                continue;
            }
            start.set(record.markerId, record);
        }
    }
    return start;
}

/**
 * propSize, propSizeSource "file", propModel, propImage and propAngle for a shape-model marker;
 * null for a figure or an unsized record.
 *
 * The size's three values map `a` → width, `b` → height, `c` → depth. That order is inferred from
 * one example (a flat panel 2.667 × 4 × 0 yards that stands 4 yards tall), not measured. Each is
 * converted from yards to source units: width and height with the grid's X steps per unit, depth
 * (which runs along Y) with its Y steps per unit, as the `.om` writer and the desktop importer
 * convert them back. `propImage` is the base
 * name of the picture the record's slot lists, when the slot list has that slot; whether the
 * package holds that picture is checked where the package's images are known.
 *
 * `propAngle` is set when the record's facing is not toward the audience: the prop's front faces
 * that way ({@link facingDegrees}, so {@link FACING_SIGN} decides which way it turns), and its
 * width runs a quarter turn clockwise from it, seen from above with the audience below, as at
 * facing 0 (front +y, width +x). A facing that follows travel (a marcher's mode) is left out.
 * Only the facing at the start is kept; a later change of facing turns nothing
 * ({@link markersTurningLater} says which props have one).
 */
export function propFacts(
    record: SettingsRecord,
    slots: PictureSlot[],
    grid: { stepsPerUnitX: number; stepsPerUnitY: number },
): Pick<
    DrillPerformer,
    "propSize" | "propSizeSource" | "propModel" | "propImage" | "propAngle"
> | null {
    const { model, size } = record;
    if (model === undefined || model < SHAPE_MODEL_MIN || !size) return null;
    const units = (yards: number, stepsPerUnit = grid.stepsPerUnitX) =>
        yards / YARDS_PER_STEP / stepsPerUnit;
    const image = slots.find((s) => s.slot === record.pictureSlot)?.name;
    const angle = startAngle(record);
    return {
        propSize: {
            width: units(size.a),
            depth: units(size.c, grid.stepsPerUnitY),
            height: units(size.b),
        },
        propSizeSource: "file",
        propModel: model,
        ...(image === undefined ? {} : { propImage: image }),
        ...(angle === undefined ? {} : { propAngle: angle }),
    };
}

/** A later facing within this many degrees of the starting one is no turn. */
const TURNS_LATER_DEGREES = 1;

/**
 * The markers a later record turns to another facing than the one they start with. A facing that
 * follows travel is left out, as {@link propFacts} leaves it out at the start; a record that gives
 * no mode keeps the marker's last one.
 */
export function markersTurningLater(
    settings: DrillDocument["settings"],
): Set<string> {
    const modes = new Map<string, string>();
    const absolute = (
        { facing, facingMode }: SettingsRecord,
        mode = facingMode?.join(","),
    ) =>
        facing === undefined || followTravelTurn(mode) !== undefined
            ? undefined
            : facingDegrees(facing);
    const start = settingsAtStart(settings);
    const turning = new Set<string>();
    for (const chunk of settings ?? []) {
        for (const record of chunk.records) {
            if (record.facingMode)
                modes.set(record.markerId, record.facingMode.join(","));
            const first = start.get(record.markerId);
            if (!first || record === first) continue;
            const to = absolute(record, modes.get(record.markerId));
            if (to === undefined) continue;
            const apart = Math.abs(to - (absolute(first) ?? 0));
            if (Math.min(apart, 360 - apart) > TURNS_LATER_DEGREES)
                turning.add(record.markerId);
        }
    }
    return turning;
}

/**
 * The base name of the picture a performer's record names (its slot in the slot list), as
 * {@link propFacts} names a prop's; undefined without a record, a slot, or that slot in the list.
 * Whether the package holds the picture is checked where its images are known.
 */
export function wornImageOf(
    record: SettingsRecord | undefined,
    slots: PictureSlot[],
): string | undefined {
    if (record?.pictureSlot === undefined) return undefined;
    return slots.find((s) => s.slot === record.pictureSlot)?.name;
}

/**
 * A prop record's facing as its width's angle (`DrillPerformer.propAngle`: atan2(dy, dx) in
 * DrillPoint axes, -180 exclusive to 180), or undefined when it faces the audience, holds no
 * facing, or follows travel. Facing f (0 the audience, +y; 90 its right, +x) points the front
 * along (sin f, cos f); the width is that turned to (cos f, -sin f), angle -f.
 */
function startAngle({
    facing,
    facingMode,
}: SettingsRecord): number | undefined {
    if (facing === undefined) return undefined;
    if (followTravelTurn(facingMode?.join(",")) !== undefined) return undefined;
    const degrees = facingDegrees(facing);
    if (degrees === 0) return undefined;
    return degrees >= 180 ? 360 - degrees : -degrees;
}

/**
 * The raw facing (radians) that faces the audience. Inferred, not measured: 0 is the commonest
 * facing at count 0 (`FORMAT.md` §2.10, Answer A), and a band is assumed to face the
 * audience there.
 */
export const FACING_FRONT_RAW = 0;
/**
 * +1 when a growing raw facing turns toward the audience's right (raw π/2 = 90°), -1 if toward
 * the left. Inferred from one mode only (Answer A: the facing a mode 0,3 delta sets tracks the
 * move's travel under +1); flip it here if a show proves it wrong.
 */
export const FACING_SIGN = 1;

/**
 * Facing modes (as stored, the two u16 joined) whose facing follows the direction of travel, and
 * the turn from travel each holds, in degrees: 0,3 faces the way it moves, 13,1 marches backward,
 * 3,0 faces left of travel. Inferred from Answer A's `records` lines, where the stored facing minus
 * travel peaks at these angles (under {@link FACING_SIGN} +1). The stored angle there already
 * equals about travel plus this turn, so it is not added again: the facing is travel plus the turn.
 * Every other mode, including the free-angle ones (257,259, 257,261, 258,259) whose meaning is not
 * settled, is read as an absolute angle.
 */
const FOLLOW_TRAVEL_TURN: ReadonlyMap<string, number> = new Map([
    ["0,3", 0],
    ["13,1", 180],
    ["3,0", 270],
]);

/**
 * One equipment id (`VIS2` c7 category, c8 id; `FORMAT.md` §2.10, Answer F), from the source
 * application's asset index: its category, a generic name of our own, and what OpenMarch makes of
 * it. `carry` is the kind of thing held, which an Equipment cue can carry; `instrument` is set
 * where an OpenMarch section draws it. A piece with neither (an air blade, a small sphere) has no
 * section or cue yet, and the import names it by `name`.
 */
export interface DrillEquipment {
    id: number;
    category: number;
    name: string;
    carry?: DrillCarry;
    instrument?: DrillInstrument;
}

/** `n` ids from `first` with one name and meaning */
const run = (
    first: number,
    n: number,
    entry: Omit<DrillEquipment, "id">,
): DrillEquipment[] =>
    Array.from({ length: n }, (_, i) => ({ id: first + i, ...entry }));

const wind = (id: number, name: string, instrument?: DrillInstrument) => ({
    id,
    category: id < 3000 ? 2 : 3,
    name,
    carry: "winds" as const,
    ...(instrument ? { instrument } : {}),
});

const drum = (id: number, name: string, instrument?: DrillInstrument) => ({
    id,
    category: 4,
    name,
    carry: "battery" as const,
    ...(instrument ? { instrument } : {}),
});

const flag = {
    category: 5,
    name: "flag",
    carry: "flag",
    instrument: "flag",
} as const;

/**
 * Every equipment id in the source application's asset index (61 ids). Category 1 holds only id
 * 1, nothing; 2 woodwinds, 3 brass, 4 percussion, 5 guard equipment. The contra and the
 * sousaphone are both the Tuba section; the French horn and the marching xylophone have no section,
 * so they are a horn and a drum held in the performer's own section. Ids the index doesn't list
 * are unknown.
 */
export const DRILL_EQUIPMENT: readonly DrillEquipment[] = [
    { id: 1, category: 1, name: "nothing", carry: "none" },
    wind(2000, "flute", "flute"),
    wind(2001, "piccolo", "piccolo"),
    wind(2002, "clarinet", "clarinet"),
    wind(2003, "bass clarinet", "bass clarinet"),
    wind(2004, "alto saxophone", "alto sax"),
    wind(2005, "tenor saxophone", "tenor sax"),
    wind(2006, "baritone saxophone", "bari sax"),
    wind(3000, "trumpet", "trumpet"),
    wind(3001, "baritone", "baritone"),
    wind(3002, "contra", "tuba"),
    wind(3003, "mellophone", "mellophone"),
    wind(3004, "sousaphone", "tuba"),
    wind(3005, "trombone", "trombone"),
    wind(3006, "French horn"),
    drum(4000, "snare drum", "snare"),
    drum(4001, "tenor drums", "tenors"),
    // the bass drums, one id per size
    ...run(4002, 5, {
        category: 4,
        name: "bass drum",
        carry: "battery",
        instrument: "bass drum",
    }),
    drum(4007, "cymbals", "cymbals"),
    drum(4008, "marching xylophone"),
    drum(4009, "sling snare drum", "snare"),
    // flags, single and double sided, 5000 to 5023 but the two batons
    ...run(5000, 14, flag),
    ...run(5014, 2, { category: 5, name: "baton", instrument: "baton" }),
    ...run(5016, 8, flag),
    { id: 5024, category: 5, name: "small sphere" },
    { id: 5025, category: 5, name: "small prism" },
    { id: 5026, ...flag },
    { id: 5027, category: 5, name: "small box" },
    ...run(6000, 2, {
        category: 5,
        name: "rifle",
        carry: "rifle",
        instrument: "rifle",
    }),
    // a spinning blade, the guard's
    ...run(6002, 2, { category: 5, name: "air blade" }),
    ...run(7000, 2, {
        category: 5,
        name: "sabre",
        carry: "sabre",
        instrument: "sabre",
    }),
    ...run(7002, 2, {
        category: 5,
        name: "drum major baton",
        instrument: "drum major baton",
    }),
];

const EQUIPMENT_BY_ID: ReadonlyMap<number, DrillEquipment> = new Map(
    DRILL_EQUIPMENT.map((e) => [e.id, e]),
);

/** The index's entry for a source id (`"<category>:<id>"`), or undefined for an id it doesn't list */
function equipmentEntry(category: number, id: number) {
    const entry = EQUIPMENT_BY_ID.get(id);
    return entry && (category === 0 || category === entry.category)
        ? entry
        : undefined;
}

/**
 * The generic name of the equipment an equipment change's `source` (`"<category>:<id>"`) names,
 * from the source application's asset index; undefined for an id it doesn't list.
 */
export function equipmentNameOf(source: string): string | undefined {
    const match = /^(\d+):(\d+)$/.exec(source);
    if (!match) return undefined;
    return equipmentEntry(Number(match[1]), Number(match[2]))?.name;
}

/** Facings closer than this many degrees are the same facing. */
const FACING_ROUND = 0.1;

const wrap = (degrees: number) => {
    const rounded = Math.round(degrees / FACING_ROUND) * FACING_ROUND;
    const d = ((rounded % 360) + 360) % 360;
    return Math.abs(d - 360) < 1e-9 ? 0 : Number(d.toFixed(1));
};

/** A raw facing in radians as the model's degrees (0 the audience, 90 its right). */
export const facingDegrees = (raw: number) =>
    wrap((FACING_SIGN * (raw - FACING_FRONT_RAW) * 180) / Math.PI);

/**
 * Where a change with counts byte `n` in a record at `count` lands (Answer C, inferred): a
 * positive N starts at the record's count, a negative N ends there, having run |N| counts. The
 * model has no turn length, so only where it starts is kept.
 *
 * The landing is clamped so a performer's changes of one kind keep the file's order: strictly
 * after `previous` (that performer's last change of the kind, -1 for none), and never on count 0
 * unless the record is at count 0: `max(previous + 1, count − |N|, 1)`. It never lands past the
 * record's own count: when `previous + 1` is past it, it lands on the record's count (on
 * `previous`, should the chunks run backward) and replaces the change there.
 */
function landing(count: number, n: number | undefined, previous: number) {
    if (count === 0) return 0;
    const start = n !== undefined && n < 0 ? count + n : count;
    const at = Math.max(previous + 1, start, 1);
    return at > count ? Math.max(count, previous) : at;
}

/** One performer's changes of one kind, in count order, each strictly after the one before. */
class Timeline<V> {
    readonly entries: { count: number; value: V }[] = [];

    /**
     * @param same Whether two values are the same change.
     * @param initial The value in force before the first entry, if any.
     */
    constructor(
        private readonly same: (a: V, b: V) => boolean,
        private readonly initial?: V,
    ) {}

    /** The count of the last change, -1 for none. */
    get last() {
        return this.entries.at(-1)?.count ?? -1;
    }

    /** The value in force after the last change. */
    get current() {
        return this.entries.at(-1)?.value ?? this.initial;
    }

    /**
     * Sets `value` from `at` on. A value equal to the one in force changes nothing; one landing on
     * the last change's count replaces that change.
     */
    set(at: number, value: V) {
        const inForce = (v: V | undefined) =>
            v !== undefined && this.same(v, value);
        if (inForce(this.current)) return;
        if (this.entries.length > 0 && this.last === at) {
            this.entries.pop();
            if (inForce(this.current)) return;
        }
        this.entries.push({ count: at, value });
    }
}

/**
 * A record's equipment as a change's `carry`, `instrument` and `source`, by
 * {@link DRILL_EQUIPMENT}. A delta may leave the category 0 and give only the id; the category is
 * then the id's (for an id the index doesn't list, its thousands band: 1 under 1000, 2 to 4 for
 * their thousands, 5 for the 5000s to 7000s, else 0). An id the index doesn't list, or lists under
 * another category, has no carry or instrument.
 */
export function equipmentOf({
    category,
    id,
}: {
    category: number;
    id: number;
}): { carry?: DrillCarry; instrument?: DrillInstrument; source: string } {
    const entry = equipmentEntry(category, id);
    if (category === 0) {
        const band = Math.floor(id / 1000);
        category =
            entry?.category ??
            (band === 0 ? 1 : band < 8 ? Math.min(band, 5) : 0);
    }
    return {
        ...(entry?.carry ? { carry: entry.carry } : {}),
        ...(entry?.instrument ? { instrument: entry.instrument } : {}),
        source: `${category}:${id}`,
    };
}

/** The turn from travel a facing mode (`"a,b"`) holds, or undefined for an absolute mode. */
export const followTravelTurn = (mode: string | undefined) =>
    FOLLOW_TRAVEL_TURN.get(mode ?? "");

/** The commonest value, the first seen on a tie; undefined for none. */
function commonest(values: number[]): number | undefined {
    const tally = new Map<number, number>();
    for (const v of values) tally.set(v, (tally.get(v) ?? 0) + 1);
    let best: number | undefined;
    for (const [v, n] of tally)
        if (best === undefined || n > tally.get(best)!) best = v;
    return best;
}

/**
 * Each performer's facing, equipment, visuals and march style from the settings, in count order,
 * each performer's state at count 0 first (`DrillShow.changes`). Only `performerIds` get changes:
 * props and markers outside the cast get none.
 *
 * - Landing: a change lands on its record's count, or |N| counts earlier for a negative counts
 *   byte N, clamped to `max(previous + 1, count − |N|, 1)`, where `previous` is the count of that
 *   performer's last change of the same kind, and never past the record's count ({@link landing}).
 *   So each performer has at most one change of a kind at count 0, made only by a count-0 record,
 *   then changes of that kind on strictly increasing counts, and the last one holds the value of
 *   the performer's last record that sets one. A change landing on the count of the one before
 *   replaces it.
 * - Facing: raw radians become degrees with {@link FACING_FRONT_RAW} and {@link FACING_SIGN},
 *   rounded to 0.1°. A mode that follows travel ({@link FOLLOW_TRAVEL_TURN}) is resolved with
 *   `travelDegrees` at the count the change lands on, and skipped when that is null. A facing
 *   equal to the one in force emits nothing.
 * - Equipment: `carry`, `instrument` and `source` from {@link equipmentOf}. A change to another id
 *   of the same instrument (or, for an id with no instrument, of the same name, then the same
 *   known carry) emits nothing.
 * - Visuals (c2): the file holds ids, not names, so a visual is the animation `"visual <id>"`,
 *   lasting until the performer's next visual change or the end of the move it is in. A change to
 *   visual 0 only ends the one before; one restating the visual in force changes nothing.
 * - March style (c10): compared with the commonest style among the performers at count 0, so a
 *   performer (at count 0 or appearing later) emits a style only where it differs from that, then
 *   on each change. A later delta's style 0 is read as unchanged unless some performer's count-0
 *   record holds style 0.
 * - Picture (c31, with `pictures`): the slot's base name ({@link wornImageOf}), landing as
 *   equipment does. The picture worn at the start (`pictures.atStart`) is not a change, so only
 *   later changes to another picture are emitted. A slot 0 is read as unchanged, so no change
 *   takes a picture off.
 */
export function settingsChanges(
    settings: NonNullable<DrillDocument["settings"]>,
    opts: {
        /** Every marcher: the cast and the supplemental performers. Props get no changes. */
        performerIds: Set<string>;
        /** The direction of travel of the move holding `count`, for a facing that follows it. */
        travelDegrees(markerId: string, count: number): number | null;
        /** Each set's startCount. */
        setCounts: number[];
        /** The slot list, and the picture each performer wears at the start, by id */
        pictures?: {
            slots: PictureSlot[];
            atStart: ReadonlyMap<string, string>;
        };
    },
): DrillPerformerChange[] {
    const { performerIds, travelDegrees, setCounts, pictures } = opts;
    const startStyles = settings
        .filter((chunk) => chunk.count === 0)
        .flatMap((chunk) => chunk.records)
        .filter((r) => performerIds.has(r.markerId) && r.style !== undefined)
        .map((r) => r.style!);
    const startStyle = commonest(startStyles);
    const zeroIsStyle = startStyles.includes(0);
    type Equipment = ReturnType<typeof equipmentOf>;
    const state = new Map<
        string,
        {
            mode?: string;
            facing: Timeline<number>;
            equipment: Timeline<Equipment>;
            style: Timeline<number>;
            visual: Timeline<number>;
            picture: Timeline<string>;
        }
    >();
    const same = (a: number, b: number) => a === b;
    // Two ids of one instrument (or, without one, of one name, then of one carry) are the same
    // equipment
    const held = (e: Equipment) =>
        e.instrument ?? equipmentNameOf(e.source) ?? e.carry;
    const sameEquipment = (a: Equipment, b: Equipment) =>
        a.source === b.source || (held(a) !== undefined && held(a) === held(b));

    for (const { count, records } of settings) {
        for (const record of records) {
            const performerId = record.markerId;
            if (!performerIds.has(performerId)) continue;
            let s = state.get(performerId);
            if (!s) {
                s = {
                    facing: new Timeline(same),
                    equipment: new Timeline(sameEquipment),
                    style: new Timeline(same, startStyle),
                    visual: new Timeline(same),
                    picture: new Timeline<string>(
                        (a, b) => a === b,
                        pictures?.atStart.get(performerId),
                    ),
                };
                state.set(performerId, s);
            }

            if (record.facingMode) s.mode = record.facingMode.join(",");
            if (record.facing !== undefined) {
                const at = landing(count, record.facingCounts, s.facing.last);
                const turn = followTravelTurn(s.mode);
                const travel =
                    turn === undefined ? null : travelDegrees(performerId, at);
                if (turn === undefined) {
                    s.facing.set(at, facingDegrees(record.facing));
                } else if (travel !== null) {
                    s.facing.set(at, wrap(travel + turn));
                }
            }

            if (record.equipment) {
                s.equipment.set(
                    landing(count, undefined, s.equipment.last),
                    equipmentOf(record.equipment),
                );
            }

            const unchangedStyle =
                count > 0 &&
                record.style === 0 &&
                record.styleCounts !== undefined &&
                !zeroIsStyle;
            if (record.style !== undefined && !unchangedStyle) {
                s.style.set(
                    landing(count, record.styleCounts, s.style.last),
                    record.style,
                );
            }

            if (record.visual !== undefined) {
                s.visual.set(
                    landing(count, record.visualCounts, s.visual.last),
                    record.visual,
                );
            }

            const image = pictures && wornImageOf(record, pictures.slots);
            if (image !== undefined) {
                s.picture.set(landing(count, undefined, s.picture.last), image);
            }
        }
    }

    const out: DrillPerformerChange[] = [];
    for (const [performerId, s] of state) {
        for (const { count, value } of s.facing.entries) {
            out.push({ kind: "facing", performerId, count, degrees: value });
        }
        for (const { count, value } of s.equipment.entries) {
            out.push({ kind: "equipment", performerId, count, ...value });
        }
        for (const { count, value } of s.style.entries) {
            out.push({
                kind: "style",
                performerId,
                count,
                source: String(value),
            });
        }
        for (const { count, value } of s.picture.entries) {
            out.push({ kind: "picture", performerId, count, image: value });
        }
        const visuals = s.visual.entries;
        visuals.forEach(({ count, value }, k) => {
            if (value === 0) return;
            const next = visuals[k + 1]?.count ?? Infinity;
            const moveEnd = setCounts.find((c) => c > count) ?? Infinity;
            const end = Math.min(next, moveEnd);
            out.push({
                kind: "animation",
                performerId,
                count,
                name: `visual ${value}`,
                until: Number.isFinite(end)
                    ? Math.max(count + 1, end)
                    : count + 1,
            });
        });
    }

    // Stable: each performer's changes keep their order on a shared count
    return out
        .map((c, k) => ({ c, k }))
        .sort((a, b) => a.c.count - b.c.count || a.k - b.k)
        .map(({ c }) => c);
}

/**
 * The direction a marker travels over the move (set to set) holding `count`, as a facing in
 * degrees (0 toward the audience, 90 toward its right), measured in steps; null when the count is
 * past the last set, the marker is missing from either end, or it does not move.
 */
export function moveTravel(
    tracks: DrillTracks,
    grid: Pick<DrillGrid, "stepsPerUnitX" | "stepsPerUnitY">,
    setCounts: number[],
): (markerId: string, count: number) => number | null {
    return (markerId, count) => {
        const i = setCounts.findIndex(
            (start, k) => start <= count && count < (setCounts[k + 1] ?? -1),
        );
        if (i < 0) return null;
        const a = tracks[markerId]?.[setCounts[i]!];
        const b = tracks[markerId]?.[setCounts[i + 1]!];
        if (!a || !b) return null;
        const right = (b.x - a.x) * grid.stepsPerUnitX;
        const front = (b.y - a.y) * grid.stepsPerUnitY;
        if (Math.hypot(right, front) < 1e-3) return null;
        return wrap((Math.atan2(right, front) * 180) / Math.PI);
    };
}
