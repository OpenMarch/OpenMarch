import {
    BufferGeometry,
    Float32BufferAttribute,
    Mesh,
    MeshBasicMaterial,
} from "three";
import { GROUND_LAYER, setGroundLayer } from "./groundLayers";

/**
 * Baked venue occlusion (fork #1267 item 3, fidelity.md §6 item 8): where the
 * sky and the lights can't reach, a venue is darker, and that's what makes a
 * stand sit on the ground instead of floating over it. All of it is worked
 * out once while a kit builds and costs nothing per frame:
 *
 * - Shades for the two edges of a band (a tread, riser, wall or soffit),
 *   which the kits' band builders multiply into their vertex colors:
 *   `stepShade` for the crevice where a tread meets the riser behind it,
 *   `overhangShade` for rows under a deck or roof, `footShade` for the foot
 *   of a wall.
 * - `OcclusionDecals`: one transparent mesh of soft black bands per kit, for
 *   what geometry can't carry in its own vertices: a skirt round a stand's
 *   foot, the ground under an open bleacher, the base of a pole.
 *
 * Shades multiply a color: 1 leaves it, 0 is black. Keep them gentle; the
 * surroundings are quiet backdrop (fidelity.md §3) and dirt is worse than
 * nothing.
 */

/** Edge shades of a band, at its first edge and its second. */
export type EdgeShade = readonly [number, number];

/** A band nothing shades. */
export const OPEN: EdgeShade = [1, 1];

export const OCCLUSION = {
    /** Where a tread meets the riser behind it (and a riser's foot). */
    crevice: 0.78,
    /** A floor partly shaded without a crevice (the arena's concourse). */
    underBench: 0.88,
    /** How dark the deepest cover gets, from 0 (none) to 1 (black). */
    cover: 0.5,
    /** The foot of a wall standing on the ground. */
    foot: 0.72,
    /** How high the darkening at a wall's foot reaches, meters. */
    footReach: 1.4,
    /** Ground skirts: opacity at the wall and how far out they fade. */
    skirt: { alpha: 0.34, minWidth: 0.9, maxWidth: 3.2, perHeight: 0.3 },
    /** The ground under an open bleacher, and its soft edge. */
    underStand: { alpha: 0.42, edge: 1.2 },
} as const;

/**
 * How much sky a level surface sees past an overhang, 0 to 1, in the
 * overhang's cross section: `under` meters behind the overhang's lip (negative
 * in front of it), with the overhang's underside `clearance` meters above.
 * A cosine-weighted half circle with the overhang running on behind: 1 far
 * out in the open, 1/2 under the lip, toward 0 deep under it.
 */
export function skyVisibility(under: number, clearance: number): number {
    if (clearance <= 0) return under > 0 ? 0 : 1;
    return (1 - under / Math.hypot(under, clearance)) / 2;
}

/**
 * The shade of a surface `under` meters behind an overhang's lip, `clearance`
 * meters below it: 1 in the open, `1 - strength` at the most.
 */
export function overhangShade(
    under: number,
    clearance: number,
    strength: number = OCCLUSION.cover,
): number {
    return 1 - strength * (1 - skyVisibility(under, clearance));
}

/** What covers the rows of a tier: a deck or roof above it. */
export interface Overhang {
    /** Where the overhang's lip is, in the tier's offset (meters outward). */
    lip: number;
    /** Where it ends, further out. */
    back: number;
    /** Height of its underside. */
    bottom: number;
}

/**
 * The shade at outline offset `offset` and height `y` from every overhang
 * above it (the darkest one wins: they don't stack, the sky is either
 * reached past the nearest lip or it isn't).
 */
export function coverShade(
    offset: number,
    y: number,
    overhangs: readonly Overhang[],
): number {
    let s = 1;
    for (const o of overhangs) {
        if (o.bottom <= y + 0.5 || offset > o.back) continue;
        s = Math.min(s, overhangShade(offset - o.lip, o.bottom - y));
    }
    return s;
}

/**
 * How much of an overhang's shade reaches a point `inside` meters in from
 * the overhang's end, along its length (negative past the end), with the
 * overhang `clearance` meters overhead: all of it well inside, half at the
 * end, none a clearance past it. Keeps a deck's shade from stopping dead at
 * its last section.
 */
export function endFalloff(inside: number, clearance: number): number {
    const c = Math.max(clearance, 1e-3);
    return Math.min(1, Math.max(0, 0.5 + inside / (2 * c)));
}

/** An overhang that covers only a stretch `from` to `to` along a path. */
export interface PathOverhang extends Overhang {
    from: number;
    to: number;
}

/**
 * The shade at path position `s`, outline offset `offset` and height `y`
 * under overhangs that each cover a stretch of the path (`endFalloff` at
 * their ends).
 */
export function pathCoverShade(
    s: number,
    offset: number,
    y: number,
    overhangs: readonly PathOverhang[],
): number {
    let shade = 1;
    for (const o of overhangs) {
        if (o.bottom <= y + 0.5 || offset > o.back) continue;
        const clearance = o.bottom - y;
        const w = endFalloff(Math.min(s - o.from, o.to - s), clearance);
        if (w <= 0) continue;
        const k = overhangShade(offset - o.lip, clearance);
        shade = Math.min(shade, 1 - (1 - k) * w);
    }
    return shade;
}

/**
 * A stepped row's edge shades: the tread from its front (open) to its back
 * (the crevice under the next riser), the riser from its foot (the crevice)
 * to its top. `front` and `back` are the cover at the row's front and back
 * (`coverShade`).
 */
export function stepShade(
    front = 1,
    back = front,
): { tread: EdgeShade; riser: EdgeShade } {
    return {
        tread: [front, back * OCCLUSION.crevice],
        riser: [front * OCCLUSION.crevice, front],
    };
}

/**
 * The shade for the foot of a vertical face `height` meters tall that stands
 * on the ground, its top left at 1. A face this coarse has vertices only at
 * its foot and top, so the shade spreads over its whole height; it is eased
 * off for tall faces so the darkening adds up to about the same as a band
 * `footReach` high.
 */
export function footShade(height: number): number {
    if (height <= 0) return 1;
    const k = Math.min(1, OCCLUSION.footReach / height);
    return 1 - (1 - OCCLUSION.foot) * k;
}

/** How far a skirt reaches out from a wall `height` meters tall. */
export function skirtWidth(height: number): number {
    const s = OCCLUSION.skirt;
    return Math.min(s.maxWidth, Math.max(s.minWidth, height * s.perHeight));
}

/** Multiplies a flat RGB array's vertices `from` to `to` by `shade`. */
export function shadeVertices(
    colors: number[],
    from: number,
    to: number,
    shade: (vertex: number) => number,
): void {
    for (let v = from; v < to; v++) {
        const s = shade(v - from);
        colors[v * 3] *= s;
        colors[v * 3 + 1] *= s;
        colors[v * 3 + 2] *= s;
    }
}

type XZ = readonly [number, number];

/**
 * Soft black bands lying on the ground (or on any level surface), built into
 * one mesh: one draw call per kit. They darken what's under them by their
 * opacity, which fades to nothing at their outer edge. Positions are in the
 * kit root's frame.
 */
export class OcclusionDecals {
    readonly pos: number[] = [];
    readonly rgba: number[] = [];

    get empty(): boolean {
        return this.pos.length === 0;
    }

    private vertex(x: number, y: number, z: number, alpha: number) {
        this.pos.push(x, y, z);
        this.rgba.push(0, 0, 0, alpha);
    }

    /** A quad a-b-c-d with an opacity per corner, facing up either way. */
    quad(
        corners: readonly [XZ, XZ, XZ, XZ],
        y: number,
        alpha: readonly [number, number, number, number],
    ): this {
        const [a, b, c, d] = corners;
        // Wind it to face +Y, so it can draw single-sided.
        const cross =
            (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
        const order = cross < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (const k of order)
            this.vertex(corners[k][0], y, corners[k][1], alpha[k]);
        return this;
    }

    /**
     * A band along the closed or open polyline `line` at height `y`, from
     * `inner` meters inside it (at full opacity `alpha`) to `width` meters
     * outside it (at 0). "Outside" is the right-hand side of the line walked
     * in order in plain (x, z) coordinates (`orientCcw` makes it a loop's
     * outside); `flip` takes the other side.
     */
    band(
        line: readonly XZ[],
        y: number,
        {
            width,
            alpha,
            inner = 0,
            closed = true,
            flip = false,
        }: {
            width: number;
            alpha: number;
            inner?: number;
            closed?: boolean;
            flip?: boolean;
        },
    ): this {
        const n = line.length;
        if (n < 2) return this;
        const sign = flip ? -1 : 1;
        // Miter normals at each point, so neighboring quads share an edge.
        const normals = line.map((p, i): XZ => {
            const prev = line[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
            const next = line[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
            // An open line's ends have one segment: use it for both.
            const n1 =
                p === next ? segmentNormal(prev, p) : segmentNormal(p, next);
            const n0 = p === prev ? n1 : segmentNormal(prev, p);
            let nx = n0[0] + n1[0];
            let nz = n0[1] + n1[1];
            const len = Math.hypot(nx, nz);
            if (len < 1e-6) return [sign * n1[0], sign * n1[1]];
            nx /= len;
            nz /= len;
            // Lengthen at a corner so the band keeps its width, up to 2x.
            const cos = Math.max(0.5, nx * n1[0] + nz * n1[1]);
            return [(sign * nx) / cos, (sign * nz) / cos];
        });
        const at = (i: number, d: number): XZ => [
            line[i][0] + normals[i][0] * d,
            line[i][1] + normals[i][1] * d,
        ];
        const segs = closed ? n : n - 1;
        for (let i = 0; i < segs; i++) {
            const j = (i + 1) % n;
            this.quad(
                [at(i, -inner), at(j, -inner), at(j, width), at(i, width)],
                y,
                [alpha, alpha, 0, 0],
            );
        }
        return this;
    }

    /**
     * A skirt round a rectangle `w` by `d` centered at (x, z), turned `yaw`
     * about +Y: for a stand, a wall or a building standing on the ground.
     * `under` also fills the rectangle (an open stand's shadowed ground).
     */
    rect(
        x: number,
        z: number,
        w: number,
        d: number,
        yaw: number,
        y: number,
        {
            width,
            alpha,
            under,
        }: { width: number; alpha: number; under?: number },
    ): this {
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const corner = (lx: number, lz: number): XZ => [
            x + lx * c + lz * s,
            z - lx * s + lz * c,
        ];
        const hw = w / 2;
        const hd = d / 2;
        const line = [
            corner(-hw, -hd),
            corner(hw, -hd),
            corner(hw, hd),
            corner(-hw, hd),
        ];
        if (under !== undefined && under > 0) {
            // A soft-edged fill: full inside an inset, fading to the skirt.
            const e = Math.min(OCCLUSION.underStand.edge, hw, hd);
            const inset = [
                corner(-hw + e, -hd + e),
                corner(hw - e, -hd + e),
                corner(hw - e, hd - e),
                corner(-hw + e, hd - e),
            ];
            this.quad(inset as [XZ, XZ, XZ, XZ], y, [
                under,
                under,
                under,
                under,
            ]);
            for (let i = 0; i < 4; i++) {
                const j = (i + 1) % 4;
                this.quad([inset[i], inset[j], line[j], line[i]], y, [
                    under,
                    under,
                    alpha,
                    alpha,
                ]);
            }
        }
        return this.band(orientCcw(line), y, { width, alpha });
    }

    /** A round skirt of radius `r` (the base of a pole), fading out `width`. */
    disc(
        x: number,
        z: number,
        r: number,
        y: number,
        { width, alpha }: { width: number; alpha: number },
        segments = 10,
    ): this {
        const line: XZ[] = [];
        for (let i = 0; i < segments; i++) {
            const a = (i / segments) * Math.PI * 2;
            line.push([x + Math.cos(a) * r, z + Math.sin(a) * r]);
        }
        const centre: XZ = [x, z];
        for (let i = 0; i < segments; i++) {
            const j = (i + 1) % segments;
            this.quad([centre, line[i], line[j], centre], y, [
                alpha,
                alpha,
                alpha,
                alpha,
            ]);
        }
        return this.band(orientCcw(line), y, { width, alpha });
    }

    /**
     * The decals as one mesh, or null when there are none. Drawn on the
     * ground layer `level` (`GROUND_LAYER.occlusion` by default: over the
     * ground, site, track and its paint, under the field) after the opaque
     * scene, and never cast or receive shadows. `name` names the mesh.
     */
    build(name: string, level: number = GROUND_LAYER.occlusion): Mesh | null {
        if (this.empty) return null;
        const geo = new BufferGeometry();
        geo.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
        geo.setAttribute("color", new Float32BufferAttribute(this.rgba, 4));
        geo.computeBoundingSphere();
        const mat = setGroundLayer(
            new MeshBasicMaterial({
                color: 0xffffff,
                vertexColors: true,
                transparent: true,
                depthWrite: false,
                toneMapped: false,
            }),
            level,
        );
        const mesh = new Mesh(geo, mat);
        mesh.name = name;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        // Before other transparent things on the ground (site paint fades,
        // lane lines), so they're darkened the same way the ground is.
        mesh.renderOrder = -1;
        mesh.userData.occlusion = true;
        return mesh;
    }
}

/** Disposes a mesh `OcclusionDecals.build` made. */
export function disposeDecals(mesh: Mesh | null): void {
    if (!mesh) return;
    mesh.geometry.dispose();
    (mesh.material as MeshBasicMaterial).dispose();
}

/**
 * The outward normal of segment a→b on a loop that runs counterclockwise in
 * plain (x, z) coordinates (`loopArea` positive): its right-hand side.
 */
function segmentNormal(a: XZ, b: XZ): XZ {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    return [dz / len, -dx / len];
}

/** Twice the signed area of a loop in plain (x, z) coordinates. */
export function loopArea(line: readonly XZ[]): number {
    let a = 0;
    for (let i = 0; i < line.length; i++) {
        const p = line[i];
        const q = line[(i + 1) % line.length];
        a += p[0] * q[1] - q[0] * p[1];
    }
    return a;
}

/** The loop in the order whose right-hand side (`segmentNormal`) is its outside. */
export function orientCcw(line: readonly XZ[]): XZ[] {
    return loopArea(line) >= 0 ? [...line] : [...line].reverse();
}
