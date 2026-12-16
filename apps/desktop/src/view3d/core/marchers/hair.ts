/**
 * Short, simple hair for performers who wear no hat (owner, 2026-12-13): the om-pose heads are
 * bare under the shako, so the front ensemble and the guard would otherwise show a smooth scalp.
 * A few plain, gender-neutral styles (`HAIR_STYLES`), each a low-poly shell over the skull that
 * stops at its own hairline, some with a little volume or a bun. Every body type shares one
 * head, so each style fits all. Built in the body's frame at bind (class 1.00) to ride the head
 * bone. The style and color are drawn per performer (`hairStyleFor`, `hairColor`), not stored.
 * Pure: no three.js.
 */
import {
    PART_BLACK,
    smoothLathe,
    transformPiece,
    type Mat4,
    type Piece,
    type Vec3,
} from "../instruments/mesh";
import { SKIN_TONES, hash32, type UniformLook } from "./looks";

/**
 * The skull, as an ellipsoid (om-pose head, class 1.00: crown 1.80 m, sides ±0.094, front 0.085
 * at the brow, back −0.084). A style's shell stands its thickness off it.
 */
const CENTER: Vec3 = [0, 1.7, -0.004];
const SKULL: Vec3 = [0.096, 0.102, 0.09];

/** Where a style's hair stops (m): above the brow, over the ears, at the nape. */
interface Hairline {
    front: number;
    side: number;
    back: number;
}

interface StyleSpec {
    /** How far the shell stands off the skull at the hairline (m) */
    thick: number;
    hairline: Hairline;
    /** Extra height on the crown, fading out toward the hairline (m) */
    crown?: number;
    /** Low-poly lumps over the top, for curls (m) */
    curls?: number;
    /**
     * A side part: the fringe swept over toward the performer's left, lower on that side
     * (m below the hairline's front on the right) and fuller across the front.
     */
    swept?: number;
    /** Below the skull's middle the hair hangs straight down instead of following the skull in */
    hangs?: boolean;
    /** A bun at the back of the crown, its radius (m) */
    bun?: number;
}

/**
 * The styles to choose from (owner, 2026-12-13: "a few other hairstyles"):
 * - `crop`: a short crop, close at the sides and back
 * - `buzz`: shorter still, tight to the head
 * - `curly`: short sides and a rounded, curly top
 * - `swept`: a side part, the top swept over to one side
 * - `bob`: a chin-length bob with a fringe at the brow
 * - `bun`: the crop's line, pulled back into a bun at the crown
 */
const STYLES = {
    crop: {
        thick: 0.01,
        hairline: { front: 1.735, side: 1.668, back: 1.648 },
    },
    buzz: {
        thick: 0.004,
        hairline: { front: 1.752, side: 1.69, back: 1.662 },
    },
    curly: {
        thick: 0.011,
        hairline: { front: 1.738, side: 1.672, back: 1.65 },
        crown: 0.036,
        curls: 0.012,
    },
    swept: {
        thick: 0.011,
        hairline: { front: 1.738, side: 1.668, back: 1.648 },
        crown: 0.016,
        swept: 0.03,
    },
    bob: {
        thick: 0.012,
        hairline: { front: 1.715, side: 1.585, back: 1.57 },
        crown: 0.008,
        hangs: true,
    },
    bun: {
        thick: 0.008,
        hairline: { front: 1.738, side: 1.67, back: 1.652 },
        bun: 0.04,
    },
} as const satisfies Record<string, StyleSpec>;

export type HairStyle = keyof typeof STYLES;
export const HAIR_STYLES = Object.keys(STYLES) as HairStyle[];

const smooth = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
};

/** Style `style`'s hairline at azimuth `a` (radians, 0 the face, π/2 the performer's left, π the back). */
export function hairlineAt(a: number, style: HairStyle = "crop"): number {
    const spec: StyleSpec = STYLES[style];
    const { front, side, back } = spec.hairline;
    const f = Math.cos(a);
    if (spec.hangs) {
        // a fringe straight across the brow, then down to the jaw beside the face
        return f > 0
            ? side + (front - side) * smooth(0.3, 0.6, f)
            : side + (back - side) * f * f;
    }
    const line =
        f > 0 ? side + (front - side) * f * f : side + (back - side) * f * f;
    // a side part: the fringe drops on the performer's left
    return spec.swept && f > 0
        ? line - spec.swept * smooth(0, 1, Math.sin(a)) * f
        : line;
}

/** How far style `style` stands off the skull at azimuth `a`, `up` (0 at the hairline, 1 at the crown). */
function thickness(spec: StyleSpec, a: number, up: number): number {
    let t = spec.thick + (spec.crown ?? 0) * smooth(0.15, 1, up);
    if (spec.curls)
        t +=
            spec.curls *
            smooth(0.2, 0.6, up) *
            (0.5 + 0.5 * Math.sin(5 * a) * Math.sin(9 * up));
    if (spec.swept) {
        // fuller across the front, toward the side it's swept to
        const f = Math.max(0, Math.cos(a));
        t += 0.012 * f * smooth(0.2, 0.8, up) * (0.6 + 0.4 * Math.sin(a));
    }
    return t;
}

/** A flat triangle facing out from the skull's centre, appended to `p`. */
function outwardTri(p: Piece, a: Vec3, b: Vec3, c: Vec3): void {
    const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n: Vec3 = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
    ];
    const l = Math.hypot(...n);
    if (l < 1e-12) return;
    n = [n[0] / l, n[1] / l, n[2] / l];
    const m: Vec3 = [
        (a[0] + b[0] + c[0]) / 3 - CENTER[0],
        (a[1] + b[1] + c[1]) / 3 - CENTER[1],
        (a[2] + b[2] + c[2]) / 3 - CENTER[2],
    ];
    const out = n[0] * m[0] + n[1] * m[1] + n[2] * m[2] >= 0;
    const first = p.positions.length / 3;
    for (const q of out ? [a, b, c] : [a, c, b]) {
        p.positions.push(...q);
        p.normals.push(...(out ? n : ([-n[0], -n[1], -n[2]] as Vec3)));
    }
    p.indices.push(first, first + 1, first + 2);
}

/**
 * Style `style`'s hair as flat-shaded pieces on the head bone: the shell, `segments` around and
 * `rings` from the crown down to the hairline, and the bun when it has one.
 */
export function hairPieces(
    style: HairStyle = "crop",
    segments = 20,
    rings = 7,
): Piece[] {
    const spec: StyleSpec = STYLES[style];
    const p: Piece = {
        part: PART_BLACK,
        positions: [],
        normals: [],
        indices: [],
        bone: "head",
    };
    const [cx, cy, cz] = CENTER;
    const [sx, sy, sz] = SKULL;
    const grid: Vec3[][] = [];
    for (let k = 0; k < segments; k++) {
        const a = (k / segments) * Math.PI * 2;
        const edge = hairlineAt(a, style);
        // the polar angle (from the crown) where the skull's shell reaches the hairline, or its
        // middle for hair that hangs on below it
        const reach = Math.acos(
            Math.max(-1, Math.min(1, (edge - cy) / (sy + spec.thick))),
        );
        const dome = spec.hangs ? Math.min(reach, Math.PI / 2) : reach;
        const hang = spec.hangs && edge < cy ? cy - edge : 0;
        const column: Vec3[] = [];
        const domeRings = hang > 0 ? rings - 2 : rings;
        for (let i = 0; i <= domeRings; i++) {
            const t = (i / domeRings) * dome;
            const th = thickness(spec, a, 1 - t / Math.max(dome, 1e-6));
            column.push([
                cx + (sx + th) * Math.sin(t) * Math.sin(a),
                cy + (sy + th) * Math.cos(t),
                cz + (sz + th) * Math.sin(t) * Math.cos(a),
            ]);
        }
        // hanging hair: straight down from the skull's middle, flaring a little
        for (let i = 1; hang > 0 && i <= 2; i++) {
            const d = (i / 2) * hang;
            const flare = 1 + 0.12 * (d / 0.12);
            const th = spec.thick;
            column.push([
                cx + (sx + th) * flare * Math.sin(a),
                cy - d,
                cz + (sz + th) * flare * Math.cos(a),
            ]);
        }
        grid.push(column);
    }
    for (let k = 0; k < segments; k++) {
        const c0 = grid[k];
        const c1 = grid[(k + 1) % segments];
        for (let i = 0; i + 1 < c0.length; i++) {
            if (i > 0) outwardTri(p, c0[i], c1[i], c0[i + 1]);
            outwardTri(p, c1[i], c1[i + 1], c0[i + 1]);
        }
    }
    return spec.bun ? [p, bun(spec.bun, spec.thick)] : [p];
}

/** A bun of radius `r`: a low-poly ball at the back of the crown, sunk a little into hair `thick` deep. */
function bun(r: number, thick: number): Piece {
    const profile: [number, number][] = [];
    for (let i = 0; i <= 6; i++) {
        const t = (i / 6) * Math.PI;
        profile.push([Math.max(r * Math.sin(t), 0.0001), -r * Math.cos(t)]);
    }
    const ball = smoothLathe(profile, 10, PART_BLACK);
    const at: Vec3 = [
        0,
        CENTER[1] + 0.07,
        CENTER[2] - (SKULL[2] + thick) * 0.85,
    ];
    // prettier-ignore
    const move = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...at, 1] as Mat4;
    return { ...transformPiece(ball, move), bone: "head" };
}

/** Whether a look shows bare hair: no shako, and no sousaphone beret over it. */
export function wearsHair(look: UniformLook): boolean {
    return !look.options.hat && look.options.carry?.model !== "sousaphone";
}

/**
 * The styles performers wear, drawn per performer (`hairStyleFor`). Only the crop until the
 * owner picks from `HAIR_STYLES`.
 */
export const WORN_HAIR_STYLES: readonly HairStyle[] = ["crop"];

/** A performer's hair style, from `seed` (anything stable per performer), among `styles`. */
export function hairStyleFor(
    seed: number,
    styles: readonly HairStyle[] = WORN_HAIR_STYLES,
): HairStyle {
    return styles[hash32(seed ^ 0x51ed270b) % styles.length];
}

/** Hair colors (sRGB), dark to light: black, browns, a dark blond and an auburn. */
export const HAIR_COLORS = [
    0x16110e, 0x241a14, 0x3a281d, 0x5a3d27, 0x86663d, 0x6a3320,
] as const;

/**
 * A performer's hair color, from their skin tone and `seed` (anything stable per performer):
 * darker skin tones draw from black and the dark browns; lighter ones from every color, the
 * dark ones most often.
 */
export function hairColor(skinTone: number, seed: number): number {
    const tone = SKIN_TONES.indexOf(skinTone as (typeof SKIN_TONES)[number]);
    const h = hash32(seed ^ Math.imul(skinTone, 0x9e3779b1));
    if (tone >= 3) return HAIR_COLORS[h % 3];
    // lighter: half the dark ones, then the rest
    return (h & 1) === 0
        ? HAIR_COLORS[(h >>> 1) % 3]
        : HAIR_COLORS[(h >>> 1) % HAIR_COLORS.length];
}
