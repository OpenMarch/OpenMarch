// cspell:words highp
/**
 * A flag's silk as a performer's 2D figure shows it (ADR 0019): a symbol
 * for a picture from above, where a hanging silk is a sheet on edge and
 * shows as a line. It is laid out level beside its pole, away from its
 * performer, its strips fanned about the pole so it shows a wedge of its
 * colors, short and near them. It is still, and only the figure bake (and
 * the scrub page's figure view) draws it: the 3D View's silks are
 * `silkSprings.ts` and `silkNet.ts`.
 *
 * Every show's figures were baked with these numbers: a change to what this
 * draws needs `FIGURE_VERSION` (`figureLooks.ts`) raised.
 *
 * The shader ({@link silkFigureShader}) mirrors {@link silkFigurePoint} line
 * for line; `silkShaders.test.ts` runs the two on the same numbers. Silk
 * frame as in `silkSheet.ts`. Pure: no three.js.
 */
import {
    SILK_BODY,
    SILK_WAVE,
    silkEdges,
    silkFloat as f6,
    type SilkSize,
} from "./silkSheet";

/** How a figure's silk is drawn, not to scale. A 2-step interval is 1.14 m: at this size a row of flags shows each performer, and no silk covers a neighbor. */
export const SILK_FIGURE = {
    /** Radians the strips are fanned about the pole, from the hoist's top to its bottom: 80 degrees. */
    fan: 1.4,
    /** The fly as drawn, m: the fan's chord is about a step (22.5 in.). */
    fly: 0.42,
    /**
     * The farthest it is drawn from the performer's upright, m: 1.25 steps.
     * A pole held out past there (a swing flag's) has its silk along it all
     * the same: each strip may go its `fly` out from its place on the hoist.
     */
    reach: 0.71,
    /** Its ripple's height, as a share of the cloth's wave (`SILK_WAVE.amplitude`). */
    ripple: 0.15,
    /** It ends this far above the ground, its ripple gone over this much more, m. */
    ground: 0.02,
    groundFade: 0.15,
} as const;

/** Under this lean (a sine) a pole is upright: level across it, its silk goes out along its own fly. */
const UPRIGHT = 0.05;
/** How far down the hoist (in headers) and out (in flies) the normal's slopes are taken. */
const DEPTH_STEP = 0.01;
const FLY_STEP = 0.005;
/** The steps a strip is laid out in, from the pole to the point. */
const STEPS = 4;
/** Over this much of its fly a strip leaves the pole straight across it. */
const ROOT = 0.25;
/** A strip this near to along its pole (a sine) has less of a face. */
const EDGE_ON = 0.3;
/** The shortest column the normal is taken over, in headers: where a Cut's top meets its bottom it has none of its own. */
const MIN_COLUMN = 0.02;

/** Where a silk's pole is, in the silk's frame, for its symbol. */
export interface SilkFigurePose {
    /** The way out across the pole, a unit vector ({@link silkFigureWay}). */
    way: ArrayLike<number>;
    /** How high the hoist's top is above the ground, m. */
    height: number;
    /** The way to the ground, a unit vector. */
    down: ArrayLike<number>;
    /** Where the performer's feet stand, how tall they are (m), and the way across their shoulders, a unit vector. */
    feet: ArrayLike<number>;
    tall: number;
    across: ArrayLike<number>;
}

/**
 * The level way out across a pole, away from the performer standing at
 * `feet`, into `out`; an upright pole's, its own fly's way. `header` is the
 * hoist's length, m.
 */
export function silkFigureWay(
    down: ArrayLike<number>,
    feet: ArrayLike<number>,
    header: number,
    out: number[] = [0, 0, 0],
): number[] {
    // the pole (0, 1, 0) × down
    out[0] = down[2];
    out[1] = 0;
    out[2] = -down[0];
    let l = Math.hypot(out[0], out[2]);
    if (l < UPRIGHT) {
        for (let k = 0; k < 3; k++)
            out[k] = (k === 0 ? 1 : 0) - down[0] * down[k];
        l = Math.hypot(out[0], out[1], out[2]) || 1;
    }
    const away = -(
        out[0] * feet[0] +
        out[1] * (feet[1] + header / 2) +
        out[2] * feet[2]
    );
    const k = (away < 0 ? -1 : 1) / l;
    for (let j = 0; j < 3; j++) out[j] *= k;
    return out;
}

/** How near to level (a sine) a pole's fan turns by its side. */
const LEVEL = 0.5;

/**
 * Which way a silk's strips are fanned about its pole, radians from the
 * hoist's top to its bottom. A level pole's turn the same way to the ground
 * on either side of the performer, so a pair of swing flags are each other's
 * mirror image; any other pole's turn one way.
 */
function fanOf({ way, down }: SilkFigurePose): number {
    const level = way[2] * down[0] - way[0] * down[2];
    return level > LEVEL ? -SILK_FIGURE.fan : SILK_FIGURE.fan;
}

type V3 = [number, number, number];
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (x: number, lo: number, hi: number) =>
    Math.min(Math.max(x, lo), hi);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (lo: number, hi: number, x: number) => {
    const t = clamp((x - lo) / (hi - lo), 0, 1);
    return t * t * (3 - 2 * t);
};
const unit = (x: number, y: number, z: number): V3 => {
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
};

/** How far `p` is out of the performer's body ({@link SILK_BODY}, head and all; below 0 inside it), and the way out. */
function clearOf(
    p: V3,
    { down, feet, tall: h, across: side }: SilkFigurePose,
): { clear: number; n: V3 } {
    const B = SILK_BODY;
    const up: V3 = [-down[0], -down[1], -down[2]];
    const fwd: V3 = [
        up[1] * side[2] - up[2] * side[1],
        up[2] * side[0] - up[0] * side[2],
        up[0] * side[1] - up[1] * side[0],
    ];
    const from: V3 = [p[0] - feet[0], p[1] - feet[1], p[2] - feet[2]];
    const past = (t: number): V3 => [
        from[0] - t * up[0],
        from[1] - t * up[1],
        from[2] - t * up[2],
    ];
    // of the column from the ground to the shoulders
    const tc = clamp(dot(from, up), 0, B.shoulders * h);
    const trunk = smooth(B.hips[0] * h, B.hips[1] * h, tc);
    const wide = mix(B.legs[0], B.trunk[0], trunk) * h;
    const deep = mix(B.legs[1], B.trunk[1], trunk) * h;
    const q = past(tc);
    const far = Math.hypot(...q);
    const size = Math.hypot(
        dot(q, side) / wide,
        dot(q, up) / deep,
        dot(q, fwd) / deep,
    );
    let clear = -deep;
    let n = fwd;
    if (far > 1e-6 && size > 1e-6) {
        n = [q[0] / far, q[1] / far, q[2] / far];
        clear = far * (1 - 1 / size);
    }
    // or of the head
    const m = past(B.head * h);
    const hx = Math.hypot(...m);
    if (hx - B.headSize * h < clear) {
        n = hx > 1e-6 ? [m[0] / hx, m[1] / hx, m[2] / hx] : up;
        clear = hx - B.headSize * h;
    }
    return { clear, n };
}

/**
 * Moves `p`, `out` m of cloth from the hoist and `down` m down one `header` m
 * long, out of the performer's body, the cloth by the pole less; then back
 * toward its place on the hoist, no farther from there or from either of the
 * hoist's corners than the cloth is long.
 */
function around(
    p: V3,
    out: number,
    down: number,
    header: number,
    pose: SilkFigurePose,
): void {
    const { clear, n } = clearOf(p, pose);
    if (clear >= 0) return;
    const by = clear * Math.min(out / SILK_BODY.fade, 1);
    for (let k = 0; k < 3; k++) p[k] -= by * n[k];
    const w: V3 = [p[0], p[1] + down, p[2]];
    const ww = dot(w, w);
    if (ww < 1e-12) return;
    let keep = 1;
    for (const corner of [0, -down, header - down]) {
        const a = w[1] * corner;
        keep = Math.min(keep, (-a + Math.sqrt(a * a + ww * out * out)) / ww);
    }
    p[0] = keep * w[0];
    p[1] = keep * w[1] - down;
    p[2] = keep * w[2];
}

/** Draws `p`, on the strip `down` m down the hoist, short and near its performer. */
function near(
    p: V3,
    down: number,
    fly: number,
    { down: d, feet }: SilkFigurePose,
): void {
    const F = SILK_FIGURE;
    const k = Math.min(1, F.fly / fly);
    p[0] *= k;
    p[1] = k * (p[1] + down) - down;
    p[2] *= k;
    const off = (x: number, y: number, z: number): V3 => {
        const q: V3 = [x - feet[0], y - feet[1], z - feet[2]];
        const t = dot(q, d);
        return [q[0] - t * d[0], q[1] - t * d[1], q[2] - t * d[2]];
    };
    const o = off(p[0], p[1], p[2]);
    const far = Math.hypot(...o);
    const reach = Math.max(F.reach, Math.hypot(...off(0, -down, 0), F.fly));
    if (far > reach)
        for (let j = 0; j < 3; j++) p[j] -= o[j] * (1 - reach / far);
}

/** One strip of the symbol, from the pole out to `u`. */
interface Strip {
    /** How far it goes, in flies. */
    run: V3;
    /** Which way it faces: across the pole (x, z). */
    side: [number, number];
    /** How much of its ripple it has, 0 to 1. */
    laid: number;
}

/**
 * The strip `depth` headers down, fanned about the pole: no farther from
 * either corner of the hoist than the cloth is long, ending at the ground.
 */
function strip(
    u: number,
    depth: number,
    { fly: W, header: H }: SilkSize,
    pose: SilkFigurePose,
): Strip {
    const { way, height, down } = pose;
    const F = SILK_FIGURE;
    const m = unit(way[0], way[1], way[2]);
    const dirs = Array.from({ length: STEPS }, (_, j) =>
        unit(m[0], m[1] * smooth(0, ROOT, ((j + 0.5) * u) / STEPS), m[2]),
    );
    const r: V3 = [0, 0, 0];
    for (const d of dirs)
        for (let k = 0; k < 3; k++) r[k] += (u / STEPS) * d[k];
    const along = Math.abs(r[1]) * W;
    const length2 = dot(r, r) * W * W;
    const dd = clamp(depth, 0, 1);
    const a = (r[1] < 0 ? dd : 1 - dd) * H * along;
    const full = u * W;
    const k =
        length2 > 1e-12
            ? Math.min(
                  (-a + Math.sqrt(a * a + length2 * full * full)) / length2,
                  1,
              )
            : 1;
    let h = height + depth * H * down[1];
    let live = 1;
    const run: V3 = [0, 0, 0];
    for (const d of dirs) {
        const step = (k * u) / STEPS;
        const dh = -W * step * dot(d, down);
        let t = 1;
        if (h + dh < F.ground)
            t = dh < 0 ? clamp((h - F.ground) / -dh, 0, 1) : 0;
        for (let j = 0; j < 3; j++) run[j] += live * t * step * d[j];
        h += dh;
        if (t < 1) live = 0;
    }
    const fan = fanOf(pose) * (depth - 0.5);
    const c = Math.cos(fan);
    const s = Math.sin(fan);
    const l = Math.max(Math.hypot(m[0], m[2]), EDGE_ON);
    const turn = (x: number, z: number): [number, number] => [
        c * x - s * z,
        s * x + c * z,
    ];
    const [x, z] = turn(run[0], run[2]);
    return {
        run: [x, run[1], z],
        side: turn(m[0] / l, m[2] / l),
        laid: k * clamp((h - F.ground) / F.groundFade, 0, 1),
    };
}

const EDGES = [0, 1, 0, 0];

/**
 * The symbol's point at (u, v), u from the pole (0) to the fly (1) and v from
 * the bottom (0) to the top (1), in the silk frame, and its unit normal (the
 * side the grid's winding faces). `phase` is its ripple's ({@link silkPhase}).
 */
export function silkFigurePoint(
    u: number,
    v: number,
    size: SilkSize,
    pose: SilkFigurePose,
    phase: number,
    pos: number[] | Float32Array,
    normal: number[] | Float32Array,
): void {
    const { fly: W, header: H } = size;
    silkEdges(u, size.cut, EDGES);
    const [top, bot, dTop, dBot] = EDGES;
    const depth = top + (1 - v) * (bot - top);
    const dDepth = dTop + (1 - v) * (dBot - dTop);
    const { run, side, laid } = strip(u, depth, size, pose);
    const below = strip(u, depth + DEPTH_STEP, size, pose);
    const on = strip(u + FLY_STEP, depth, size, pose);
    const face: V3 = [-side[1], 0, side[0]];
    const turned = (s: Strip, step: number): V3 => [
        (side[1] - s.side[1]) / step,
        0,
        (s.side[0] - side[0]) / step,
    ];
    const faceD = turned(below, DEPTH_STEP);
    const faceU = turned(on, FLY_STEP);
    // its ripple, less near the ground and none at the pole
    const rise =
        laid *
        (size.mirror < 0 ? -1 : 1) *
        SILK_WAVE.amplitude *
        SILK_FIGURE.ripple;
    const K = (2 * Math.PI) / SILK_WAVE.wavelength;
    const ue = (Math.PI / 2) * Math.min(1, 3 * u);
    const env = Math.sin(ue);
    const envSlope = u < 1 / 3 ? ((3 * Math.PI) / 2) * Math.cos(ue) : 0;
    const th = K * u * W + 1.5 * v - phase;
    const st = Math.sin(th);
    const ct = Math.cos(th);
    const z = rise * env * st;
    const dzu = rise * (envSlope * st + env * ct * K * W);
    const dzv = rise * env * ct * 1.5;
    const p: V3 = [0, 0, 0];
    const du: V3 = [0, 0, 0];
    const dv: V3 = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
        p[k] = W * run[k] + z * face[k] - (k === 1 ? depth * H : 0);
        const dd =
            (W * (below.run[k] - run[k])) / DEPTH_STEP +
            z * faceD[k] -
            (k === 1 ? H : 0);
        du[k] =
            (W * (on.run[k] - run[k])) / FLY_STEP +
            dDepth * dd +
            dzu * face[k] +
            z * faceU[k];
        dv[k] = -Math.max(bot - top, MIN_COLUMN) * dd + dzv * face[k];
    }
    around(p, u * W, clamp(depth, 0, 1) * H, H, pose);
    near(p, depth * H, W, pose);
    const n: V3 = [
        du[1] * dv[2] - du[2] * dv[1],
        du[2] * dv[0] - du[0] * dv[2],
        du[0] * dv[1] - du[1] * dv[0],
    ];
    const l = Math.hypot(...n);
    for (let k = 0; k < 3; k++) {
        pos[k] = p[k];
        normal[k] = l > 1e-8 ? n[k] / l : face[k];
    }
}

/** RGBA texels a symbol takes: the way out with the height, the way down with the ripple's phase, the feet with how tall they stand, and the way across them with the fan. */
export const SILK_FIGURE_TEXELS = 4;

/** Writes a symbol into `data` from float `o`, as the shader reads it. */
export function writeSilkFigure(
    data: Float32Array,
    o: number,
    pose: SilkFigurePose,
    phase: number,
): void {
    const { way, height, down, feet, tall, across } = pose;
    data[o + 3] = height;
    for (let k = 0; k < 3; k++) {
        data[o + k] = way[k];
        data[o + 4 + k] = down[k];
        data[o + 8 + k] = feet[k];
        data[o + 12 + k] = across[k];
    }
    data[o + 7] = phase;
    data[o + 11] = tall;
    data[o + 15] = fanOf(pose);
}

/**
 * The figures already in people's shows were baked with this arithmetic, so it
 * is written to round as that did: the fan comes from the texture and is
 * tested for 0, and `none`, always 0, stays in the ripple, both so the GPU's
 * compiler can't fold them into something a last bit different.
 *
 * The shader's copy of {@link silkFigurePoint}, for symbols laid out `perRow`
 * to a row of their texture: `silkFigurePoint(tex, silk, u, v, size, cut, pos,
 * normal)`. It goes after `SILK_SHEET_SHADER`.
 */
// eslint-disable-next-line max-lines-per-function -- one shader
export const silkFigureShader = (perRow: number): string => {
    const F = SILK_FIGURE;
    return /* glsl */ `
struct SilkFigure { vec3 hang; vec3 down; float height; vec4 body; vec3 side; float fan; };
vec3 silkFigureDir(float x, vec3 hang) {
  return normalize(vec3(hang.x, hang.y * smoothstep(0.0, ${f6(ROOT)}, x), hang.z));
}
float silkFigureClear(vec3 p, SilkFigure d, out vec3 n) {
  float h = d.body.w;
  vec3 up = -d.down;
  vec3 fwd = cross(up, d.side);
  float tc = clamp(dot(p - d.body.xyz, up), 0.0, ${f6(SILK_BODY.shoulders)} * h);
  float blend = smoothstep(${f6(SILK_BODY.hips[0])} * h, ${f6(SILK_BODY.hips[1])} * h, tc);
  float across = mix(${f6(SILK_BODY.legs[0])}, ${f6(SILK_BODY.trunk[0])}, blend) * h;
  float deep = mix(${f6(SILK_BODY.legs[1])}, ${f6(SILK_BODY.trunk[1])}, blend) * h;
  vec3 q = p - d.body.xyz - tc * up;
  float far = length(q);
  float size = length(vec3(dot(q, d.side) / across, dot(q, up) / deep, dot(q, fwd) / deep));
  float clear = -deep;
  if (far > 1e-6 && size > 1e-6) { n = q / far; clear = far * (1.0 - 1.0 / size); }
  else n = fwd;
  vec3 m = p - d.body.xyz - ${f6(SILK_BODY.head)} * h * up;
  float hx = length(m);
  float head = hx - ${f6(SILK_BODY.headSize)} * h;
  if (head < clear) { n = hx > 1e-6 ? m / hx : up; clear = head; }
  return clear;
}
vec3 silkFigureAround(vec3 p, float out_, float down, float H, SilkFigure d) {
  vec3 n;
  float inside = silkFigureClear(p, d, n);
  if (inside >= 0.0) return p;
  p -= inside * min(out_ / ${f6(SILK_BODY.fade)}, 1.0) * n;
  vec3 w = p + vec3(0.0, down, 0.0);
  float ww = dot(w, w);
  if (ww < 1e-12) return p;
  vec3 a = w.y * vec3(0.0, -down, H - down);
  vec3 k = (-a + sqrt(a * a + ww * out_ * out_)) / ww;
  return vec3(0.0, -down, 0.0) + min(1.0, min(k.x, min(k.y, k.z))) * w;
}
vec3 silkFigureNear(vec3 p, float down, float fly, SilkFigure d) {
  vec3 at = vec3(0.0, -down, 0.0);
  p = at + min(1.0, ${f6(F.fly)} / fly) * (p - at);
  vec3 q = p - d.body.xyz;
  vec3 o = q - dot(q, d.down) * d.down;
  float far = length(o);
  vec3 h = at - d.body.xyz;
  h -= dot(h, d.down) * d.down;
  float reach = max(${f6(F.reach)}, length(vec4(h, ${f6(F.fly)})));
  return far > reach ? p - o * (1.0 - reach / far) : p;
}
void silkFigureStrip(float u, float depth, float W, float H, SilkFigure d, out vec3 run, out vec2 side, out float laid) {
  const int STEPS = ${STEPS};
  const float GROUND = ${f6(F.ground)};
  vec3 dirs[STEPS];
  vec3 r = vec3(0.0);
  vec3 M = normalize(d.hang);
  for (int j = 0; j < STEPS; j++) dirs[j] = silkFigureDir((float(j) + 0.5) * u / float(STEPS), M);
  for (int j = 0; j < STEPS; j++) r += (u / float(STEPS)) * dirs[j];
  float along = abs(r.y) * W;
  float length2 = dot(r, r) * W * W;
  float dd = clamp(depth, 0.0, 1.0);
  float a = (r.y < 0.0 ? dd : 1.0 - dd) * H;
  float full = u * W;
  float k = length2 > 1e-12 ? min((-a * along + sqrt(a * a * along * along + length2 * full * full)) / length2, 1.0) : 1.0;
  float h = d.height + depth * H * d.down.y;
  float live = 1.0;
  run = vec3(0.0);
  for (int j = 0; j < STEPS; j++) {
    float step_ = k * u / float(STEPS);
    float dh = -W * step_ * dot(dirs[j], d.down);
    float t = h + dh < GROUND ? (dh < 0.0 ? clamp((h - GROUND) / -dh, 0.0, 1.0) : 0.0) : 1.0;
    run += live * t * step_ * dirs[j];
    h += dh;
    if (t < 1.0) live = 0.0;
  }
  laid = k * clamp((h - GROUND) / ${f6(F.groundFade)}, 0.0, 1.0);
  side = M.xz / max(length(M.xz), ${f6(EDGE_ON)});
  float fan = d.fan * (depth - 0.5);
  if (fan != 0.0) {
    mat2 turn = mat2(cos(fan), sin(fan), -sin(fan), cos(fan));
    run.xz = turn * run.xz;
    side = turn * side;
  }
}
void silkFigurePoint(highp sampler2D tex, int silk, float u, float v, vec3 size, float cut, out vec3 pos, out vec3 nrm) {
  const float A = ${f6(SILK_WAVE.amplitude)};
  const float RIPPLE = ${f6(F.ripple)};
  const float K = ${((2 * Math.PI) / SILK_WAVE.wavelength).toFixed(8)};
  const float DEPTH_STEP = ${f6(DEPTH_STEP)};
  const float FLY_STEP = ${f6(FLY_STEP)};
  const float PI_ = 3.14159265;
  ivec2 at = ivec2((silk % ${perRow}) * ${SILK_FIGURE_TEXELS}, silk / ${perRow});
  vec4 own = texelFetch(tex, at, 0);
  vec4 down = texelFetch(tex, at + ivec2(1, 0), 0);
  SilkFigure drive;
  drive.hang = own.xyz;
  drive.height = own.w;
  drive.down = down.xyz;
  drive.body = texelFetch(tex, at + ivec2(2, 0), 0);
  vec4 across = texelFetch(tex, at + ivec2(3, 0), 0);
  drive.side = across.xyz;
  drive.fan = across.w;
  float W = size.x, H = size.y;
  vec4 tb = silkEdges(u, cut);
  float depth = tb.x + (1.0 - v) * (tb.y - tb.x);
  float dDepth = tb.z + (1.0 - v) * (tb.w - tb.z);
  vec3 run, run2, run3;
  vec2 side, side2, side3;
  float m = size.z < 0.0 ? -1.0 : 1.0;
  float laid, laid2;
  silkFigureStrip(u, depth, W, H, drive, run, side, laid);
  silkFigureStrip(u, depth + DEPTH_STEP, W, H, drive, run2, side2, laid2);
  silkFigureStrip(u + FLY_STEP, depth, W, H, drive, run3, side3, laid2);
  vec3 face = vec3(-side.y, 0.0, side.x);
  vec3 faceD = vec3(side.y - side2.y, 0.0, side2.x - side.x) / DEPTH_STEP;
  vec3 faceU = vec3(side.y - side3.y, 0.0, side3.x - side.x) / FLY_STEP;
  float ue = min(1.0, 3.0 * u);
  float env = sin(0.5 * PI_ * ue);
  float envSlope = u < 1.0 / 3.0 ? 1.5 * PI_ * cos(0.5 * PI_ * ue) : 0.0;
  float th = K * u * W + 1.5 * v - down.w;
  float st = sin(th), ct = cos(th);
  float rise = laid * m * A;
  float none = clamp(-drive.body.w, 0.0, 1.0);
  float z = rise * (none + RIPPLE * env * st);
  float dzd = (rise * (RIPPLE * env * st) - z) / DEPTH_STEP;
  float dzu = rise * (RIPPLE * (envSlope * st + env * ct * K * W));
  float dzv = rise * (RIPPLE * env * ct * 1.5);
  pos = vec3(0.0, -depth * H, 0.0) + W * run + z * face;
  pos = silkFigureAround(pos, u * W, clamp(depth, 0.0, 1.0) * H, H, drive);
  pos = silkFigureNear(pos, depth * H, W, drive);
  vec3 dd = vec3(0.0, -H, 0.0) + W * (run2 - run) / DEPTH_STEP + z * faceD + dzd * face;
  vec3 du = W * (run3 - run) / FLY_STEP + dDepth * dd + dzu * face + z * faceU;
  vec3 dv = -max(tb.y - tb.x, ${f6(MIN_COLUMN)}) * dd + dzv * face;
  vec3 n = cross(du, dv);
  float l = length(n);
  nrm = l > 1e-8 ? n / l : face;
}
`;
};
