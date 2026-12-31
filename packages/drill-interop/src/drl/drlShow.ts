/**
 * Turns a raw `.drl` document into the vendor-neutral {@link DrillShow}.
 *
 * - Sets and their subsets become one {@link DrillSet} each, in order: `53`,
 *   `54`, `54A`, `55`, … A subset is flagged `isSubset`.
 * - The source stores counts on the set a move *leaves*; a {@link DrillSet}
 *   carries the counts of the move *into* it. The last set's own counts (a
 *   closing hold) become {@link DrillShow.trailingCounts}.
 * - Each performer's move out of a set is one or more legs; a leg can span
 *   several subsets. Positions at subsets are read off the leg at the subset's
 *   moment, and each page's move gets the piece of the leg walked in it.
 * - Y is flipped to the {@link DrillPoint} convention (positive toward the
 *   front). One source unit is 10 feet, so 16/3 eight-to-five steps.
 */
import { arcCircle } from "@openmarch/schema";
import { parseDrillLabel } from "../label";
import type {
    DrillFollowGroup,
    DrillForm,
    DrillGrid,
    DrillPath,
    DrillPathSegment,
    DrillPerformer,
    DrillPoint,
    DrillSet,
    DrillShow,
    DrillTrailPoint,
} from "../types";
import type { DrlDocument, DrlFloor, DrlPerformer, DrlXY } from "./drlDocument";
import { drlChanges } from "./drlChanges";
import { isPlainWalk, positionAt, walkBetween, type Walk } from "./drlPaths";

/** The source writes in 8-to-5 steps on every floor. */
const STEP_INCHES = 22.5;
/** 10 ft per unit ÷ one step. */
export const DRL_STEPS_PER_UNIT = 120 / STEP_INCHES;
/** Goal line to goal line is ±15 units (±50 yd). */
const HALF_LENGTH_UNITS = 15;
/** Sideline to sideline is ±8 units (±26⅔ yd). */
const HALF_WIDTH_UNITS = 8;
/** High-school hashes: 53 ft 4 in in from each sideline. */
const HASH_UNITS = HALF_WIDTH_UNITS - 160 / 3 / 10;

/**
 * How far the file's floor may be from a football field and still be one, in units: the source
 * stores a football field as 18 (end zones included) by 7.875.
 */
const FOOTBALL_TOLERANCE_UNITS = 0.25;

/** 1,000 ft across: past any field, so a bigger number is a misread, not a floor. */
const MAX_HALF_FLOOR_UNITS = 50;

/** A football field, unless the file says it was written on a floor of another size. */
function floorGrid({ halfWidth, halfDepth }: DrlFloor): DrillGrid {
    const football =
        halfWidth >= HALF_LENGTH_UNITS &&
        Math.abs(halfDepth - HALF_WIDTH_UNITS) <= FOOTBALL_TOLERANCE_UNITS;
    const usable = (half: number) => half > 0 && half <= MAX_HALF_FLOOR_UNITS;
    if (football || !usable(halfWidth) || !usable(halfDepth)) return drlGrid();
    return {
        border: {
            minX: -halfWidth,
            maxX: halfWidth,
            minY: -halfDepth,
            maxY: halfDepth,
        },
        stepsPerUnitX: DRL_STEPS_PER_UNIT,
        stepsPerUnitY: DRL_STEPS_PER_UNIT,
        sidelinesY: [-halfDepth, halfDepth],
        hashesY: [],
        yardLinesX: [],
        stepInches: STEP_INCHES,
        measurementSystem: "imperial",
    };
}

export function drlGrid(): DrillGrid {
    const border = {
        minX: -HALF_LENGTH_UNITS,
        maxX: HALF_LENGTH_UNITS,
        minY: -HALF_WIDTH_UNITS,
        maxY: HALF_WIDTH_UNITS,
    };
    const yardLinesX: number[] = [];
    for (let x = -HALF_LENGTH_UNITS; x <= HALF_LENGTH_UNITS + 1e-9; x += 1.5) {
        yardLinesX.push(Math.round(x * 1000) / 1000);
    }
    return {
        border,
        stepsPerUnitX: DRL_STEPS_PER_UNIT,
        stepsPerUnitY: DRL_STEPS_PER_UNIT,
        sidelinesY: [-HALF_WIDTH_UNITS, HALF_WIDTH_UNITS],
        hashesY: [-HASH_UNITS, HASH_UNITS],
        yardLinesX,
        measurementSystem: "imperial",
    };
}

const toPoint = (p: DrlXY): DrillPoint => ({ x: p.x, y: -p.y });

const INSTRUMENT_NAMES: Record<string, string> = {
    altoSax: "Alto Sax",
    tenorSax: "Tenor Sax",
    baritoneSax: "Bari Sax",
    sopranoSax: "Soprano Sax",
    tenorTrombone: "Trombone",
    bassTrombone: "Bass Trombone",
    tenorDrums: "Tenors",
    snare: "Snare",
    Dance: "Dancer",
    bass26: "Bass Drum",
    sousaphone: "Tuba",
    mellophone: "Mellophone",
};

/** "altoSax" -> "Alto Sax", "bass26" -> "Bass Drum"; other names title-cased. */
export function sectionName(instrument: string): string {
    const known = INSTRUMENT_NAMES[instrument];
    if (known) return known;
    if (/^bass\d+$/i.test(instrument)) return "Bass Drum";
    const spaced = instrument
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/(\D)(\d+)$/, "$1");
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function letterFor(index: number): string {
    // 1 -> A, 26 -> Z, 27 -> AA
    let n = index;
    let s = "";
    while (n > 0) {
        n -= 1;
        s = String.fromCharCode(65 + (n % 26)) + s;
        n = Math.floor(n / 26);
    }
    return s;
}

type Page = {
    setIndex: number;
    subset: number;
    name: string;
    /** Counts into this page. */
    counts: number;
    tempo?: number;
    note: string;
};

export function drlToDrillShow(doc: DrlDocument): DrillShow {
    const ids = performerIds(doc.performers);
    // The source fills every name field with a stock name; one name shared by
    // the whole cast is a placeholder, not a real name.
    const names = doc.performers.map((p) =>
        [p.firstName, p.lastName].filter(Boolean).join(" "),
    );
    const realNames =
        new Set(names.filter((n, i) => n && !doc.performers[i]!.prop)).size > 2;
    const performers: DrillPerformer[] = [];
    const props: DrillPerformer[] = [];
    doc.performers.forEach((p, i) => {
        const parsed = parseDrillLabel(p.label);
        const name = realNames ? names[i] : "";
        const base: DrillPerformer = {
            id: ids[i]!,
            label: p.label,
            drill_prefix: parsed.drill_prefix,
            drill_order: parsed.drill_order,
            color: p.color || undefined,
        };
        if (p.prop) {
            const [w, d, h] = p.prop.size;
            props.push({
                ...base,
                drill_prefix: /^\d+$/.test(p.label) ? "" : parsed.drill_prefix,
                drill_order: /^\d+$/.test(p.label)
                    ? parseInt(p.label, 10)
                    : parsed.drill_order,
                propSize: { width: w, depth: d, height: h },
            });
        } else {
            performers.push({
                ...base,
                section: p.instrument ? sectionName(p.instrument) : undefined,
                name: name || undefined,
            });
        }
    });

    // Pages: every set and subset, with the counts of the move into each.
    const pages: Page[] = [];
    let carried = 0;
    let carriedTempo: number | undefined;
    doc.sets.forEach((set, setIndex) => {
        set.subsets.forEach((sub, subset) => {
            const number = doc.firstSetNumber + setIndex;
            pages.push({
                setIndex,
                subset,
                name:
                    subset === 0
                        ? `${number}`
                        : `${number}${letterFor(subset)}`,
                counts: pages.length === 0 ? 0 : carried,
                tempo: pages.length === 0 ? undefined : carriedTempo,
                note: sub.note,
            });
            carried = sub.counts;
            carriedTempo = set.tempo;
        });
    });
    const trailingCounts = carried;

    // Positions and walks, page by page.
    const coordinates: Record<string, DrillPoint>[] = pages.map(() => ({}));
    const paths: Record<string, DrillPath>[] = pages.map(() => ({}));
    doc.performers.forEach((p, i) => {
        const id = ids[i]!;
        let pageIndex = 0;
        doc.sets.forEach((set, setIndex) => {
            const kf = p.keyframes[setIndex];
            if (!kf) return;
            const subsetCounts = set.subsets.map((s) => s.counts);
            const total = subsetCounts.reduce((a, b) => a + b, 0);
            const cum = [0];
            for (const c of subsetCounts) cum.push(cum[cum.length - 1]! + c);
            coordinates[pageIndex]![id] = toPoint(kf.position);
            // Leg windows in counts from the set.
            const windows = kf.legs.map((leg) => {
                const start = cum[leg.startSubset] ?? 0;
                return { leg, start, end: start + leg.counts };
            });
            for (let s = 0; s < set.subsets.length; s++) {
                const a = cum[s]!;
                const b = cum[s + 1]!;
                const w = windows.find((w) => w.start <= a && b <= w.end);
                const nextPage = pageIndex + s + 1;
                if (!w || w.end <= w.start) continue;
                const span = w.end - w.start;
                const ta = (a - w.start) / span;
                const tb = (b - w.start) / span;
                const end = positionAt(w.leg.items, tb);
                if (s < set.subsets.length - 1 && nextPage < pages.length) {
                    coordinates[nextPage]![id] = toPoint(end);
                }
                if (nextPage < pages.length && b > a && total > 0) {
                    const walk = walkBetween(w.leg.items, ta, tb);
                    if (!isPlainWalk(walk)) {
                        paths[nextPage]![id] = walkToPath(walk);
                    }
                }
            }
            pageIndex += set.subsets.length;
        });
    });

    const sets: DrillSet[] = [];
    let startCount = 0;
    pages.forEach((page, i) => {
        startCount += page.counts;
        const set: DrillSet = {
            name: page.name,
            startCount,
            counts: page.counts,
            isSubset: page.subset > 0,
            coordinates: coordinates[i]!,
        };
        if (page.note) set.notes = page.note;
        if (page.tempo) set.tempo = page.tempo;
        if (Object.keys(paths[i]!).length > 0) {
            set.paths = paths[i]!;
            const groups = followGroups(set.paths, coordinates[i - 1] ?? {});
            if (groups.length > 0) set.followTheLeader = groups;
        }
        const forms = formsOf(doc, page, ids);
        if (forms.length > 0) set.forms = forms;
        sets.push(set);
    });

    const totalCounts = startCount + trailingCounts;
    const grid = floorGrid(doc.floor);
    const setStart: number[] = [];
    pages.forEach((page, i) => {
        if (page.subset === 0) setStart[page.setIndex] = sets[i]!.startCount;
    });
    const changes = drlChanges(doc, ids, setStart);
    return {
        title: doc.title || undefined,
        performers,
        props,
        supplemental: [],
        sets,
        field: grid.border,
        grid,
        totalCounts,
        trailingCounts: trailingCounts > 0 ? trailingCounts : undefined,
        audioSync: audioSync(doc),
        ...(changes.length > 0 ? { changes } : {}),
    };
}

/** Source ids when unique, else positional ids. */
function performerIds(performers: DrlPerformer[]): string[] {
    const seen = new Set<string>();
    const unique = performers.every((p) => {
        if (!p.id || seen.has(p.id)) return false;
        seen.add(p.id);
        return true;
    });
    return performers.map((p, i) => (unique ? p.id : `p${i}`));
}

function walkToPath(walk: Walk): DrillPath {
    return {
        from: toPoint(walk.from),
        segments: walk.segments.map(
            (s): DrillPathSegment =>
                s.kind === "line"
                    ? { kind: "line", to: toPoint(s.to), at: s.at }
                    : {
                          kind: "cubic",
                          c1: toPoint(s.c1),
                          c2: toPoint(s.c2),
                          to: toPoint(s.to),
                          at: s.at,
                      },
        ),
    };
}

function formsOf(doc: DrlDocument, page: Page, ids: string[]): DrillForm[] {
    const sub = doc.sets[page.setIndex]?.subsets[page.subset];
    if (!sub) return [];
    const idOf = new Map(doc.performers.map((p, i) => [p.id, ids[i]!]));
    return sub.forms.map((f) => ({
        name: f.name,
        kind: f.kind,
        outline: f.outline.map(toPoint),
        performerIds: f.members
            .map((m) => idOf.get(m.performerId))
            .filter((id): id is string => id !== undefined),
    }));
}

/** Per-count audio times from the per-set start times and each set's tempo. */
function audioSync(doc: DrlDocument): DrillShow["audioSync"] {
    if (doc.setStartMs.length === 0) return undefined;
    const timestamps: number[] = [];
    doc.sets.forEach((set, i) => {
        const startMs = doc.setStartMs[i];
        if (startMs === undefined) return;
        const counts = set.subsets.reduce((a, s) => a + s.counts, 0);
        const nextMs =
            doc.setStartMs[i + 1] ?? startMs + (counts * 60000) / set.tempo;
        for (let c = 0; c < counts; c++) {
            timestamps.push(
                (startMs + ((nextMs - startMs) * c) / counts) / 1000,
            );
        }
    });
    const lastSet = doc.sets[doc.sets.length - 1];
    const lastStart = doc.setStartMs[doc.sets.length - 1];
    if (lastSet && lastStart !== undefined) {
        const counts = lastSet.subsets.reduce((a, s) => a + s.counts, 0);
        timestamps.push((lastStart + (counts * 60000) / lastSet.tempo) / 1000);
    }
    return { path: doc.audioPath, timestamps };
}

// ---------------------------------------------------------------------------
// Follow the leader
// ---------------------------------------------------------------------------

const ON_TRAIL = 0.02; // units (~2.4 in)

const key = (p: DrillPoint) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`;

/** The corners of a path: its start and each segment end, repeats dropped. */
function corners(path: DrillPath): DrillPoint[] {
    const out = [path.from];
    for (const s of path.segments) {
        const last = out[out.length - 1]!;
        if (Math.hypot(last.x - s.to.x, last.y - s.to.y) > 1e-6) out.push(s.to);
    }
    return out;
}

/** A path as a polyline: corners, with each cubic and arc sampled along its curve. */
function polyline(path: DrillPath, perCubic = 12): DrillTrailPoint[] {
    const out: DrillTrailPoint[] = [{ ...path.from }];
    path.segments.forEach((s, index) => {
        const from = out[out.length - 1]!;
        if (s.kind === "arc") {
            const circle = arcCircle(
                [from.x, from.y],
                [s.to.x, s.to.y],
                s.bend,
            );
            for (let i = 1; circle && i < perCubic; i++) {
                const angle = circle.startAngle + (circle.sweep * i) / perCubic;
                out.push({
                    x: circle.center[0] + circle.radius * Math.cos(angle),
                    y: circle.center[1] + circle.radius * Math.sin(angle),
                    smooth: true,
                });
            }
        }
        if (s.kind === "cubic") {
            for (let i = 1; i < perCubic; i++) {
                const u = i / perCubic;
                const v = 1 - u;
                const a = v * v * v;
                const b = 3 * v * v * u;
                const c = 3 * v * u * u;
                const d = u * u * u;
                out.push({
                    x: a * from.x + b * s.c1.x + c * s.c2.x + d * s.to.x,
                    y: a * from.y + b * s.c1.y + c * s.c2.y + d * s.to.y,
                    smooth: true,
                });
            }
        }
        if (Math.hypot(from.x - s.to.x, from.y - s.to.y) > 1e-6) {
            // where one curve runs into the next the trail stays smooth
            const next = path.segments[index + 1]?.kind;
            const joinsCurve =
                s.kind !== "line" && next !== undefined && next !== "line";
            out.push(joinsCurve ? { ...s.to, smooth: true } : { ...s.to });
        }
    });
    return out;
}

/**
 * Finds performers who walk one trail: a follower's path passes through the
 * start of the performer ahead of it. Groups are chained tail to leader; a
 * group is kept only if every member's path lies on the joined trail.
 */
export function followGroups(
    paths: Record<string, DrillPath>,
    starts: Record<string, DrillPoint>,
): DrillFollowGroup[] {
    const ids = Object.keys(paths);
    const startOf = new Map<string, DrillPoint>();
    for (const id of ids) startOf.set(id, starts[id] ?? paths[id]!.from);
    const byStart = new Map<string, string[]>();
    for (const id of ids) {
        const k = key(startOf.get(id)!);
        byStart.set(k, [...(byStart.get(k) ?? []), id]);
    }
    // next[a] = the performer whose start is the first one a's path reaches.
    const next = new Map<string, string>();
    for (const id of ids) {
        const pts = corners(paths[id]!).slice(1);
        for (const p of pts) {
            const ahead = (byStart.get(key(p)) ?? []).filter((o) => o !== id);
            if (ahead.length === 1) {
                next.set(id, ahead[0]!);
                break;
            }
        }
    }
    const hasFollower = new Set(next.values());
    const groups: DrillFollowGroup[] = [];
    const used = new Set<string>();
    for (const tail of ids) {
        if (hasFollower.has(tail) || !next.has(tail) || used.has(tail))
            continue;
        const chain = [tail];
        let cur = tail;
        while (next.has(cur) && !chain.includes(next.get(cur)!)) {
            cur = next.get(cur)!;
            chain.push(cur);
        }
        if (chain.length < 2 || chain.some((id) => used.has(id))) continue;
        // Trail: each member's path up to the next member's start, then the
        // leader's whole path.
        const trail: DrillTrailPoint[] = [];
        for (let i = 0; i < chain.length; i++) {
            const pts = polyline(paths[chain[i]!]!);
            const stopAt =
                i + 1 < chain.length
                    ? key(startOf.get(chain[i + 1]!)!)
                    : undefined;
            for (const p of pts) {
                const last = trail[trail.length - 1];
                if (!last || key(last) !== key(p)) trail.push(p);
                if (stopAt && key(p) === stopAt) break;
            }
        }
        const onTrail = chain.every((id) =>
            polyline(paths[id]!).every(
                (p) => distanceToPolyline(p, trail) <= ON_TRAIL,
            ),
        );
        if (!onTrail) continue;
        chain.forEach((id) => used.add(id));
        groups.push({ performerIds: chain, trail });
    }
    return groups;
}

function distanceToPolyline(p: DrillPoint, line: DrillPoint[]): number {
    if (line.length === 1)
        return Math.hypot(p.x - line[0]!.x, p.y - line[0]!.y);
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
