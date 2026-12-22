/**
 * What each performer does besides walking, read off the change list the source keeps on each
 * set: where they face, the animations they play and the equipment they hold.
 *
 * - Facing is the upper body's angle, which the source measures from the field (0 the audience)
 *   or from the direction of travel (180 is marching backwards). An angle from travel becomes a
 *   field angle for each move it covers, from that move's overall direction; on a hold it keeps
 *   the last direction. The lower body's angle isn't kept: OpenMarch faces a performer one way.
 * - An animation lasts until the performer's next one or the end of the move it's in; the source
 *   plays it once rather than leaving the performer in its pose.
 * - Equipment is the source's catalog id. Only a change of what kind of thing is held counts:
 *   a trumpet player picking up a flugelhorn still holds a horn.
 *
 * Every performer's state at the first set is a change at count 0; after that only changes are
 * kept.
 */
import type { DrillCarry, DrillPerformerChange } from "../types";
import type { DrlChange, DrlDocument, DrlLeg } from "./drlDocument";
import { positionAt } from "./drlPaths";

/**
 * 1 when the source's positive angles turn toward the audience's right (+x), as OpenMarch's do;
 * -1 if the other way. Unconfirmed: a performer the source shows at 90 should face side 2.
 */
const SOURCE_TURN = 1;

/** Turns smaller than this, in degrees, aren't changes. */
const SAME_FACING = 0.5;

/**
 * Guard equipment by the source's id, from which sections hold each in the sample. The
 * catalog's other guard ids aren't known yet.
 */
const GUARD_EQUIPMENT: Readonly<Record<number, DrillCarry>> = {
    2005: "flag",
    2030: "rifle",
};

/** What the source's equipment id `id` is, when known: drums are 18xx and horns 19xx. */
export function drlCarry(id: number): DrillCarry | undefined {
    if (id === 0) return "none";
    if (id >= 1800 && id < 1900) return "battery";
    if (id >= 1900 && id < 2000) return "winds";
    return GUARD_EQUIPMENT[id];
}

const wrap = (degrees: number) => {
    const d = ((degrees % 360) + 360) % 360;
    return Math.abs(d - 360) < 1e-9 ? 0 : d;
};
const turnBetween = (a: number, b: number) => {
    const d = Math.abs(wrap(a) - wrap(b));
    return Math.min(d, 360 - d);
};

/** The way a leg walks overall, as a facing in degrees; undefined if it stays put. */
function headingOf(leg: DrlLeg): number | undefined {
    const a = positionAt(leg.items, 0);
    const b = positionAt(leg.items, 1);
    const right = b.x - a.x;
    const front = -(b.y - a.y); // the source measures y toward the back
    if (Math.hypot(right, front) < 1e-3) return undefined;
    return wrap((Math.atan2(right, front) * 180) / Math.PI);
}

const changesOfKind = (changes: DrlChange[], kind: string) =>
    changes
        .filter((c) => c.kind === kind)
        .sort((a, b) => a.atCount - b.atCount);

/**
 * Every performer's changes, in count order. `setStart[s]` is the count set `s` is reached on
 * (its first subset's `startCount`).
 */
export function drlChanges(
    doc: DrlDocument,
    ids: readonly string[],
    setStart: readonly number[],
): DrillPerformerChange[] {
    const out: DrillPerformerChange[] = [];
    doc.performers.forEach((p, i) => {
        if (p.prop) return;
        const performerId = ids[i]!;
        const facing = new FacingTracker(performerId, out);
        const equipment = new EquipmentTracker(performerId, out);
        const animations: { count: number; name: string; end: number }[] = [];
        p.keyframes.forEach((kf, s) => {
            const base = setStart[s];
            const set = doc.sets[s];
            if (base === undefined || !set) return;
            const cum = [0];
            for (const sub of set.subsets) cum.push(cum.at(-1)! + sub.counts);
            facing.set(kf.changes, kf.legs, cum, base);
            const switches = changesOfKind(kf.changes, "equipment");
            if (s === 0 && !switches.some((c) => c.atCount === 0))
                equipment.hold(base, kf.equipment);
            for (const c of switches)
                if (typeof c.value === "number")
                    equipment.hold(base + c.atCount, c.value);
            for (const c of changesOfKind(kf.changes, "animation")) {
                animations.push({
                    count: base + c.atCount,
                    name: typeof c.value === "string" ? c.value : "",
                    end: base + cum.at(-1)!,
                });
            }
        });
        animations.forEach((a, k) => {
            if (!a.name) return;
            const next = animations[k + 1]?.count ?? Infinity;
            out.push({
                kind: "animation",
                performerId,
                count: a.count,
                name: a.name,
                until: Math.max(a.count + 1, Math.min(next, a.end)),
            });
        });
    });
    // Stable: each performer's changes keep their order on a shared count
    return out
        .map((c, k) => ({ c, k }))
        .sort((a, b) => a.c.count - b.c.count || a.k - b.k)
        .map(({ c }) => c);
}

/** A performer's facing through the show, adding a change each time it turns. */
class FacingTracker {
    private angle = 0;
    private fromTravel = false;
    /** The direction of the latest walk, for an angle from travel on a hold */
    private travel: number | undefined;
    private facing: number | undefined;

    constructor(
        private readonly performerId: string,
        private readonly out: DrillPerformerChange[],
    ) {}

    /** One set's turns and walks; `cum` is its subsets' counts, summed. */
    set(changes: DrlChange[], legs: DrlLeg[], cum: number[], base: number) {
        const turns = changesOfKind(changes, "upperBodyAngle");
        const walks = legs.map((leg) => {
            const start = cum[leg.startSubset] ?? 0;
            return { start, end: start + leg.counts, heading: headingOf(leg) };
        });
        const moments = [
            ...new Set([
                0,
                ...turns.map((t) => t.atCount),
                ...walks.map((w) => w.start),
            ]),
        ].sort((a, b) => a - b);
        for (const t of moments) {
            for (const turn of turns) {
                if (turn.atCount !== t || typeof turn.value !== "number")
                    continue;
                this.angle = turn.value;
                this.fromTravel = !!turn.relativeToTravel;
            }
            const walk = walks.find(
                (w) => w.start <= t && t < w.end && w.heading !== undefined,
            );
            if (walk) this.travel = walk.heading;
            this.face(base + t);
        }
    }

    private face(count: number) {
        const turned = SOURCE_TURN * this.angle;
        let degrees: number;
        if (!this.fromTravel) degrees = wrap(turned);
        else if (this.travel !== undefined)
            degrees = wrap(this.travel + turned);
        else return;
        if (
            this.facing !== undefined &&
            turnBetween(this.facing, degrees) < SAME_FACING
        )
            return;
        this.facing = degrees;
        this.out.push({
            kind: "facing",
            performerId: this.performerId,
            count,
            degrees,
        });
    }
}

/** What a performer holds through the show, adding a change when the kind of thing changes. */
class EquipmentTracker {
    private source: number | undefined;
    private carry: DrillCarry | undefined;
    private started = false;

    constructor(
        private readonly performerId: string,
        private readonly out: DrillPerformerChange[],
    ) {}

    hold(count: number, id: number) {
        if (id === this.source) return;
        this.source = id;
        const carry = drlCarry(id);
        if (this.started && carry !== undefined && carry === this.carry) return;
        this.started = true;
        this.carry = carry;
        this.out.push({
            kind: "equipment",
            performerId: this.performerId,
            count,
            ...(carry ? { carry } : {}),
            source: String(id),
        });
    }
}
