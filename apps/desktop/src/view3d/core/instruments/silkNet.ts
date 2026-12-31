// cspell:words highp
/**
 * The surface of a silk (props-spec.md section 7): a smooth sheet through the ends of its springs
 * (`silkSprings.ts`), evaluated per vertex. Between its strips the cloth
 * that has no room folds, a small wave runs out along it, and whatever the
 * bend would put inside the performer goes around them.
 *
 * Also how a silk is laid out for the shader ({@link writeSilkNet}). The
 * shader (`silkNetShader`) mirrors {@link silkNetPoint} line for line;
 * `silkShaders.test.ts` runs the two on the same numbers. The silk frame, the
 * cuts and the artwork's place on the cloth are `silkSheet.ts`'s. Pure: no
 * three.js.
 */
import {
    SILK_BODY,
    SILK_WAVE,
    silkEdges,
    silkFloat as f6,
    type SilkSize,
} from "./silkSheet";
import { SILK_LIMBS, type SilkNet } from "./silkSprings";

/** The look of the cloth between the springs. First takes, tuned by eye. */
export const SILK_CLOTH = {
    /** The running wave's height, as a share of `SILK_WAVE.amplitude`: at rest, and in full air. */
    ripple: [0.12, 0.4],
    /** The air at which it is full, m/s. */
    rippleAir: 2.5,
    /** Folds down the hoist where the cloth has no room. */
    folds: 1.6,
    /** The deepest a fold may be, m. */
    foldMost: 0.07,
    /** How far each fold slants from the sleeve to the fly, radians. */
    foldSlant: 1.1,
    /** How far off the ground the cloth stays, m, and from how far above it starts to bend up from it. */
    ground: 0.022,
    groundSoft: 0.03,
} as const;

/** Texels an arm takes: its shoulder, elbow, wrist and hand (with how free of the pole it is), and the side of it the cloth is on. */
const ARM_TEXELS = 5;
/** RGBA texels a silk takes: its springs' ends, strip by strip, then the body, the way across it with the air, the way down with the wave, and the two arms. */
export const silkNetTexels = (net: SilkNet): number =>
    net.rows * net.segments + 3 + 2 * ARM_TEXELS;

/** The floats of the first arm's texels nothing else is in: the ground, its way down and how far along it. */
const GROUND_AT = [3, 7, 11, 19] as const;

/** How near `down` is to the way to the ground a silk's texels, from float `o` of `data`, were written with: their cosine. */
export function silkNetLean(
    data: ArrayLike<number>,
    o: number,
    net: SilkNet,
    down: ArrayLike<number>,
): number {
    const a = o + (net.rows * net.segments + 3) * 4;
    return (
        data[a + GROUND_AT[0]] * down[0] +
        data[a + GROUND_AT[1]] * down[1] +
        data[a + GROUND_AT[2]] * down[2]
    );
}

/** What a silk's surface needs besides its springs: the performer's body in the silk's frame, the air and the wave's phase. */
export interface SilkNetMore {
    /** Where the performer's body meets the ground, or would were it standing under them, and how tall they are (m; 0 for no body). */
    body: ArrayLike<number>;
    /** Shoulder to shoulder, a unit vector. */
    side: ArrayLike<number>;
    /** The way down the body, a unit vector. */
    down: ArrayLike<number>;
    /** The way to the ground, a unit vector, and a point on it; none when the body stands on its dot, upright. */
    ground?: { down: ArrayLike<number>; feet: ArrayLike<number> };
    /** The speed of the sleeve through the air, m/s. */
    air: number;
    wavePhase: number;
    /** Each arm's shoulder, elbow, wrist and hand (12 floats an arm), how free each hand is of the pole (below 0 for no arm), and the side of each the cloth is on. */
    arms: ArrayLike<number>;
    free: ArrayLike<number>;
    sides: ArrayLike<number>;
}

/** Writes a silk into `data` from float `o`: `ends` (3 floats a segment, strip by strip from the top, in the silk's frame) and the rest. */
export function writeSilkNet(
    data: Float32Array,
    o: number,
    net: SilkNet,
    ends: ArrayLike<number>,
    more: SilkNetMore,
): void {
    const n = net.rows * net.segments;
    for (let i = 0; i < n; i++) {
        data[o + i * 4] = ends[i * 3];
        data[o + i * 4 + 1] = ends[i * 3 + 1];
        data[o + i * 4 + 2] = ends[i * 3 + 2];
    }
    const b = o + n * 4;
    for (let k = 0; k < 4; k++) data[b + k] = more.body[k];
    for (let k = 0; k < 3; k++) {
        data[b + 4 + k] = more.side[k];
        data[b + 8 + k] = more.down[k];
    }
    const { down, feet } = more.ground ?? { down: more.down, feet: more.body };
    for (let k = 0; k < 3; k++) data[b + 12 + GROUND_AT[k]] = down[k];
    data[b + 12 + GROUND_AT[3]] =
        down[0] * feet[0] + down[1] * feet[1] + down[2] * feet[2];
    data[b + 7] = more.air;
    data[b + 11] = more.wavePhase;
    for (let arm = 0; arm < 2; arm++) {
        const a = b + 12 + arm * ARM_TEXELS * 4;
        for (let i = 0; i < 4; i++)
            for (let k = 0; k < 3; k++)
                data[a + i * 4 + k] = more.arms[arm * 12 + i * 3 + k];
        data[a + 15] = more.free[arm];
        for (let k = 0; k < 3; k++) data[a + 16 + k] = more.sides[arm * 3 + k];
    }
}

/** Cubic weights of the two points either side of `t` (0 to 1) and their neighbors, through all four. */
function cubic(t: number, out: number[]): void {
    const t2 = t * t;
    const t3 = t2 * t;
    out[0] = 0.5 * (-t + 2 * t2 - t3);
    out[1] = 0.5 * (2 - 5 * t2 + 3 * t3);
    out[2] = 0.5 * (t + 4 * t2 - 3 * t3);
    out[3] = 0.5 * (t3 - t2);
}

/**
 * Weights of points `i - 1` to `i + 2` of `n`, at `x` along them, into `out`,
 * and `i`: a smooth curve through the points, straight on past either end.
 */
function weights(x: number, n: number, out: number[]): number {
    const i = Math.min(Math.max(Math.floor(x), 0), n - 2);
    const t = x - i;
    if (t < 0 || t > 1) {
        out[0] = out[3] = 0;
        out[1] = 1 - t;
        out[2] = t;
        return i;
    }
    cubic(t, out);
    // past an end there is no point: one straight on from the last two
    if (i === 0) {
        out[1] += 2 * out[0];
        out[2] -= out[0];
        out[0] = 0;
    }
    if (i === n - 2) {
        out[2] += 2 * out[3];
        out[1] -= out[3];
        out[3] = 0;
    }
    return i;
}

const WU = [0, 0, 0, 0];
const WR = [0, 0, 0, 0];

/** The smooth sheet through the springs' ends at `u` of the fly and `depth` headers down, into `out`. */
function sheet(
    u: number,
    depth: number,
    header: number,
    data: ArrayLike<number>,
    o: number,
    net: SilkNet,
    out: number[],
): void {
    const { rows, segments } = net;
    const k = weights(u * segments, segments + 1, WU);
    const r = weights(depth * (rows - 1), rows, WR);
    out[0] = out[1] = out[2] = 0;
    for (let a = 0; a < 4; a++) {
        const wr = WR[a];
        if (wr === 0) continue;
        const row = r + a - 1;
        for (let b = 0; b < 4; b++) {
            const w = wr * WU[b];
            if (w === 0) continue;
            const col = k + b - 1;
            if (col === 0) {
                // the sleeve, on the pole
                out[1] -= (w * row * header) / (rows - 1);
                continue;
            }
            const at = o + (row * segments + col - 1) * 4;
            out[0] += w * data[at];
            out[1] += w * data[at + 1];
            out[2] += w * data[at + 2];
        }
    }
}

const TAU = Math.PI * 2;

/** How far off the sheet the cloth lies at `u`, `depth`: the folds where its strips have `room` for less of it than there is, and the wave. */
function offSheet(
    u: number,
    depth: number,
    fly: number,
    header: number,
    room: number,
    air: number,
    phase: number,
    mirror: number,
): number {
    const C = SILK_CLOTH;
    const spare = Math.max(1 - room, 0);
    const env = u * (2 - u);
    const deep = Math.min(
        ((2 * header) / (TAU * C.folds)) * (spare / Math.sqrt(spare + 0.04)),
        C.foldMost,
    );
    const fold = deep * Math.sin(TAU * C.folds * depth + C.foldSlant * u + 0.6);
    const lift = Math.min(air / C.rippleAir, 1);
    const wave =
        SILK_WAVE.amplitude *
        (C.ripple[0] + (C.ripple[1] - C.ripple[0]) * lift) *
        Math.sin((TAU / SILK_WAVE.wavelength) * u * fly - 1.5 * depth - phase);
    return mirror * env * (fold + wave);
}

/** How far along the cloth the slopes are taken: of the fly, and of the hoist. */
const SLOPE_U = 0.01;
const SLOPE_DEPTH = 0.02;

/** The performer of the silk being drawn. */
const BY = {
    down: [0, -1, 0],
    body: [0, 0, 0, 0],
    side: [1, 0, 0],
};
const EDGES = [0, 1, 0, 0];

/**
 * The silk's point at (u, v), u from the pole (0) to the fly (1) and v from
 * the bottom (0) to the top (1), in the silk frame, and its unit normal (the
 * side the grid's winding faces), from what {@link writeSilkNet} wrote at
 * float `o` of `data`.
 */
// eslint-disable-next-line max-lines-per-function -- line for line with the shader's copy
export function silkNetPoint(
    u: number,
    v: number,
    size: SilkSize,
    data: ArrayLike<number>,
    o: number,
    net: SilkNet,
    pos: number[] | Float32Array,
    normal: number[] | Float32Array,
): void {
    const { fly: W, header: H } = size;
    const m = size.mirror < 0 ? -1 : 1;
    const b = o + net.rows * net.segments * 4;
    const { body, side, down } = BY;
    for (let k = 0; k < 4; k++) body[k] = data[b + k];
    for (let k = 0; k < 3; k++) {
        side[k] = data[b + 4 + k];
        down[k] = data[b + 8 + k];
    }
    ARMS_AT.data = data;
    ARMS_AT.o = b + 12;
    const air = data[b + 7];
    const phase = data[b + 11];
    silkEdges(u, size.cut, EDGES);
    const [top, bot, dTop, dBot] = EDGES;
    const depth = top + (1 - v) * (bot - top);
    const dDepth = dTop + (1 - v) * (dBot - dTop);
    const p = [0, 0, 0];
    const pu = [0, 0, 0];
    const pd = [0, 0, 0];
    sheet(u, depth, H, data, o, net, p);
    sheet(u + SLOPE_U, depth, H, data, o, net, pu);
    sheet(u, depth + SLOPE_DEPTH, H, data, o, net, pd);
    // the sheet's own face (∂u × −∂depth), and how much room its strips have
    const ex = pu[0] - p[0];
    const ey = pu[1] - p[1];
    const ez = pu[2] - p[2];
    const fx = p[0] - pd[0];
    const fy = p[1] - pd[1];
    const fz = p[2] - pd[2];
    let nx = ey * fz - ez * fy;
    let ny = ez * fx - ex * fz;
    let nz = ex * fy - ey * fx;
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
    // closed up, it has no face: toward its own
    const firm = nl / (nl + 1e-6);
    nx = (firm * nx) / (nl || 1);
    ny = (firm * ny) / (nl || 1);
    nz = (firm * nz) / (nl || 1) + (1 - firm);
    const el = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1;
    // (what is across the fly's run: a strip slid along it takes no room)
    const fe = (fx * ex + fy * ey + fz * ez) / el;
    const room =
        Math.sqrt(Math.max(fx * fx + fy * fy + fz * fz - fe * fe, 0)) /
        (SLOPE_DEPTH * H);
    const z = offSheet(u, depth, W, H, room, air, phase, m);
    const zu = offSheet(u + SLOPE_U, depth, W, H, room, air, phase, m);
    const zd = offSheet(u, depth + SLOPE_DEPTH, W, H, room, air, phase, m);
    place(p, z, nx, ny, nz, u * W);
    place(pu, zu, nx, ny, nz, (u + SLOPE_U) * W);
    place(pd, zd, nx, ny, nz, u * W);
    for (let k = 0; k < 3; k++) pos[k] = p[k];
    // ∂P/∂u along the cut's own line, and ∂P/∂v
    const gx = (pd[0] - p[0]) / SLOPE_DEPTH;
    const gy = (pd[1] - p[1]) / SLOPE_DEPTH;
    const gz = (pd[2] - p[2]) / SLOPE_DEPTH;
    const ux = (pu[0] - p[0]) / SLOPE_U + dDepth * gx;
    const uy = (pu[1] - p[1]) / SLOPE_U + dDepth * gy;
    const uz = (pu[2] - p[2]) / SLOPE_U + dDepth * gz;
    const cx = -(uy * gz - uz * gy);
    const cy = -(uz * gx - ux * gz);
    const cz = -(ux * gy - uy * gx);
    const l = Math.sqrt(cx * cx + cy * cy + cz * cz);
    normal[0] = l > 1e-6 ? cx / l : nx;
    normal[1] = l > 1e-6 ? cy / l : ny;
    normal[2] = l > 1e-6 ? cz / l : nz;
}

/** The arms of the silk being drawn. */
const ARMS_AT: { data: ArrayLike<number>; o: number } = { data: [], o: 0 };
/** How much of the springs' own room round an arm the surface between them keeps, m. */
const ARM_SKIN = 0.008;

/** Takes `p` out of the arms, to the side of each the cloth is on, as much as `held`. */
function offArms(p: number[], h: number, held: number): void {
    const { data: d, o } = ARMS_AT;
    const L = SILK_LIMBS;
    for (let arm = 0; arm < 2; arm++) {
        const a = o + arm * ARM_TEXELS * 4;
        const free = d[a + 15];
        if (free < 0) continue;
        for (let limb = 0; limb < 3; limb++) {
            const r = (L.arm[limb] * h + ARM_SKIN) * (limb === 2 ? free : 1);
            const q = a + limb * 4;
            const bx = d[q + 4] - d[q];
            const by = d[q + 5] - d[q + 1];
            const bz = d[q + 6] - d[q + 2];
            let x = p[0] - d[q];
            let y = p[1] - d[q + 1];
            let z = p[2] - d[q + 2];
            const bb = bx * bx + by * by + bz * bz + 1e-9;
            const k = Math.min(Math.max((x * bx + y * by + z * bz) / bb, 0), 1);
            x -= k * bx;
            y -= k * by;
            z -= k * bz;
            const oo = x * x + y * y + z * z;
            if (oo > (r + L.past) * (r + L.past)) continue;
            // its side, square to the bone
            let nx = d[a + 16];
            let ny = d[a + 17];
            let nz = d[a + 18];
            const nb = (nx * bx + ny * by + nz * bz) / bb;
            nx -= nb * bx;
            ny -= nb * by;
            nz -= nb * bz;
            const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6;
            nx /= nl;
            ny /= nl;
            nz /= nl;
            const on = x * nx + y * ny + z * nz;
            const room = on * on - oo + r * r;
            if (room <= 0 || (on > 0 && oo >= r * r)) continue;
            const far = Math.min(Math.max((Math.sqrt(oo) - r) / L.past, 0), 1);
            const by2 =
                held *
                (on < 0 ? 1 - far * far * (3 - 2 * far) : 1) *
                (Math.sqrt(room) - on);
            p[0] += by2 * nx;
            p[1] += by2 * ny;
            p[2] += by2 * nz;
        }
    }
}

/** How far `p` is out of the performer's body (below 0 in it), and into `n` the way out of it there. */
function clear(p: number[], n: number[]): number {
    const B = SILK_BODY;
    const { body: b, down, side } = BY;
    const h = b[3];
    if (!(h > 0)) return 1e6;
    const up = [-down[0], -down[1], -down[2]];
    const fwd = [
        side[1] * up[2] - side[2] * up[1],
        side[2] * up[0] - side[0] * up[2],
        side[0] * up[1] - side[1] * up[0],
    ];
    const q = [p[0] - b[0], p[1] - b[1], p[2] - b[2]];
    const t = q[0] * up[0] + q[1] * up[1] + q[2] * up[2];
    const tc = Math.min(Math.max(t, 0), B.shoulders * h);
    const s = Math.min(
        Math.max((tc / h - B.hips[0]) / (B.hips[1] - B.hips[0]), 0),
        1,
    );
    const blend = s * s * (3 - 2 * s);
    const across = (B.legs[0] + (B.trunk[0] - B.legs[0]) * blend) * h;
    const deep = (B.legs[1] + (B.trunk[1] - B.legs[1]) * blend) * h;
    let x = 0;
    let z = 0;
    for (let k = 0; k < 3; k++) {
        n[k] = q[k] - tc * up[k];
        x += n[k] * side[k];
        z += n[k] * fwd[k];
    }
    const far = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
    const size = Math.sqrt(
        (x / across) ** 2 + ((t - tc) / deep) ** 2 + (z / deep) ** 2,
    );
    let out: number;
    if (far > 1e-6 && size > 1e-6) {
        for (let k = 0; k < 3; k++) n[k] /= far;
        out = far * (1 - 1 / size);
    } else {
        for (let k = 0; k < 3; k++) n[k] = fwd[k];
        out = -deep;
    }
    const th = Math.min(Math.max(t, SILK_LIMBS.neck * h), SILK_LIMBS.crown * h);
    const m = [0, 0, 0];
    for (let k = 0; k < 3; k++)
        m[k] = q[k] - th * up[k] + SILK_LIMBS.headBack * h * fwd[k];
    const hx = Math.sqrt(m[0] * m[0] + m[1] * m[1] + m[2] * m[2]);
    if (hx - SILK_LIMBS.headSize * h < out) {
        for (let k = 0; k < 3; k++) n[k] = hx > 1e-6 ? m[k] / hx : up[k];
        out = hx - SILK_LIMBS.headSize * h;
    }
    return out;
}

const CLEAR = [0, 0, 0];
/** The way to the ground of the silk being drawn. */
const GROUND = [0, 0, 0];

/** Moves `p`, `out` m from the pole, `z` m off the sheet along its face, and out of the performer's body. */
function place(
    p: number[],
    z: number,
    nx: number,
    ny: number,
    nz: number,
    out: number,
): void {
    p[0] += z * nx;
    p[1] += z * ny;
    p[2] += z * nz;
    const held = Math.min(out / SILK_BODY.fade, 1);
    const { body: b } = BY;
    const d = GROUND;
    if (b[3] > 0) offArms(p, b[3], held);
    const inside = clear(p, CLEAR);
    if (inside < 0) {
        for (let k = 0; k < 3; k++) p[k] -= inside * held * CLEAR[k];
        // out of the head can be into the shoulders
        const still = clear(p, CLEAR);
        if (still < 0)
            for (let k = 0; k < 3; k++) p[k] -= still * held * CLEAR[k];
    }
    if (!(b[3] > 0)) return;
    // above the ground its performer stands on, bending up from it
    const { data, o } = ARMS_AT;
    for (let k = 0; k < 3; k++) d[k] = data[o + GROUND_AT[k]];
    const high =
        data[o + GROUND_AT[3]] - p[0] * d[0] - p[1] * d[1] - p[2] * d[2];
    const { ground, groundSoft } = SILK_CLOTH;
    const over = high - ground - groundSoft;
    if (over >= 0) return;
    const up = groundSoft * Math.exp(over / groundSoft) - groundSoft - over;
    for (let k = 0; k < 3; k++) p[k] -= up * d[k];
}

/**
 * The shader's copy of {@link silkNetPoint}, for silks on `net` laid out
 * `perRow` to a row of their texture: `silkNetLoad(tex, silk)` then
 * `silkNetPoint(u, v, size, cut, pos, normal)`. It goes after
 * `SILK_SHEET_SHADER`.
 */
// eslint-disable-next-line max-lines-per-function -- one shader
export const silkNetShader = (net: SilkNet, perRow: number): string => {
    const { rows: R, segments: C } = net;
    const n = R * C;
    const S = SILK_CLOTH;
    return /* glsl */ `
vec3 silkEnds[${n}];
vec4 silkArms[${2 * ARM_TEXELS}];
struct SilkPerformer { vec4 body; vec3 side; vec3 down; };
SilkPerformer silkBody;
float silkAir, silkWavePhase;
void silkNetLoad(highp sampler2D tex, int silk) {
  ivec2 at = ivec2((silk % ${perRow}) * ${silkNetTexels(net)}, silk / ${perRow});
  for (int i = 0; i < ${n}; i++) silkEnds[i] = texelFetch(tex, at + ivec2(i, 0), 0).xyz;
  vec4 side = texelFetch(tex, at + ivec2(${n + 1}, 0), 0);
  vec4 down = texelFetch(tex, at + ivec2(${n + 2}, 0), 0);
  silkBody.body = texelFetch(tex, at + ivec2(${n}, 0), 0);
  silkBody.side = side.xyz;
  silkBody.down = down.xyz;
  silkAir = side.w;
  silkWavePhase = down.w;
  for (int i = 0; i < ${2 * ARM_TEXELS}; i++) silkArms[i] = texelFetch(tex, at + ivec2(${n + 3} + i, 0), 0);
}
vec3 silkOffArms(vec3 p, float h, float held) {
  vec3 radii = vec3(${SILK_LIMBS.arm.map(f6).join(", ")}) * h + ${f6(ARM_SKIN)};
  for (int arm = 0; arm < 2; arm++) {
    int a = arm * ${ARM_TEXELS};
    float free = silkArms[a + 3].w;
    if (free < 0.0) continue;
    for (int limb = 0; limb < 3; limb++) {
      float r = radii[limb] * (limb == 2 ? free : 1.0);
      vec3 q = silkArms[a + limb].xyz;
      vec3 b = silkArms[a + limb + 1].xyz - q;
      vec3 o = p - q;
      float bb = dot(b, b) + 1e-9;
      o -= clamp(dot(o, b) / bb, 0.0, 1.0) * b;
      float oo = dot(o, o);
      if (oo > (r + ${f6(SILK_LIMBS.past)}) * (r + ${f6(SILK_LIMBS.past)})) continue;
      vec3 n = silkArms[a + 4].xyz;
      n -= dot(n, b) / bb * b;
      n /= length(n) + 1e-6;
      float on = dot(o, n);
      float room = on * on - oo + r * r;
      if (room <= 0.0 || (on > 0.0 && oo >= r * r)) continue;
      float far = clamp((sqrt(oo) - r) / ${f6(SILK_LIMBS.past)}, 0.0, 1.0);
      p += held * (on < 0.0 ? 1.0 - far * far * (3.0 - 2.0 * far) : 1.0) * (sqrt(room) - on) * n;
    }
  }
  return p;
}
float silkNetClear(vec3 p, out vec3 n) {
  float h = silkBody.body.w;
  n = vec3(1.0, 0.0, 0.0);
  if (!(h > 0.0)) return 1e6;
  vec3 up = -silkBody.down, side = silkBody.side, fwd = cross(side, up);
  vec3 q = p - silkBody.body.xyz;
  float t = dot(q, up);
  float tc = clamp(t, 0.0, ${f6(SILK_BODY.shoulders)} * h);
  float s = clamp((tc / h - ${f6(SILK_BODY.hips[0])}) / ${f6(SILK_BODY.hips[1] - SILK_BODY.hips[0])}, 0.0, 1.0);
  float blend = s * s * (3.0 - 2.0 * s);
  float across = mix(${f6(SILK_BODY.legs[0])}, ${f6(SILK_BODY.trunk[0])}, blend) * h;
  float deep = mix(${f6(SILK_BODY.legs[1])}, ${f6(SILK_BODY.trunk[1])}, blend) * h;
  n = q - tc * up;
  float far = length(n);
  float size = length(vec3(dot(n, side) / across, (t - tc) / deep, dot(n, fwd) / deep));
  float clear;
  if (far > 1e-6 && size > 1e-6) { n /= far; clear = far * (1.0 - 1.0 / size); }
  else { n = fwd; clear = -deep; }
  vec3 m = q - clamp(t, ${f6(SILK_LIMBS.neck)} * h, ${f6(SILK_LIMBS.crown)} * h) * up + ${f6(SILK_LIMBS.headBack)} * h * fwd;
  float hx = length(m);
  float head = hx - ${f6(SILK_LIMBS.headSize)} * h;
  if (head < clear) { n = hx > 1e-6 ? m / hx : up; clear = head; }
  return clear;
}
int silkWeights(float x, int n, out vec4 w) {
  int i = clamp(int(floor(x)), 0, n - 2);
  float t = x - float(i);
  if (t < 0.0 || t > 1.0) { w = vec4(0.0, 1.0 - t, t, 0.0); return i; }
  float t2 = t * t, t3 = t2 * t;
  w = 0.5 * vec4(-t + 2.0 * t2 - t3, 2.0 - 5.0 * t2 + 3.0 * t3, t + 4.0 * t2 - 3.0 * t3, t3 - t2);
  if (i == 0) { w.y += 2.0 * w.x; w.z -= w.x; w.x = 0.0; }
  if (i == n - 2) { w.z += 2.0 * w.w; w.y -= w.w; w.w = 0.0; }
  return i;
}
vec3 silkSheet(float u, float depth, float H) {
  vec4 wu, wr;
  int k = silkWeights(u * ${f6(C)}, ${C + 1}, wu);
  int r = silkWeights(depth * ${f6(R - 1)}, ${R}, wr);
  vec3 p = vec3(0.0);
  for (int a = 0; a < 4; a++) {
    if (wr[a] == 0.0) continue;
    int row = r + a - 1;
    for (int b = 0; b < 4; b++) {
      float w = wr[a] * wu[b];
      if (w == 0.0) continue;
      int col = k + b - 1;
      if (col == 0) p.y -= w * float(row) * H / ${f6(R - 1)};
      else p += w * silkEnds[row * ${C} + col - 1];
    }
  }
  return p;
}
float silkOffSheet(float u, float depth, float W, float H, float room, float m) {
  float spare = max(1.0 - room, 0.0);
  float env = u * (2.0 - u);
  float deep = min(2.0 * H / ${f6(TAU * S.folds)} * (spare / sqrt(spare + 0.04)), ${f6(S.foldMost)});
  float fold = deep * sin(${f6(TAU * S.folds)} * depth + ${f6(S.foldSlant)} * u + 0.6);
  float lift = min(silkAir / ${f6(S.rippleAir)}, 1.0);
  float wave = ${f6(SILK_WAVE.amplitude)} * mix(${f6(S.ripple[0])}, ${f6(S.ripple[1])}, lift) * sin(${f6(TAU / SILK_WAVE.wavelength)} * u * W - 1.5 * depth - silkWavePhase);
  return m * env * (fold + wave);
}
vec3 silkOffBody(vec3 p, float far) {
  vec3 n;
  float held = min(far / ${f6(SILK_BODY.fade)}, 1.0);
  if (silkBody.body.w > 0.0) p = silkOffArms(p, silkBody.body.w, held);
  float inside = silkNetClear(p, n);
  if (inside < 0.0) {
    p -= inside * held * n;
    float still = silkNetClear(p, n);
    if (still < 0.0) p -= still * held * n;
  }
  if (!(silkBody.body.w > 0.0)) return p;
  vec3 down = vec3(silkArms[0].w, silkArms[1].w, silkArms[2].w);
  float over = silkArms[4].w - dot(p, down) - ${f6(S.ground + S.groundSoft)};
  if (over >= 0.0) return p;
  return p - (${f6(S.groundSoft)} * exp(over / ${f6(S.groundSoft)}) - ${f6(S.groundSoft)} - over) * down;
}
void silkNetPoint(float u, float v, vec3 size, float cut, out vec3 pos, out vec3 nrm) {
  const float DU = ${f6(SLOPE_U)}, DD = ${f6(SLOPE_DEPTH)};
  float W = size.x, H = size.y, m = size.z < 0.0 ? -1.0 : 1.0;
  vec4 edges = silkEdges(u, cut);
  float depth = edges.x + (1.0 - v) * (edges.y - edges.x);
  float dDepth = edges.z + (1.0 - v) * (edges.w - edges.z);
  vec3 p = silkSheet(u, depth, H), pu = silkSheet(u + DU, depth, H), pd = silkSheet(u, depth + DD, H);
  vec3 e = pu - p, g = p - pd;
  vec3 n = cross(e, g);
  float nl = length(n);
  float firm = nl / (nl + 1e-6);
  n = firm * n / (nl > 0.0 ? nl : 1.0) + vec3(0.0, 0.0, 1.0 - firm);
  float el = length(e);
  float ge = dot(g, e) / (el > 0.0 ? el : 1.0);
  float room = sqrt(max(dot(g, g) - ge * ge, 0.0)) / (DD * H);
  p += silkOffSheet(u, depth, W, H, room, m) * n;
  pu += silkOffSheet(u + DU, depth, W, H, room, m) * n;
  pd += silkOffSheet(u, depth + DD, W, H, room, m) * n;
  p = silkOffBody(p, u * W);
  pu = silkOffBody(pu, (u + DU) * W);
  pd = silkOffBody(pd, u * W);
  vec3 dd = (pd - p) / DD;
  vec3 du = (pu - p) / DU + dDepth * dd;
  vec3 c = -cross(du, dd);
  float l = length(c);
  pos = p;
  nrm = l > 1e-6 ? c / l : n;
}
`;
};
