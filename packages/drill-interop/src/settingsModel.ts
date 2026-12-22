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
 * Only the facing at the start is kept; a later change of facing turns nothing.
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
 * What an equipment category holds (Answer B, from label prefixes; inferred). Category 1 holds
 * nothing only with id 1. Category 5 is guard equipment: which piece goes by the id's thousands
 * ({@link GUARD_BANDS}).
 */
const EQUIPMENT_CARRY: Readonly<Record<number, DrillCarry | undefined>> = {
    2: "winds",
    3: "winds",
    4: "battery",
};

/**
 * Category 5's thousands: 5000s (and 5500s) flags, 6000s rifles, 7000s sabres. Inferred from the
 * catalog's order and how often each is held, not read (`FORMAT.md` §2.10, Answer E): the
 * 5000s are by far the commonest, and guard performers switch between 5000 and 6000.
 */
const GUARD_BANDS: Readonly<Record<number, "flag" | "rifle" | "sabre">> = {
    5: "flag",
    6: "rifle",
    7: "sabre",
};

/**
 * The instrument each wind and battery id is (`FORMAT.md` §2.10, Answer E). Inferred from the
 * label prefixes of the performers holding each id at count 0 over the corpus, not read: the
 * `TxD1` catalog holds the ids alone, no names. Ids not listed (2001, a 4000s id past 4006, ...)
 * have no instrument.
 */
const EQUIPMENT_INSTRUMENT: Readonly<Record<number, DrillInstrument>> = {
    2000: "flute",
    2002: "clarinet",
    2003: "bass clarinet",
    2004: "alto sax",
    2005: "tenor sax",
    2006: "bari sax",
    3000: "trumpet",
    3001: "baritone",
    3002: "tuba",
    3003: "mellophone",
    3004: "tuba",
    3005: "trombone",
    4000: "snare",
    4001: "tenors",
    // the bass drums, one id per size
    4002: "bass drum",
    4003: "bass drum",
    4004: "bass drum",
    4005: "bass drum",
    4006: "bass drum",
};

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
 * A record's equipment as a change's `carry`, `instrument` and `source`. A delta may leave the
 * category 0 and give only the id; the id's thousands band follows the category (1 for ids under
 * 1000, 2 to 4 for their thousands, 5 for the 5000s to 7000s). An id of 8000 or above has no
 * known band: its category stays 0 and its carry unknown.
 */
export function equipmentOf({
    category,
    id,
}: {
    category: number;
    id: number;
}): { carry?: DrillCarry; instrument?: DrillInstrument; source: string } {
    if (category === 0) {
        const band = Math.floor(id / 1000);
        category = band === 0 ? 1 : band < 8 ? Math.min(band, 5) : 0;
    }
    const guard =
        category === 5 ? GUARD_BANDS[Math.floor(id / 1000)] : undefined;
    const carry =
        category === 1
            ? id === 1
                ? "none"
                : undefined
            : (guard ?? EQUIPMENT_CARRY[category]);
    const instrument =
        guard ??
        (category === 2 || category === 3 || category === 4
            ? EQUIPMENT_INSTRUMENT[id]
            : undefined);
    return {
        ...(carry ? { carry } : {}),
        ...(instrument ? { instrument } : {}),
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
 *   of the same instrument (or, for an id with no instrument, the same known carry) emits nothing.
 * - Visuals (c2): the file holds ids, not names, so a visual is the animation `"visual <id>"`,
 *   lasting until the performer's next visual change or the end of the move it is in. A change to
 *   visual 0 only ends the one before; one restating the visual in force changes nothing.
 * - March style (c10): compared with the commonest style among the performers at count 0, so a
 *   performer (at count 0 or appearing later) emits a style only where it differs from that, then
 *   on each change. A later delta's style 0 is read as unchanged unless some performer's count-0
 *   record holds style 0.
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
    },
): DrillPerformerChange[] {
    const { performerIds, travelDegrees, setCounts } = opts;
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
        }
    >();
    const same = (a: number, b: number) => a === b;
    // Two ids of one instrument (or, without one, of one carry) are the same equipment
    const held = (e: Equipment) => e.instrument ?? e.carry;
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
