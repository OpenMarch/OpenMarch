// cspell:words glsl
/**
 * What a flag's silk is before anything moves it (props-spec.md section 7):
 * its grid, its outline, where its artwork lies, its ripple, and the size of
 * the performer it goes around. `silkSprings.ts` and `silkNet.ts` move it;
 * `silkFigure.ts` lays it out as a 2D figure's symbol.
 *
 * Silk frame: +X out from the pole to the fly, +Y up the pole, +Z the face
 * (X × Y). The origin is the top of the hoist edge, so a flat silk spans
 * x in [0, fly], y in [−header, 0]. Pure: no three.js.
 *
 * A silk's shape (`../sizes/silkShapes`) shapes the grid before it moves:
 * each column of the grid runs from the outline's top to its bottom at that
 * point of the fly (the depth field). Where a column crosses the outline
 * more than twice (a hollow, a hook, a notch) the grid spans the outline's
 * envelope and the silk shader cuts the rest away with the shape's mask
 * (`silkMask.ts`), so the 3D silk ends where the Artwork template's shape
 * mask does. A silk with no shape is the header × fly rectangle.
 */
import {
    cutPathBounds,
    cutPathHeader,
    sampleCutPath,
    silkCutShape,
    type CutPath,
} from "../sizes/silkCuts";
import { SILK_SHAPE_IDS, silkShape } from "../sizes/silkShapes";
import type { Detail } from "./model";

/** The global silk defaults, not editable (props-spec.md section 7, ticket 10). */
export const SILK_WAVE = {
    /** The wave's height, m (`SILK_CLOTH.ripple` says how much of it shows). */
    amplitude: 0.055,
    /** Its length along the fly, m. */
    wavelength: 0.9,
    /** How fast it travels toward the fly at rest, m/s. */
    waveSpeed: 0.2,
    /** Per m/s of speed: faster travel and a taller wave. */
    speedCoupling: 0.25,
} as const;

/**
 * The performer a silk goes around, not through, as shares of their height:
 * a column about their upright from the ground to the shoulders, wider
 * across the shoulders than from chest to back, with a rounded top, and a
 * round head over it. The head is the 2D figure's; the 3D silk's head and
 * arms are `SILK_LIMBS` (`silkSprings.ts`).
 */
export const SILK_BODY = {
    /** The top of the column's upright: the shoulders. */
    shoulders: 0.82,
    /** How far out the legs reach from the upright: across, and front to back. */
    legs: [0.095, 0.07],
    /** And the trunk. */
    trunk: [0.13, 0.075],
    /** The heights the one turns into the other between. */
    hips: [0.42, 0.52],
    /** The middle of the head, up the upright. */
    head: 0.93,
    /** The head's radius. */
    headSize: 0.065,
    /** The length of cloth out from the pole over which the body comes to move it, m: the hoist stays on its pole. */
    fade: 0.1,
} as const;

/** Cells out to the fly and along the pole, per detail (ticket 18). */
export const SILK_GRID: Record<Detail, { fly: number; header: number }> = {
    high: { fly: 24, header: 16 },
    low: { fly: 12, header: 8 },
};

/** Points along the fly where a Cut's depth field is sampled, less one. */
export const SILK_CUT_SAMPLES = 16;

/**
 * The shader's index of a silk's shape: 0 for none (the rectangle), else 1
 * plus its index in `SILK_SHAPE_IDS`.
 */
export function silkCutIndex(shape: string | undefined): number {
    return shape ? SILK_SHAPE_IDS.indexOf(shape as never) + 1 : 0;
}

/**
 * A Cut's depth field: at each of `SILK_CUT_SAMPLES + 1` even steps from
 * the pole (0) to the fly (1), how far down the outline's top and bottom
 * are, as fractions of the header.
 */
export interface SilkCutProfile {
    top: readonly number[];
    bottom: readonly number[];
    /** The outline's lowest point, in headers: 1 unless it hangs below the pole. */
    depth: number;
}

/** A Cut's depth field, from a catalog id with a traced shape or a path. */
export function silkCutProfile(cut: string | CutPath): SilkCutProfile {
    const path = typeof cut === "string" ? silkCutShape(cut)?.path : cut;
    if (!path) throw new Error(`${String(cut)}: no traced silk Cut`);
    const fly = cutPathBounds(path).maxX;
    const header = cutPathHeader(path);
    // the outline, closed by the pole edge back up to (0, 0)
    const poly = [...sampleCutPath(path), [0, 0] as const];
    const top: number[] = [];
    const bottom: number[] = [];
    // the flattened outline can fall a hair short of a curve's true fly
    const reach = Math.max(...poly.map((p) => p[0]));
    for (let i = 0; i <= SILK_CUT_SAMPLES; i++) {
        const x = Math.min((i / SILK_CUT_SAMPLES) * fly, reach);
        let lo = Infinity;
        let hi = -Infinity;
        for (let k = 1; k < poly.length; k++) {
            const [ax, ay] = poly[k - 1];
            const [bx, by] = poly[k];
            if (x < Math.min(ax, bx) - 1e-9 || x > Math.max(ax, bx) + 1e-9)
                continue;
            const ys =
                Math.abs(bx - ax) < 1e-12
                    ? [ay, by]
                    : [ay + ((x - ax) / (bx - ax)) * (by - ay)];
            for (const y of ys) {
                lo = Math.min(lo, y);
                hi = Math.max(hi, y);
            }
        }
        top.push(lo / header);
        bottom.push(hi / header);
    }
    return { top, bottom, depth: cutPathBounds(path).maxY / header };
}

const RECTANGLE: SilkCutProfile = {
    top: new Array<number>(SILK_CUT_SAMPLES + 1).fill(0),
    bottom: new Array<number>(SILK_CUT_SAMPLES + 1).fill(1),
    depth: 1,
};

/** Every shape's depth field, in the shader's order: the rectangle first. */
export function silkCutProfiles(): SilkCutProfile[] {
    return [
        RECTANGLE,
        ...SILK_SHAPE_IDS.map((id) => silkCutProfile(silkShape(id).path)),
    ];
}

/** A Cut's top and bottom at `u` of the fly, in headers, and their slopes along it, into `out`. None is the rectangle's. */
export function silkEdges(
    u: number,
    cut: SilkCutProfile | undefined,
    out: number[],
): void {
    const { top, bottom } = cut ?? RECTANGLE;
    const f = Math.min(Math.max(u, 0), 1) * SILK_CUT_SAMPLES;
    const i = Math.min(Math.floor(f), SILK_CUT_SAMPLES - 1);
    const w = f - i;
    out[0] = top[i] + w * (top[i + 1] - top[i]);
    out[1] = bottom[i] + w * (bottom[i + 1] - bottom[i]);
    out[2] = (top[i + 1] - top[i]) * SILK_CUT_SAMPLES;
    out[3] = (bottom[i + 1] - bottom[i]) * SILK_CUT_SAMPLES;
}

/**
 * Where (u, v) of the grid lies on the flat silk, as an Artwork template
 * and the shape's mask read it: x from the pole (0) to the fly (1), y from
 * the top of the pole edge (0) down to the outline's lowest point (1).
 */
export function silkPlanar(
    u: number,
    v: number,
    cut: SilkCutProfile = RECTANGLE,
): [x: number, y: number] {
    const edges = [0, 1, 0, 0];
    silkEdges(u, cut, edges);
    const [top, bot] = edges;
    return [u, (top + (1 - v) * (bot - top)) / cut.depth];
}

/** A silk's size, which face is out, and its shape. */
export interface SilkSize {
    /** Out from the pole to the fly edge, m. */
    fly: number;
    /** Along the pole, m. */
    header: number;
    /** +1, or −1 for a mirror image: its ripple and folds push out of the other face. */
    mirror: number;
    /** Its Cut; none is the header × fly rectangle. */
    cut?: SilkCutProfile;
}

const TAU = Math.PI * 2;
const wrap = (a: number) => a - TAU * Math.floor(a / TAU);

/**
 * A silk's ripple's phase at a moment, wrapped to [0, 2π) in double
 * precision so the shader's floats stay small however long the show runs.
 * The speed's share of its travel follows the distance the performer has
 * covered (`distance`), so it is continuous where the speed changes.
 */
export function silkPhase(
    /** The show clock, s. */
    seconds: number,
    /** Ground distance covered since the show's start, m. */
    distance: number,
    /** The silk's phase seed, radians. */
    seed: number,
): number {
    const travel =
        SILK_WAVE.waveSpeed * (seconds + SILK_WAVE.speedCoupling * distance);
    return wrap((TAU / SILK_WAVE.wavelength) * travel - seed);
}

/** A phase seed per silk, spread by the golden angle so neighbors differ. */
export function silkSeed(index: number): number {
    return wrap(index * 2.399963);
}

/**
 * Every shape's depth field as GLSL `vec2(top, bottom)`s and its depth in
 * headers, the rectangle first.
 */
function cutTable(): string {
    const cuts = silkCutProfiles();
    const n = cuts.length * (SILK_CUT_SAMPLES + 1);
    const values = cuts.flatMap((c) =>
        c.top.map((t, i) => `vec2(${t.toFixed(6)}, ${c.bottom[i].toFixed(6)})`),
    );
    const depths = cuts.map((c) => c.depth.toFixed(6));
    return `const vec2 SILK_CUTS[${n}] = vec2[${n}](${values.join(", ")});
const float SILK_CUT_DEPTH[${cuts.length}] = float[${cuts.length}](${depths.join(", ")});`;
}

/** A constant as the shaders spell it. */
export const silkFloat = (x: number) => x.toFixed(6);

/**
 * The shaders' copy of the sheet: the shapes' depth fields, `silkEdges(u,
 * cut)` ({@link silkEdges}: top, bottom and their slopes) and
 * `silkPlanar(u, v, cut)` ({@link silkPlanar}), with `cut` the shape's index
 * ({@link silkCutIndex}).
 */
export const SILK_SHEET_SHADER = /* glsl */ `
${cutTable()}
vec4 silkEdges(float u, float cut) {
  const int SAMPLES = ${SILK_CUT_SAMPLES};
  float f = clamp(u, 0.0, 1.0) * float(SAMPLES);
  int i = min(int(floor(f)), SAMPLES - 1);
  int base = int(cut + 0.5) * (SAMPLES + 1);
  vec2 a = SILK_CUTS[base + i], b = SILK_CUTS[base + i + 1];
  return vec4(mix(a, b, f - float(i)), (b - a) * float(SAMPLES));
}
vec2 silkPlanar(float u, float v, float cut) {
  vec2 tb = silkEdges(u, cut).xy;
  return vec2(u, (tb.x + (1.0 - v) * (tb.y - tb.x)) / SILK_CUT_DEPTH[int(cut + 0.5)]);
}
`;
