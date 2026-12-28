import type { DrillGrid, DrillPerformer, DrillPoint } from "./types";
import {
    fieldDepthSteps,
    halfWidthSteps,
    stepsFromNearestSideline,
    xUnitsToSteps,
    yUnitsToStepsFromCenter,
} from "./coords";

/** A decoded coordinate record from a page frame's encrypted block. */
export interface CoordinateRecord {
    id: string;
    symbol: string;
    point: DrillPoint;
    /**
     * Tuple 0 id: bytes 0–7 of the 69-byte record as 16 hex chars (§2.6). The
     * action that last formed the marker. Every marker the author placed in one
     * action shares it on that frame. Undefined when the table is unreadable.
     *
     * Markers formed together are one object — a line of platforms, a ring of
     * reference ticks — so classification is decided for the whole group. See
     * {@link discoverMarkers}.
     */
    formGroupId?: string;
    /** u16 at offset 8, big-endian: the marker's place in that action. */
    formSlot?: number;
    /** Tuple 1 id: bytes 10–17 as 16 hex chars. Nearly fixed per marker. */
    createGroupId?: string;
    /** u16 at offset 18. */
    createSlot?: number;
    /** Byte 41: a 0-based index into the `COLR` palette, fixed for the marker's life. */
    colorIndex?: number;
}

/** Minimum spread between sampled positions to treat a marker as moving, in steps. */
export const MOVEMENT_THRESHOLD_STEPS = 0.8;

// All thresholds are in real 8-to-5 steps and measured against the grid's own
// landmarks (via `coords.ts`), so they hold for any field size, unit, or grid.
/** On a sideline or endline. */
const LINE_TOLERANCE_STEPS = 1;
/** Yard-number / hash reference ticks hug the sidelines a few steps in. */
const SIDELINE_BAND_STEPS = 8;
/**
 * …and stay near the middle of the field horizontally. Measured: the widest
 * reference tick in this band sits 14 steps from center, while a prop parked on
 * the 35 sits at 24. Anything wider than this is a placed object, not geometry.
 */
const SIDELINE_BAND_HALF_WIDTH_STEPS = 16;
/** The center-of-field reference dot cluster. */
const CENTER_RADIUS_Y_STEPS = 4;
const CENTER_RADIUS_X_STEPS = 8;
/**
 * How far past a sideline a prop may stand. Backdrops, scrims, and pit equipment
 * are staged off the field, so depth alone cannot disqualify a marker. Reference
 * ticks that sit outside a line hug it (measured: never more than one step), and
 * are caught by {@link LINE_TOLERANCE_STEPS} before this is consulted.
 */
const PROP_OUTSIDE_SIDELINE_STEPS = 6;

/**
 * Heuristic filter for design/reference markers — the grid ticks, yard-number
 * arcs, and center reference dots the author leaves on the field. All tests are
 * expressed in steps relative to the grid's real landmarks (sidelines, endlines,
 * center), not hardcoded source-unit positions, so they scale to any field.
 * Position alone is not enough — reference ids are also static across the show.
 */
export function isLikelyReferenceMarker(
    point: DrillPoint,
    grid: DrillGrid,
): boolean {
    const fromSideline = stepsFromNearestSideline(point, grid);
    const xSteps = Math.abs(xUnitsToSteps(point.x, grid));
    const yFromCenter = Math.abs(yUnitsToStepsFromCenter(point.y, grid));
    const halfDepth = fieldDepthSteps(grid) / 2;

    // A sideline ends at the endlines: a podium staged beside the field and level with it is on
    // neither line
    const onSideline =
        fromSideline <= LINE_TOLERANCE_STEPS &&
        xSteps <= halfWidthSteps(grid) + LINE_TOLERANCE_STEPS;
    // An endline ends at the sidelines: a podium staged in front of a corner is on neither
    const onEndline =
        Math.abs(xSteps - halfWidthSteps(grid)) <= LINE_TOLERANCE_STEPS &&
        yFromCenter <= halfDepth + LINE_TOLERANCE_STEPS;
    // The yard-number band is painted *on* the field, so it only reaches
    // markers inside the sidelines — plus the line itself, since ticks drawn on
    // a sideline can land a hair outside it. A marker further out than that is
    // staged equipment, not geometry.
    const inSidelineBand =
        yFromCenter <= halfDepth + LINE_TOLERANCE_STEPS &&
        fromSideline <= SIDELINE_BAND_STEPS &&
        xSteps <= SIDELINE_BAND_HALF_WIDTH_STEPS;
    const nearCenter =
        yFromCenter <= CENTER_RADIUS_Y_STEPS && xSteps <= CENTER_RADIUS_X_STEPS;

    return onSideline || onEndline || inSidelineBand || nearCenter;
}

/**
 * A position a static prop could occupy — anywhere on the field, or staged just
 * off it, that is not reference geometry. Props are not confined to the
 * interior: backdrops and pit equipment stand behind a sideline.
 */
export function isLikelyPropPosition(
    point: DrillPoint,
    grid: DrillGrid,
): boolean {
    if (isLikelyReferenceMarker(point, grid)) return false;
    const yFromCenter = Math.abs(yUnitsToStepsFromCenter(point.y, grid));
    return (
        yFromCenter <= fieldDepthSteps(grid) / 2 + PROP_OUTSIDE_SIDELINE_STEPS
    );
}

/** On the field: inside or on its sidelines and endlines. */
export function isOnField(point: DrillPoint, grid: DrillGrid): boolean {
    const yFromCenter = Math.abs(yUnitsToStepsFromCenter(point.y, grid));
    const xSteps = Math.abs(xUnitsToSteps(point.x, grid));
    return (
        yFromCenter <= fieldDepthSteps(grid) / 2 &&
        xSteps <= halfWidthSteps(grid)
    );
}

/** The largest distance between any two sampled positions, in steps. */
function maxPositionSpreadSteps(
    points: readonly DrillPoint[],
    grid: DrillGrid,
): number {
    let max = 0;
    for (let i = 0; i < points.length; i++) {
        for (let j = i + 1; j < points.length; j++) {
            const dx = xUnitsToSteps(points[i]!.x - points[j]!.x, grid);
            const dy = (points[i]!.y - points[j]!.y) * grid.stepsPerUnitY;
            max = Math.max(max, Math.hypot(dx, dy));
        }
    }
    return max;
}

/** Samples marker positions at set-boundary page indices. */
function collectBoundaryPositions(
    pages: ReadonlyArray<{ records: ReadonlyMap<string, CoordinateRecord> }>,
    boundaryIndices: readonly number[],
    id: string,
): DrillPoint[] {
    const points: DrillPoint[] = [];
    for (const index of boundaryIndices) {
        const record = pages[index]?.records.get(id);
        if (record) points.push(record.point);
    }
    return points;
}

function sortedIds(ids: Iterable<string>): string[] {
    return [...ids].sort((a, b) => {
        const left = BigInt(a);
        const right = BigInt(b);
        return left < right ? -1 : left > right ? 1 : 0;
    });
}

function labelPerformers(
    ids: readonly string[],
    drill_prefix: string,
): DrillPerformer[] {
    return ids.map((id, index) => ({
        id,
        label: `${drill_prefix}${index + 1}`,
        drill_prefix,
        drill_order: index + 1,
    }));
}

export interface DiscoveredMarkers {
    /** Non-cast props (`X` markers and future `PRP8` entries). */
    props: DrillPerformer[];
    /** Non-cast performers with drill labels in the block (`s`) but not in CST7. */
    supplemental: DrillPerformer[];
}

/**
 * Classifies non-cast markers for import. Uses identity + movement first, then
 * interior position for static props. Reference geometry is dropped even when it
 * shares coordinates with a prop on a single frame.
 *
 * Position alone cannot decide: a real prop and a reference dot are found at
 * byte-identical coordinates in different shows. So the per-marker test is only
 * the first pass — the verdict is then taken for the whole **creation group**
 * ({@link CoordinateRecord.formGroupId}). A group is one object the author placed in
 * one action, so if any of its markers reads as a prop, all of them are props.
 * That recovers the members a group leaves in reference-like spots — the middle
 * of a platform line crossing field center, the end of one running out toward a
 * sideline — without loosening any threshold. Groups where nothing reads as a prop
 * (sideline ticks, yard-number arcs, center dots) are still dropped whole.
 *
 * `shapeIds` are the non-cast markers whose settings give them a shape model and a size
 * (`settingsModel.ts`): the file says they are props. One the cast list leaves out but the block
 * labels (`s`) is a prop, not a supplemental performer. An `X` one is a prop when its first
 * position is on the field ({@link isOnField}) or off reference geometry, however far outside;
 * one outside the field on reference geometry is judged as any other marker. Only the verdict by
 * position and motion carries a creation group: one by the settings alone does not.
 */
export function discoverMarkers(
    pages: ReadonlyArray<{ records: ReadonlyMap<string, CoordinateRecord> }>,
    castIds: ReadonlySet<string>,
    grid: DrillGrid,
    setBoundaryIndices: readonly number[],
    shapeIds: ReadonlySet<string> = new Set(),
): DiscoveredMarkers {
    const propIds = new Set<string>();
    /** Props by their settings alone, added after the group verdicts. */
    const shapePropIds = new Set<string>();
    const supplementalIds = new Set<string>();
    const candidateIds = new Set<string>();

    for (const page of pages) {
        for (const id of page.records.keys()) {
            if (castIds.has(id)) continue;
            candidateIds.add(id);
        }
    }

    /** Marker ids sharing one creation group; ungrouped markers are omitted. */
    const groupMembers = new Map<string, string[]>();

    for (const id of candidateIds) {
        const record = firstRecord(pages, id);
        const symbol = record?.symbol ?? "X";

        if (shapeIds.has(id) && record) {
            if (symbol === "s") {
                shapePropIds.add(id);
                continue;
            }
            const point = record.point;
            // Off the field, only a tick hugging a line is left to the usual rules, however
            // far out it stands: drum major podiums stand well in front of the sideline
            if (
                isOnField(point, grid) ||
                !isLikelyReferenceMarker(point, grid)
            ) {
                shapePropIds.add(id);
            }
        }

        if (symbol === "s") {
            supplementalIds.add(id);
            continue;
        }

        if (symbol !== "X") continue;

        const groupId = record?.formGroupId;
        if (groupId !== undefined) {
            const members = groupMembers.get(groupId);
            if (members) members.push(id);
            else groupMembers.set(groupId, [id]);
        }

        const samples = collectBoundaryPositions(pages, setBoundaryIndices, id);
        if (samples.length === 0) continue;

        const moves =
            maxPositionSpreadSteps(samples, grid) > MOVEMENT_THRESHOLD_STEPS;
        const staticProp = samples.some((point) =>
            isLikelyPropPosition(point, grid),
        );
        if (moves || staticProp) propIds.add(id);
    }

    // One marker reading as a prop carries its whole creation group.
    for (const members of groupMembers.values()) {
        if (members.some((id) => propIds.has(id))) {
            for (const id of members) propIds.add(id);
        }
    }
    for (const id of shapePropIds) propIds.add(id);

    return {
        props: labelPerformers(sortedIds(propIds), "PR"),
        supplemental: labelPerformers(sortedIds(supplementalIds), "OT"),
    };
}

/** The marker's record on the earliest frame that carries it. */
function firstRecord(
    pages: ReadonlyArray<{ records: ReadonlyMap<string, CoordinateRecord> }>,
    id: string,
): CoordinateRecord | undefined {
    for (const page of pages) {
        const record = page.records.get(id);
        if (record) return record;
    }
    return undefined;
}
