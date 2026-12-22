import { MOVEMENT_THRESHOLD_STEPS, type CoordinateRecord } from "./props";
import type {
    DrillGrid,
    DrillPerformer,
    DrillPoint,
    DrillSet,
    DrillTracks,
} from "./types";

/** How far a distance between two members may drift from its count-0 value, in steps. */
export const RIGID_TOLERANCE_STEPS = 0.1;

/** A merged prop must turn through more than this over the show, in degrees, unless it moves. */
const TURN_THRESHOLD_DEGREES = 1;

/** How far a merged prop's box reaches past its outermost members on each side, in source units. */
const MEMBER_HALF_SIZE_UNITS = 0.5;

/** A tuple 1 id of all zeros: no creating action is recorded, so it groups nothing. */
const NO_CREATE_GROUP = "0000000000000000";

/**
 * Merges rigid groups of prop markers into one prop each. Mutates props, sets' coordinates and tracks:
 * the merged prop keeps the lowest marker id, its position becomes the members' centroid, the other
 * members are removed everywhere. Returns each merged prop's turn per count, in degrees measured in
 * steps; the merged prop's `propAngle` is where that turn starts from.
 *
 * Candidates are prop markers that share a `createGroupId` on their first frame, two or more, and
 * that the file does not size itself. A group is rigid when its members are present on the same
 * frames and every distance between two of them stays within {@link RIGID_TOLERANCE_STEPS} of its
 * value on the group's first frame ("count 0"). A group that is not rigid is left as it is: it is never split into smaller groups.
 *
 * A rigid group merges only when it moves (its centroid's positions spread more than
 * {@link MOVEMENT_THRESHOLD_STEPS}) or turns (its turn ranges over more than 1°). A still row of
 * markers gives no evidence of being one object: real files place rows of separate props in one
 * action, so a group that does neither stays as its separate props, untouched.
 */
export function mergeRigidProps(
    props: DrillPerformer[],
    sets: DrillSet[],
    tracks: DrillTracks,
    records: ReadonlyMap<string, CoordinateRecord>,
    grid: DrillGrid,
): Record<string, (number | null)[]> {
    const turns: Record<string, (number | null)[]> = {};
    const removed = new Set<string>();

    for (const memberIds of candidateGroups(props, records)) {
        const members = memberIds.map((id) => tracks[id]);
        if (members.some((track) => !track)) continue;
        const memberTracks = members as (DrillPoint | null)[][];
        const start = firstSharedFrame(memberTracks);
        if (start === undefined || !isRigid(memberTracks, start, grid))
            continue;

        const [a, b] = farthestPair(memberTracks, start);
        const turn = turnTrack(memberTracks[a]!, memberTracks[b]!, start, grid);
        const centroids = memberTracks[0]!.map((_, c) =>
            memberTracks[0]![c] ? centroidAt(memberTracks, c) : null,
        );
        if (
            spreadSteps(centroids, grid) <= MOVEMENT_THRESHOLD_STEPS &&
            range(turn) <= TURN_THRESHOLD_DEGREES
        ) {
            continue;
        }

        const keptId = memberIds[0]!;
        const prop = props.find((p) => p.id === keptId)!;
        prop.propParts = [...memberIds];
        prop.propSize = boxAt(memberTracks, start, a, b);
        prop.propSizeSource = "inferred";
        prop.propAngle = angleSteps(
            memberTracks[a]![start]!,
            memberTracks[b]![start]!,
            grid,
        );
        turns[keptId] = turn;
        tracks[keptId] = centroids;
        for (const set of sets) {
            if (!set.coordinates[keptId]) continue;
            const at = centroids[set.startCount];
            if (at) set.coordinates[keptId] = at;
        }
        for (const id of memberIds.slice(1)) {
            removed.add(id);
            delete tracks[id];
            for (const set of sets) delete set.coordinates[id];
        }
    }

    if (removed.size > 0) {
        const kept = props.filter((p) => !removed.has(p.id));
        props.length = 0;
        kept.forEach((p, index) => {
            props.push({
                ...p,
                label: `${p.drill_prefix}${index + 1}`,
                drill_order: index + 1,
            });
        });
    }
    return turns;
}

/**
 * Prop ids sharing a non-zero `createGroupId`, two or more, each group in `props` order. A prop
 * the file sizes itself (`propSizeSource` "file") is one object already and joins no group.
 */
function candidateGroups(
    props: readonly DrillPerformer[],
    records: ReadonlyMap<string, CoordinateRecord>,
): string[][] {
    const groups = new Map<string, string[]>();
    for (const prop of props) {
        if (prop.propSizeSource === "file") continue;
        const groupId = records.get(prop.id)?.createGroupId;
        if (groupId === undefined || groupId === NO_CREATE_GROUP) continue;
        const members = groups.get(groupId);
        if (members) members.push(prop.id);
        else groups.set(groupId, [prop.id]);
    }
    return [...groups.values()].filter((members) => members.length >= 2);
}

/**
 * The first frame every member has a record on, or undefined when the members are not present on
 * exactly the same frames.
 */
function firstSharedFrame(
    members: readonly (DrillPoint | null)[][],
): number | undefined {
    const [first, ...rest] = members;
    for (let c = 0; c < first!.length; c++) {
        const present = first![c] !== null;
        if (rest.some((track) => (track[c] !== null) !== present)) {
            return undefined;
        }
    }
    const start = first!.findIndex((p) => p !== null);
    return start < 0 ? undefined : start;
}

/** The largest distance between any two of the positions, in steps. */
function spreadSteps(
    positions: readonly (DrillPoint | null)[],
    grid: DrillGrid,
): number {
    const points = positions.filter((p): p is DrillPoint => p !== null);
    let widest = 0;
    for (let i = 0; i < points.length; i++) {
        for (let j = i + 1; j < points.length; j++) {
            widest = Math.max(
                widest,
                stepsBetween(points[i]!, points[j]!, grid),
            );
        }
    }
    return widest;
}

/** Max minus min of the values that are not null; 0 when there are none. */
function range(values: readonly (number | null)[]): number {
    const known = values.filter((v): v is number => v !== null);
    return known.length > 0 ? Math.max(...known) - Math.min(...known) : 0;
}

function stepsBetween(p: DrillPoint, q: DrillPoint, grid: DrillGrid): number {
    return Math.hypot(
        (p.x - q.x) * grid.stepsPerUnitX,
        (p.y - q.y) * grid.stepsPerUnitY,
    );
}

/** Every pairwise distance stays within tolerance of its value on frame `start`. */
function isRigid(
    members: readonly (DrillPoint | null)[][],
    start: number,
    grid: DrillGrid,
): boolean {
    for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
            const from = stepsBetween(
                members[i]![start]!,
                members[j]![start]!,
                grid,
            );
            for (let c = start; c < members[i]!.length; c++) {
                const p = members[i]![c];
                const q = members[j]![c];
                if (!p || !q) continue;
                const drift = Math.abs(stepsBetween(p, q, grid) - from);
                if (drift > RIGID_TOLERANCE_STEPS) return false;
            }
        }
    }
    return true;
}

/** Indices of the two members farthest apart on frame `start`, lower index first. */
function farthestPair(
    members: readonly (DrillPoint | null)[][],
    start: number,
): [number, number] {
    let pair: [number, number] = [0, 1];
    let widest = -1;
    for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
            const p = members[i]![start]!;
            const q = members[j]![start]!;
            const span = Math.hypot(q.x - p.x, q.y - p.y);
            if (span > widest) {
                widest = span;
                pair = [i, j];
            }
        }
    }
    return pair;
}

/**
 * The members' bounding box on frame `start`, in the prop's own frame (x along the line from
 * member `a` to member `b`), widened by half a unit each way for each member's own size.
 */
function boxAt(
    members: readonly (DrillPoint | null)[][],
    start: number,
    a: number,
    b: number,
): { width: number; depth: number; height: number } {
    const p = members[a]![start]!;
    const q = members[b]![start]!;
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    const ux = length > 0 ? (q.x - p.x) / length : 1;
    const uy = length > 0 ? (q.y - p.y) / length : 0;
    let minAlong = Infinity;
    let maxAlong = -Infinity;
    let minAcross = Infinity;
    let maxAcross = -Infinity;
    for (const track of members) {
        const m = track[start]!;
        const along = (m.x - p.x) * ux + (m.y - p.y) * uy;
        const across = -(m.x - p.x) * uy + (m.y - p.y) * ux;
        minAlong = Math.min(minAlong, along);
        maxAlong = Math.max(maxAlong, along);
        minAcross = Math.min(minAcross, across);
        maxAcross = Math.max(maxAcross, across);
    }
    return {
        width: maxAlong - minAlong + 2 * MEMBER_HALF_SIZE_UNITS,
        depth: maxAcross - minAcross + 2 * MEMBER_HALF_SIZE_UNITS,
        height: 0,
    };
}

/**
 * The angle of the line from `p` to `q` in degrees, atan2(dy, dx) in {@link DrillPoint} axes, with
 * x and y each scaled to steps first so a grid whose axes have different scales is not skewed.
 */
function angleSteps(p: DrillPoint, q: DrillPoint, grid: DrillGrid): number {
    return (
        (Math.atan2(
            (q.y - p.y) * grid.stepsPerUnitY,
            (q.x - p.x) * grid.stepsPerUnitX,
        ) *
            180) /
        Math.PI
    );
}

/**
 * Degrees the line from `from` to `to` has turned since frame `start`, per count, measured in
 * steps (see {@link angleSteps}), unwrapped so each value is within 180° of the one before. Null
 * on a frame with no record.
 */
function turnTrack(
    from: readonly (DrillPoint | null)[],
    to: readonly (DrillPoint | null)[],
    start: number,
    grid: DrillGrid,
): (number | null)[] {
    const angleAt = (c: number) => angleSteps(from[c]!, to[c]!, grid);
    const origin = angleAt(start);
    let previous = 0;
    return from.map((p, c) => {
        if (!p || !to[c]) return null;
        let turn = angleAt(c) - origin;
        turn += 360 * Math.round((previous - turn) / 360);
        previous = turn;
        return turn;
    });
}

function centroidAt(
    members: readonly (DrillPoint | null)[][],
    c: number,
): DrillPoint {
    let x = 0;
    let y = 0;
    for (const track of members) {
        x += track[c]!.x;
        y += track[c]!.y;
    }
    return { x: x / members.length, y: y / members.length };
}
