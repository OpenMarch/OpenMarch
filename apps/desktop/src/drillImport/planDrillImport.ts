/**
 * Plans how a third-party drill ({@link DrillShow}, from `@openmarch/drill-interop`) becomes an
 * OpenMarch show in the timeline model. Pure: no database. `writeDrillImport.ts` writes the plan.
 *
 * - Performers become marchers; props become items (with their box in meters).
 * - Every count is a beat, timed from the source's audio sync (or its tempo); each set after the
 *   first is a page on the beat it starts, subsets flagged, with the set's chart note.
 * - Set 1's spots are the homes; every later set is one move over its page (C-11).
 * - A drawn path becomes the marcher's own route: corners where it turns, smooth points along
 *   its curves. Follow-the-leader groups become one follow-the-leader move along their trail.
 *
 * Routes keep a steady pace and draw curves as Catmull–Rom splines, so the plan reports where a
 * source path changes pace or where its curve and the route's differ by more than a tolerance.
 */
import {
    frontSidelineUnits,
    type DrillFollowGroup,
    type DrillPath,
    type DrillPoint,
    type DrillShow,
    type DrillTrailPoint,
} from "@openmarch/drill-interop";
import { generatePageNames, type ExactPath } from "@openmarch/core";
import { SECTIONS } from "@/global/classes/Sections";
import { drillPathToExact } from "./drillExactPath";
import { planDrillCues, type PlannedCue } from "./planDrillCues";

export type XY = [number, number];

/** Where the field's front center is and how big a step is, in canvas pixels. */
export interface DrillImportField {
    centerFront: XY;
    pixelsPerStep: number;
    /** The field's own step size; source distances are converted through real inches */
    stepSizeInches: number;
    /** The show's page numbering offset (page 0's number), to name pages in notices */
    pageNumberOffset?: number;
    /**
     * When adding the drill after an existing show: that show's pages (page 0 first), as
     * "is a lettered page" flags. The drill's first set becomes the page after them, so notices
     * name pages as the whole show will.
     */
    pagesBefore?: boolean[];
}

export interface PlannedMarcher {
    /** The source performer id */
    key: string;
    name: string | null;
    section: string;
    drill_prefix: string;
    drill_order: number;
    home: XY;
}

export interface PlannedItem {
    key: string;
    name: string;
    home: XY;
    color: string | null;
    surfaceType: "floor" | "platform" | "obstacle";
    /** Meters */
    width: number;
    depth: number;
    height: number;
}

export interface PlannedPage {
    /** Index into the show's sets */
    setIndex: number;
    name: string;
    /** Beat position the page starts on (1 for the first page after page 0) */
    startBeat: number;
    /** Exclusive */
    endBeat: number;
    isSubset: boolean;
    notes: string | null;
    /** Spots at the page's end, by source performer id */
    spots: Map<string, XY>;
}

/** A route point: a corner, or smooth (`tension` 1) along a curve */
export interface PlannedRoutePoint {
    at: XY;
    tension?: number;
}

export interface PlannedRoute {
    pageIndex: number;
    key: string;
    points: PlannedRoutePoint[];
}

export interface PlannedTrail {
    pageIndex: number;
    /** Tail first, leader last */
    keys: string[];
    /** The trail's drawn part after the leader's start, in walking order */
    points: PlannedRoutePoint[];
}

/** A drawn walk as an exact path (ADR 0018), kept for when exact paths can be stored */
export interface PlannedExactPath {
    pageIndex: number;
    key: string;
    path: ExactPath;
}

export interface DrillImportNotice {
    kind:
        | "pace"
        | "curve"
        | "pause"
        | "trail"
        | "merged"
        /** Added to an existing show: a performer it didn't have */
        | "added"
        /** Added to an existing show: a marcher the drill doesn't have, who holds */
        | "absent"
        /** An animation with no cue yet; `label` is its name, `amount` how many performers */
        | "animation"
        /** Equipment the source numbers but isn't known; `label` is its number */
        | "equipment";
    page: string;
    label: string;
    /** How far off, in steps (curve) or share of the move (pace) */
    amount: number;
}

export interface DrillImportPlan {
    marchers: PlannedMarcher[];
    items: PlannedItem[];
    /** Duration of each beat from position 1 on, in seconds */
    beatDurations: number[];
    /** Page 0's note (the first set's chart note) */
    firstPageNotes: string | null;
    firstPageName: string;
    pages: PlannedPage[];
    lastPageCounts: number;
    routes: PlannedRoute[];
    trails: PlannedTrail[];
    /** Every drawn walk, exactly: routes and trails approximate these */
    exactPaths: PlannedExactPath[];
    /** Where performers face, when they kneel and what they hold */
    cues: PlannedCue[];
    notices: DrillImportNotice[];
    /** Seconds of audio before count 0, when the source synced audio */
    audioLeadInSeconds: number;
}

/** `DrillGrid` steps are eight-to-five: 22.5 in */
const SOURCE_STEP_INCHES = 22.5;
const FEET_PER_STEP = SOURCE_STEP_INCHES / 12;
const METERS_PER_FOOT = 0.3048;

/** Allowed gap between a source curve and its route, in steps. */
export const CURVE_TOLERANCE_STEPS = 0.25;
/** Allowed pace change along a path, as a share of the move's counts. */
export const PACE_TOLERANCE = 0.05;

const KNOWN_SECTIONS = new Set(
    Object.values(SECTIONS).map((s) => s.name.toLowerCase()),
);
const SECTION_BY_LOWER = new Map(
    Object.values(SECTIONS).map((s) => [s.name.toLowerCase(), s.name]),
);

function sectionFor(section: string | undefined): string {
    if (!section) return "Other";
    const lower = section.toLowerCase();
    if (KNOWN_SECTIONS.has(lower)) return SECTION_BY_LOWER.get(lower)!;
    if (lower.includes("guard")) return "Color Guard";
    return "Other";
}

// One pass per part of the show (cast, beats, pages, paths), in the order the writer needs them
// eslint-disable-next-line max-lines-per-function
export function planDrillImport(
    show: DrillShow,
    field: DrillImportField,
): DrillImportPlan {
    const grid = show.grid;
    const front = frontSidelineUnits(grid);
    // The source's steps are eight-to-five; the field's may not be
    const unitsToFieldSteps = (units: number, stepsPerUnit: number) =>
        (units * stepsPerUnit * SOURCE_STEP_INCHES) / field.stepSizeInches;
    // Canvas y grows toward the front: the back sideline is above the front one
    const toCanvas = (p: DrillPoint): XY => [
        field.centerFront[0] +
            unitsToFieldSteps(p.x, grid.stepsPerUnitX) * field.pixelsPerStep,
        field.centerFront[1] -
            unitsToFieldSteps(front - p.y, grid.stepsPerUnitY) *
                field.pixelsPerStep,
    ];
    const unitsToMeters = (u: number) =>
        u * grid.stepsPerUnitX * FEET_PER_STEP * METERS_PER_FOOT;
    const stepsPerUnit = grid.stepsPerUnitX;

    const first = show.sets[0];
    if (!first) throw new Error("The drill has no sets");
    const labelOf = new Map(
        [...show.performers, ...show.props].map((p) => [p.id, p.label]),
    );
    /** Notices by page index (-1 is page 0); named as OpenMarch numbers the pages at the end */
    const pending: (Omit<DrillImportNotice, "page"> & { pageIndex: number })[] =
        [];
    // Zero-count sets straight after the first can't have pages of their own: the homes are
    // where they leave everyone
    const homeSource: Record<string, DrillPoint> = { ...first.coordinates };
    let firstMove = 1;
    while (firstMove < show.sets.length && show.sets[firstMove]!.counts <= 0) {
        Object.assign(homeSource, show.sets[firstMove]!.coordinates);
        pending.push({ kind: "merged", pageIndex: -1, label: "", amount: 0 });
        firstMove++;
    }
    const homeOf = (id: string) => toCanvas(homeSource[id] ?? { x: 0, y: 0 });

    // Marchers: unique drill numbers, in cast order
    const taken = new Set<string>();
    const marchers: PlannedMarcher[] = [];
    for (const p of show.performers) {
        const prefix = p.drill_prefix || "M";
        let order = p.drill_order;
        while (taken.has(`${prefix}\u0000${order}`)) order += 1000;
        taken.add(`${prefix}\u0000${order}`);
        marchers.push({
            key: p.id,
            name: p.name ?? null,
            section: sectionFor(p.section),
            drill_prefix: prefix,
            drill_order: order,
            home: homeOf(p.id),
        });
    }

    const items: PlannedItem[] = show.props.map((p) => {
        const size = p.propSize ?? { width: 0.5, depth: 0.5, height: 0 };
        const width = unitsToMeters(size.width);
        const depth = unitsToMeters(size.depth);
        const height = unitsToMeters(size.height);
        return {
            key: p.id,
            name: p.label,
            home: homeOf(p.id),
            color: cssToRgba(p.color),
            surfaceType:
                height < 0.05
                    ? "floor"
                    : height <= 0.5 && Math.min(width, depth) >= 0.5
                      ? "platform"
                      : "obstacle",
            width,
            depth: Math.max(depth, 0.01),
            height,
        };
    });

    // Beats: one per count, page 0 alone on beat 0
    const timestamps = show.audioSync?.timestamps;
    // The tempo of each count: the tempo of the move it belongs to
    const tempoOfCount: number[] = [];
    for (let i = 1; i < show.sets.length; i++) {
        const set = show.sets[i]!;
        for (let c = 0; c < set.counts; c++)
            tempoOfCount.push(set.tempo ?? 120);
    }
    while (tempoOfCount.length < show.totalCounts) {
        tempoOfCount.push(tempoOfCount.at(-1) ?? 120);
    }
    const beatDurations: number[] = [];
    for (let c = 0; c < show.totalCounts; c++) {
        const synced =
            timestamps && c + 1 < timestamps.length
                ? timestamps[c + 1]! - timestamps[c]!
                : NaN;
        beatDurations.push(
            Number.isFinite(synced) && synced > 0
                ? synced
                : 60 / tempoOfCount[c]!,
        );
    }

    const pages: PlannedPage[] = [];
    /** Set index -> page index; a zero-count set shares the page before it */
    const pageOfSet = new Map<number, number>();
    /** Page index -> performers whose end spot a merged zero-count set moved */
    const movedByMerge = new Map<number, Set<string>>();
    for (let i = firstMove; i < show.sets.length; i++) {
        const set = show.sets[i]!;
        const spots = new Map<string, XY>();
        for (const [id, p] of Object.entries(set.coordinates)) {
            spots.set(id, toCanvas(p));
        }
        const previous = pages[pages.length - 1];
        if (set.counts <= 0 && previous) {
            // Two pages can't start on one beat: the move before lands on this set's spots,
            // so a path drawn to the old spot no longer fits
            const index = pages.length - 1;
            const moved = movedByMerge.get(index) ?? new Set<string>();
            for (const [id, at] of spots) {
                const was = previous.spots.get(id);
                if (!was || was[0] !== at[0] || was[1] !== at[1]) moved.add(id);
                previous.spots.set(id, at);
            }
            movedByMerge.set(index, moved);
            pageOfSet.set(i, index);
            pending.push({
                kind: "merged",
                pageIndex: index,
                label: "",
                amount: 0,
            });
            continue;
        }
        const startBeat = show.sets[i - 1]!.startCount + 1;
        pageOfSet.set(i, pages.length);
        pages.push({
            setIndex: i,
            name: set.name,
            startBeat,
            endBeat: startBeat + set.counts,
            isSubset: set.isSubset,
            notes: set.notes ?? null,
            spots,
        });
    }
    const lastPage = pages[pages.length - 1];
    const trailing = show.trailingCounts ?? 0;
    if (trailing > 0) {
        // The closing hold after the last set: a lettered page where everyone stays put, so
        // playback and exports keep it
        const lastSet = show.sets[show.sets.length - 1]!;
        const startBeat = lastPage?.endBeat ?? 1;
        pages.push({
            setIndex: show.sets.length - 1,
            name: nextSubsetName(lastSet.name),
            startBeat,
            endBeat: startBeat + trailing,
            isSubset: true,
            notes: null,
            spots: new Map(
                lastPage?.spots ??
                    Object.entries(lastSet.coordinates).map(
                        ([id, p]) => [id, toCanvas(p)] as const,
                    ),
            ),
        });
    }

    // Paths and trails
    const routes: PlannedRoute[] = [];
    const trails: PlannedTrail[] = [];
    const exactPaths: PlannedExactPath[] = [];
    show.sets.forEach((set, i) => {
        if (i === 0 || !set.paths || set.counts <= 0) return;
        const pageIndex = pageOfSet.get(i)!;
        const moved = movedByMerge.get(pageIndex) ?? new Set<string>();
        for (const [key, drawn] of Object.entries(set.paths)) {
            if (moved.has(key)) continue;
            const exact = drillPathToExact(drawn, set.counts, toCanvas);
            if (!exact) continue;
            exactPaths.push({
                pageIndex,
                key,
                path: exact,
            });
        }
        const inGroup = new Set<string>();
        for (const group of set.followTheLeader ?? []) {
            if (group.performerIds.some((id) => moved.has(id))) continue;
            const trail = trailPoints(group, show.sets[i - 1]!.coordinates);
            if (!trail) {
                pending.push({
                    kind: "trail",
                    pageIndex,
                    label: labelOf.get(group.performerIds.at(-1)!) ?? "",
                    amount: group.performerIds.length,
                });
                continue;
            }
            group.performerIds.forEach((id) => inGroup.add(id));
            trails.push({
                pageIndex,
                keys: group.performerIds,
                points: trail.map((p) => ({
                    at: toCanvas(p),
                    ...(p.smooth ? { tension: 1 } : {}),
                })),
            });
        }
        for (const [id, path] of Object.entries(set.paths)) {
            if (inGroup.has(id) || moved.has(id)) continue;
            const label = labelOf.get(id) ?? id;
            const { points, worstGap } = routePointsOf(path, stepsPerUnit);
            const pace = paceDeviation(path);
            if (pace.pause) {
                pending.push({
                    kind: "pause",
                    pageIndex,
                    label,
                    amount: pace.worst,
                });
            } else if (pace.worst > PACE_TOLERANCE) {
                pending.push({
                    kind: "pace",
                    pageIndex,
                    label,
                    amount: pace.worst,
                });
            }
            if (worstGap > CURVE_TOLERANCE_STEPS) {
                pending.push({
                    kind: "curve",
                    pageIndex,
                    label,
                    amount: worstGap,
                });
            }
            if (points.length === 0) continue;
            routes.push({
                pageIndex,
                key: id,
                points: points.map((p) => ({
                    at: toCanvas(p.at),
                    ...(p.smooth ? { tension: 1 } : {}),
                })),
            });
        }
    });

    // Cues, with a notice on the page of each change no cue carries
    const { cues, skipped } = planDrillCues(show, {
        sectionOf: new Map(marchers.map((m) => [m.key, m.section])),
        beats: beatDurations.length,
        appending: field.pagesBefore !== undefined,
    });
    for (const s of skipped) {
        const at = pages.findIndex(
            (p) => p.startBeat <= s.beat && s.beat < p.endBeat,
        );
        pending.push({
            kind: s.kind,
            pageIndex: s.beat === 0 ? -1 : at === -1 ? pages.length - 1 : at,
            label: s.label,
            amount: s.amount,
        });
    }

    const before = field.pagesBefore ?? [];
    const names = generatePageNames(
        [...before, false, ...pages.map((p) => p.isSubset)],
        field.pageNumberOffset ?? 0,
    );
    const notices: DrillImportNotice[] = pending.map(({ pageIndex, ...n }) => ({
        ...n,
        page: names[before.length + pageIndex + 1] ?? "",
    }));

    return {
        marchers,
        items,
        beatDurations,
        firstPageNotes: first.notes ?? null,
        firstPageName: first.name,
        pages,
        lastPageCounts: Math.max(
            1,
            (pages.at(-1)?.endBeat ?? 1) - (pages.at(-1)?.startBeat ?? 0),
        ),
        routes,
        trails,
        exactPaths,
        cues,
        notices,
        audioLeadInSeconds: Math.max(0, timestamps?.[0] ?? 0),
    };
}

/** "rgb(255, 0, 255)" -> "rgba(255, 0, 255, 1)"; anything else is left out. */
function cssToRgba(css: string | undefined): string | null {
    const m = css?.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/);
    if (!m) return null;
    return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${m[4] ?? 1})`;
}

// ---------------------------------------------------------------------------
// Paths to routes
// ---------------------------------------------------------------------------

type RouteDraft = { at: DrillPoint; smooth: boolean };

const cubicAt = (
    p0: DrillPoint,
    c1: DrillPoint,
    c2: DrillPoint,
    p3: DrillPoint,
    u: number,
): DrillPoint => {
    const v = 1 - u;
    const a = v * v * v;
    const b = 3 * v * v * u;
    const c = 3 * v * u * u;
    const d = u * u * u;
    return {
        x: a * p0.x + b * c1.x + c * c2.x + d * p3.x,
        y: a * p0.y + b * c1.y + c * c2.y + d * p3.y,
    };
};

const near = (a: DrillPoint, b: DrillPoint, eps = 1e-6) =>
    Math.hypot(a.x - b.x, a.y - b.y) <= eps;

/** Points along a cubic, evenly spaced by length (interior only). */
function cubicSamples(
    from: DrillPoint,
    s: Extract<DrillPath["segments"][number], { kind: "cubic" }>,
    count: number,
): DrillPoint[] {
    const fine: DrillPoint[] = [];
    const lengths = [0];
    const N = 128;
    for (let i = 0; i <= N; i++) {
        fine.push(cubicAt(from, s.c1, s.c2, s.to, i / N));
        if (i > 0) {
            lengths.push(
                lengths[i - 1]! +
                    Math.hypot(
                        fine[i]!.x - fine[i - 1]!.x,
                        fine[i]!.y - fine[i - 1]!.y,
                    ),
            );
        }
    }
    const total = lengths[N]!;
    const out: DrillPoint[] = [];
    for (let k = 1; k < count; k++) {
        const target = (total * k) / count;
        let j = 1;
        while (j < N && lengths[j]! < target) j++;
        const span = lengths[j]! - lengths[j - 1]!;
        const f = span > 0 ? (target - lengths[j - 1]!) / span : 0;
        out.push({
            x: fine[j - 1]!.x + (fine[j]!.x - fine[j - 1]!.x) * f,
            y: fine[j - 1]!.y + (fine[j]!.y - fine[j - 1]!.y) * f,
        });
    }
    return out;
}

/**
 * A drawn path as route points (inner points only, walking order): a corner at each turn, and
 * smooth points along each curve, more on longer curves. `worstGap` is how far, in steps, the
 * smooth Catmull–Rom curve through those points strays from the source curve.
 */
export function routePointsOf(
    path: DrillPath,
    stepsPerUnit: number,
): { points: RouteDraft[]; worstGap: number } {
    const drafts: RouteDraft[] = [];
    let from = path.from;
    for (const s of path.segments) {
        if (s.kind === "cubic") {
            const lengthSteps = approxCubicLength(from, s) * stepsPerUnit;
            const count = Math.max(2, Math.min(16, Math.ceil(lengthSteps / 2)));
            for (const p of cubicSamples(from, s, count)) {
                drafts.push({ at: p, smooth: true });
            }
        }
        if (!near(from, s.to))
            drafts.push({ at: s.to, smooth: s.kind === "cubic" });
        from = s.to;
    }
    // The last point is the destination, not an inner point
    const end = drafts.pop();
    if (
        end &&
        drafts.length > 0 &&
        near(drafts[drafts.length - 1]!.at, end.at)
    ) {
        drafts.pop();
    }
    // A curve's end joins the next piece smoothly only when the next piece is a curve too
    const points = drafts.filter(
        (d, i) => i === 0 || !near(d.at, drafts[i - 1]!.at),
    );
    return { points, worstGap: curveGap(path, points, stepsPerUnit) };
}

function approxCubicLength(
    from: DrillPoint,
    s: Extract<DrillPath["segments"][number], { kind: "cubic" }>,
): number {
    let len = 0;
    let prev = from;
    for (let i = 1; i <= 32; i++) {
        const p = cubicAt(from, s.c1, s.c2, s.to, i / 32);
        len += Math.hypot(p.x - prev.x, p.y - prev.y);
        prev = p;
    }
    return len;
}

/** Largest distance (steps) from the source curve's samples to the route polyline's. */
function curveGap(
    path: DrillPath,
    points: RouteDraft[],
    stepsPerUnit: number,
): number {
    if (!path.segments.some((s) => s.kind === "cubic")) return 0;
    const lastTo = path.segments[path.segments.length - 1]!.to;
    const route = [path.from, ...points.map((p) => p.at), lastTo];
    let worst = 0;
    let from = path.from;
    for (const s of path.segments) {
        if (s.kind === "cubic") {
            for (let i = 1; i < 16; i++) {
                const p = cubicAt(from, s.c1, s.c2, s.to, i / 16);
                worst = Math.max(worst, distanceToPolyline(p, route));
            }
        }
        from = s.to;
    }
    return worst * stepsPerUnit;
}

function distanceToPolyline(p: DrillPoint, line: DrillPoint[]): number {
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i]!;
        const b = line[i + 1]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len2 = dx * dx + dy * dy;
        const u =
            len2 === 0
                ? 0
                : Math.max(
                      0,
                      Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2),
                  );
        best = Math.min(
            best,
            Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy),
        );
    }
    return best;
}

/**
 * How far the source's timing strays from a steady pace: at each segment end, the share of the
 * move by length minus the share by time. A pause (a segment that takes time but goes nowhere)
 * is reported on its own.
 */
export function paceDeviation(path: DrillPath): {
    worst: number;
    pause: boolean;
} {
    const lengths: number[] = [];
    let from = path.from;
    for (const s of path.segments) {
        lengths.push(
            s.kind === "line"
                ? Math.hypot(s.to.x - from.x, s.to.y - from.y)
                : approxCubicLength(from, s),
        );
        from = s.to;
    }
    const total = lengths.reduce((a, b) => a + b, 0);
    if (total <= 0) return { worst: 0, pause: false };
    let acc = 0;
    let worst = 0;
    let pause = false;
    let prevAt = 0;
    path.segments.forEach((s, i) => {
        if (lengths[i]! < 1e-9 && s.at - prevAt > 1e-6) pause = true;
        acc += lengths[i]!;
        worst = Math.max(worst, Math.abs(acc / total - s.at));
        prevAt = s.at;
    });
    return { worst, pause };
}

/**
 * The trail's drawn part for OpenMarch: the points after the leader's start, in walking order.
 * Null when the leader's start isn't on the trail (the group can't be written as one trail).
 */
function trailPoints(
    group: DrillFollowGroup,
    starts: Record<string, DrillPoint>,
): DrillTrailPoint[] | null {
    // A trail that comes back over itself (a conveyor belt, a loop) has no single place along
    // it for each spot, so it's walked as each marcher's own path instead
    if (selfCrossing(group.trail)) return null;
    const leader = group.performerIds[group.performerIds.length - 1]!;
    const leaderStart = starts[leader];
    if (!leaderStart) return null;
    const at = group.trail.findIndex((p) => near(p, leaderStart, 1e-4));
    if (at < 0) return null;
    return group.trail.slice(at + 1);
}

/** Whether a polyline revisits a point or crosses itself. */
export function selfCrossing(line: readonly DrillPoint[]): boolean {
    for (let i = 0; i < line.length; i++) {
        for (let j = i + 2; j < line.length; j++) {
            if (near(line[i]!, line[j]!, 1e-4)) return true;
        }
    }
    const cross = (a: DrillPoint, b: DrillPoint, c: DrillPoint) =>
        (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    for (let i = 0; i + 1 < line.length; i++) {
        for (let j = i + 2; j + 1 < line.length; j++) {
            const [a, b, c, d] = [
                line[i]!,
                line[i + 1]!,
                line[j]!,
                line[j + 1]!,
            ];
            const d1 = cross(a, b, c);
            const d2 = cross(a, b, d);
            const d3 = cross(c, d, a);
            const d4 = cross(c, d, b);
            if (d1 * d2 < -1e-12 && d3 * d4 < -1e-12) return true;
        }
    }
    return false;
}

/**
 * The next lettered page after `name`: "72" -> "72A", "56E" -> "56F", "9Z" -> "9AA", "72a" ->
 * "72b". Only letters after a number are a subset's; any other name gets "A" added.
 */
export function nextSubsetName(name: string): string {
    const m = name.match(/^(.*\d)([A-Za-z]*)$/);
    if (!m || !m[2]) return `${name}A`;
    const lower = m[2] === m[2].toLowerCase();
    const chars = m[2].toUpperCase().split("");
    let i = chars.length - 1;
    while (i >= 0 && chars[i] === "Z") chars[i--] = "A";
    if (i < 0) chars.unshift("A");
    else chars[i] = String.fromCharCode(chars[i]!.charCodeAt(0) + 1);
    const letters = chars.join("");
    return m[1] + (lower ? letters.toLowerCase() : letters);
}
