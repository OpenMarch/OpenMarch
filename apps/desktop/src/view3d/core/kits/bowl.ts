import {
    BufferGeometry,
    Float32BufferAttribute,
    Vector3,
    type Vector3Tuple,
} from "three";
import {
    coverShade,
    footShade,
    OCCLUSION,
    overhangShade,
    stepShade,
    type EdgeShade,
    type Overhang,
} from "../environment/occlusion";
import { ft } from "../environment/units";
import type { SeatRow } from "../types";

/**
 * Continuous seating bowls (P2.4), ported from the reference demo's
 * `bowlOutline`, `ringBand` and `bandMesh`. Framework-free; meters.
 *
 * A bowl is a rounded rectangle around the field. Every row is the same
 * outline offset outward by a distance `d`, so all rings share one point
 * count and two rings can be joined with quads (`ringBand`). Treads, risers,
 * back walls and soffits are bands between rings, built as a few meshes.
 */

/** Points on one ring; the ring is closed (the last point joins the first). */
export type Ring = Vector3[];

/** Returns the ring at outward offset `d` meters, at height `y`. */
export type BowlOutline = (d: number, y: number) => Ring;

export interface BowlOutlineOptions {
    /** Center of the rounded rectangle. */
    centerX: number;
    centerZ: number;
    /** Inner half-extents (offset 0), meters. */
    halfX: number;
    halfZ: number;
    /** Corner radius at offset 0. Clamped to the half-extents. */
    cornerRadius: number;
}

/** Points per straight along X and along Z, and per corner arc (from the demo). */
const NX = 28;
const NZ = 14;
const NA = 16;

/** Number of points on every ring of a bowl outline. */
export const RING_POINTS = 2 * NX + 2 * NZ + 4 * NA;

/**
 * A rounded-rectangle outline. Points run front straight (+Z, from side 1 to
 * side 2), side-2 end, back straight, side-1 end, with no repeated point.
 */
export function bowlOutline(options: BowlOutlineOptions): BowlOutline {
    const { centerX: cx, centerZ: cz } = options;
    const rc = Math.max(
        0,
        Math.min(options.cornerRadius, options.halfX, options.halfZ),
    );
    const sx = options.halfX - rc;
    const sz = options.halfZ - rc;
    return (d, y) => {
        const r = rc + d;
        const pts: Ring = [];
        const arc = (ax: number, az: number, a0: number, a1: number) => {
            for (let j = 0; j < NA; j++) {
                const a = a0 + ((a1 - a0) * j) / NA;
                pts.push(
                    new Vector3(
                        cx + ax + r * Math.cos(a),
                        y,
                        cz + az + r * Math.sin(a),
                    ),
                );
            }
        };
        for (let i = 0; i < NX; i++)
            pts.push(new Vector3(cx - sx + (2 * sx * i) / NX, y, cz + sz + r));
        arc(sx, sz, Math.PI / 2, 0);
        for (let i = 0; i < NZ; i++)
            pts.push(new Vector3(cx + sx + r, y, cz + sz - (2 * sz * i) / NZ));
        arc(sx, -sz, 0, -Math.PI / 2);
        for (let i = 0; i < NX; i++)
            pts.push(new Vector3(cx + sx - (2 * sx * i) / NX, y, cz - sz - r));
        arc(-sx, -sz, -Math.PI / 2, -Math.PI);
        for (let i = 0; i < NZ; i++)
            pts.push(new Vector3(cx - sx - r, y, cz - sz + (2 * sz * i) / NZ));
        arc(-sx, sz, Math.PI, Math.PI / 2);
        return pts;
    };
}

/**
 * Signed horizontal distance from the outline at offset 0: negative inside
 * the bowl floor, positive in the stands. Useful for placing and checking
 * cameras and seats.
 */
export function outlineOffset(
    options: BowlOutlineOptions,
    x: number,
    z: number,
): number {
    const rc = Math.max(
        0,
        Math.min(options.cornerRadius, options.halfX, options.halfZ),
    );
    // Signed distance to a rounded box with half-extents (halfX, halfZ).
    const qx = Math.abs(x - options.centerX) - (options.halfX - rc);
    const qz = Math.abs(z - options.centerZ) - (options.halfZ - rc);
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qz, 0));
    const inside = Math.min(Math.max(qx, qz), 0);
    return outside + inside - rc;
}

/**
 * Which of a bowl outline's segments belong to each part of the rounded
 * rectangle, in ring order: front straight, side-2 corner, side-2 end,
 * back corner, back straight, back corner, side-1 end, side-1 corner.
 */
export const RING_PARTS: { kind: "x" | "z" | "arc"; segments: number }[] = [
    { kind: "x", segments: NX },
    { kind: "arc", segments: NA },
    { kind: "z", segments: NZ },
    { kind: "arc", segments: NA },
    { kind: "x", segments: NX },
    { kind: "arc", segments: NA },
    { kind: "z", segments: NZ },
    { kind: "arc", segments: NA },
];

/** Segments per seating section on each kind of ring part. */
export interface SectionLayout {
    x: number;
    z: number;
    arc: number;
}

/**
 * Splits every ring of a bowl outline into seating sections whose aisles run
 * straight down the bowl: parallel on the straights, fanning out radially in
 * the corners. Returns the point index where each section starts (ascending,
 * the first is 0) and a texture `u` per point (length `RING_POINTS + 1`, so
 * the closing segment has its own end value) that counts sections: section k
 * spans u = k to k + 1.
 */
export function ringSections(layout: SectionLayout): {
    starts: number[];
    u: number[];
} {
    const starts: number[] = [];
    const u: number[] = [0];
    let index = 0;
    for (const part of RING_PARTS) {
        const per = layout[part.kind];
        if (per < 1 || part.segments % per !== 0)
            throw new Error(
                `ringSections: ${part.segments} ${part.kind} segments don't split into ${per}`,
            );
        for (let s = 0; s < part.segments; s++) {
            if (s % per === 0) starts.push(index);
            u.push(u[u.length - 1] + 1 / per);
            index++;
        }
    }
    return { starts, u };
}

/**
 * Two rings to join, how many meters of ring one texture tile spans, and
 * where along the tile (in tiles) the band's first point starts.
 */
export interface RingPair {
    a: Ring;
    b: Ring;
    tile?: number;
    uOffset?: number;
    /**
     * Texture `u` per ring point (length `a.length + 1`; the last value ends
     * the closing segment). Overrides `tile` and `uOffset` when set.
     */
    u?: number[];
    /**
     * Baked occlusion at ring `a` and ring `b` (`occlusion.ts`), written
     * into the band's vertex colors when any pair has one.
     */
    shade?: EdgeShade;
}

/**
 * Appends quads between two closed rings with matching point counts. `u`
 * runs along the ring in units of `tile` meters, starting at `uOffset`; `v`
 * runs from `a` (0) to `b` (1).
 */
export function ringBand(
    a: Ring,
    b: Ring,
    pos: number[],
    uv: number[],
    tile: number,
    uOffset = 0,
    uAt?: number[],
): void {
    if (a.length !== b.length) throw new Error("ringBand: ring sizes differ");
    if (uAt && uAt.length !== a.length + 1)
        throw new Error("ringBand: u needs one value per point plus one");
    let u = uOffset * tile;
    for (let i = 0; i < a.length; i++) {
        const j = (i + 1) % a.length;
        const seg = a[i].distanceTo(a[j]);
        const p = a[i];
        const q = a[j];
        const r = b[j];
        const s = b[i];
        const u0 = uAt ? uAt[i] : u / tile;
        const u1 = uAt ? uAt[i + 1] : (u + seg) / tile;
        pos.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
        pos.push(p.x, p.y, p.z, r.x, r.y, r.z, s.x, s.y, s.z);
        uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
        u += seg;
    }
}

/** Default texture tile along a band: 40 ft, as in the demo. */
export const DEFAULT_BAND_TILE = ft(40);

/**
 * One non-indexed geometry holding every band in `pairs`. When any pair has
 * a `shade`, the geometry gets vertex colors from it (white elsewhere), for a
 * material with `vertexColors`.
 */
export function bandGeometry(pairs: RingPair[]): BufferGeometry {
    const pos: number[] = [];
    const uv: number[] = [];
    /** Each shaded pair's first and last vertex and its two edge shades. */
    const shaded: [number, number, EdgeShade][] = [];
    for (const { a, b, tile, uOffset, u, shade } of pairs) {
        const from = pos.length / 3;
        ringBand(a, b, pos, uv, tile ?? DEFAULT_BAND_TILE, uOffset, u);
        if (shade) shaded.push([from, pos.length / 3, shade]);
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    if (shaded.length) {
        const col = new Float32Array(pos.length).fill(1);
        for (const [from, to, [sa, sb]] of shaded) {
            // `ringBand` writes p q r, p r s per segment: a a b, a b b.
            for (let v = from; v < to; v += 6) {
                const k = v * 3;
                col.fill(sa, k, k + 6);
                col.fill(sb, k + 6, k + 9);
                col.fill(sa, k + 9, k + 12);
                col.fill(sb, k + 12, k + 18);
            }
        }
        geo.setAttribute("color", new Float32BufferAttribute(col, 3));
    }
    geo.computeVertexNormals();
    return geo;
}

/** One tier of rows. Offsets are outline offsets; heights are meters. */
export interface BowlTier {
    /** Outline offset of the tier's front edge. */
    offset: number;
    rows: number;
    /** Tread depth. */
    depth: number;
    /** Height step between rows. */
    rise: number;
    /** Tread height of the first row. */
    base: number;
    /** Height of the tier's front edge below the first tread (0 = floor). */
    bottom: number;
    /** Put this tier's front riser in `fascia` instead of `risers`. */
    fascia?: boolean;
    /** Crowd side for this tier's seat rows. */
    side?: SeatRow["side"];
    /**
     * Seating sections: when set, tread `u` counts sections (`ringSections`)
     * instead of meters, so one texture tile spans one section and its aisles.
     */
    sections?: SectionLayout;
}

/** Where a built tier ends. */
export interface BuiltTier extends BowlTier {
    /** Outline offset of the back edge. */
    back: number;
    /** Tread height of the last row. */
    top: number;
}

export interface BowlTiersOptions {
    /** Height of the back wall above the last tread. Default 4 ft. */
    rim?: number;
    /** How far a raised tier's soffit drops toward the back. Default 6 ft. */
    soffitDrop?: number;
    /** Seat height above the tread for seat rows. Default 1.35 ft. */
    seatHeight?: number;
    /** Riser texture tile along the fascia. Default 60 ft. */
    fasciaTile?: number;
}

export interface BowlTiers {
    tiers: BuiltTier[];
    /** Every tread. */
    treads: RingPair[];
    /** Risers, back walls and soffits. */
    risers: RingPair[];
    /** Front risers of tiers marked `fascia`. */
    fascia: RingPair[];
    /** One closed seat row per tread, at seat height. */
    seatRows: SeatRow[];
}

/**
 * Builds the rings for stacked tiers that follow `outline`. Each row is a
 * riser from the previous tread height up to its own, then a tread `depth`
 * deep. Each tier gets a back wall down to the floor, and a raised tier
 * (`bottom > 0`) gets a soffit underneath.
 */
export function bowlTiers(
    outline: BowlOutline,
    tiers: BowlTier[],
    options: BowlTiersOptions = {},
): BowlTiers {
    const rim = options.rim ?? ft(4);
    const soffitDrop = options.soffitDrop ?? ft(6);
    const seatHeight = options.seatHeight ?? ft(1.35);
    const fasciaTile = options.fasciaTile ?? ft(60);
    const out: BowlTiers = {
        tiers: [],
        treads: [],
        risers: [],
        fascia: [],
        seatRows: [],
    };
    // Each raised tier overhangs the rows of the tiers in front of and below
    // it: their back rows see less sky, so they're baked darker.
    const over = tierOverhangs(tiers);
    const cover = (o: number, h: number) => coverShade(o, h, over);
    for (const t of tiers) {
        let prevH = t.bottom;
        const treadU = t.sections ? ringSections(t.sections).u : undefined;
        for (let i = 0; i < t.rows; i++) {
            const o = t.offset + i * t.depth;
            const h = t.base + i * t.rise;
            const front = outline(o, h);
            const step = stepShade(cover(o, h), cover(o + t.depth, h));
            if (t.fascia && i === 0)
                out.fascia.push({
                    a: outline(o, prevH),
                    b: front,
                    tile: fasciaTile,
                });
            else
                out.risers.push({
                    a: outline(o, prevH),
                    b: front,
                    // A floor tier's first riser stands on the floor:
                    // darker at its foot, not a crevice.
                    shade:
                        i === 0 && t.bottom <= 0
                            ? [
                                  footShade(h - prevH) * step.riser[1],
                                  step.riser[1],
                              ]
                            : step.riser,
                });
            out.treads.push({
                a: front,
                b: outline(o + t.depth, h),
                u: treadU,
                shade: step.tread,
            });
            out.seatRows.push({
                points: outline(o + t.depth * 0.45, h + seatHeight).map(
                    (p): Vector3Tuple => [p.x, p.y, p.z],
                ),
                closed: true,
                depth: t.depth,
                side: t.side ?? "neutral",
            });
            prevH = h;
        }
        const back = t.offset + t.rows * t.depth;
        const top = t.base + (t.rows - 1) * t.rise;
        out.risers.push({
            a: outline(back, top + rim),
            b: outline(back, 0),
            shade: [1, footShade(top + rim)],
        });
        if (t.bottom > 0)
            // The soffit: lit from the field at its lip, dark deep under.
            out.risers.push({
                a: outline(t.offset, t.bottom),
                b: outline(back, t.bottom - soffitDrop),
                shade: [
                    overhangShade(0, t.bottom, OCCLUSION.cover * 0.6),
                    overhangShade(back - t.offset, t.bottom, OCCLUSION.cover),
                ],
            });
        out.tiers.push({ ...t, back, top });
    }
    return out;
}

/** The overhang each raised tier makes over the rows below it. */
export function tierOverhangs(tiers: readonly BowlTier[]): Overhang[] {
    return tiers
        .filter((t) => t.bottom > 0)
        .map((t) => ({
            lip: t.offset,
            back: t.offset + t.rows * t.depth,
            bottom: t.bottom,
        }));
}

/**
 * The crowd's baked occlusion in a bowl (`KitCrowdOptions.occlusion`): the
 * cover over the tread a person at (x, y, z) sits on, matching the treads'
 * own shade (`bowlTiers`).
 */
export function bowlOcclusion(
    outline: BowlOutlineOptions,
    tiers: readonly BowlTier[],
    seatHeight: number = ft(1.35),
): (x: number, y: number, z: number) => number {
    const over = tierOverhangs(tiers);
    return (x, y, z) =>
        coverShade(outlineOffset(outline, x, z), y - seatHeight, over);
}

/** A ring's points in plan, for `OcclusionDecals.band`. */
export function ringPlan(ring: Ring): [number, number][] {
    return ring.map((p): [number, number] => [p.x, p.z]);
}
