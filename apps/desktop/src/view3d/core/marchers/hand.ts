// cspell:words glsl metacarpal
/**
 * A hand with fingers for the performers who handle guard equipment: a
 * low-poly palm, four fingers and a thumb, in the hand bone's own frame
 * (meters: +Y the fingers, +Z the thumb's side, the palm toward -X on the
 * right hand), straight as a flat blade hand. The bodies' own hands are
 * mitts with no fingers.
 *
 * The hand bends in the vertex shader ({@link HAND_GLSL}) by its
 * {@link HandShape}, which the bake keeps with the hand bone
 * (`bakeFormat.ts`). {@link bendHand} is the same in TypeScript, for the
 * tests (`handShader.test.ts` runs both). Pure: no three.js.
 */
import type { Vec3 } from "../instruments/mesh";

/**
 * How a hand is shaped:
 *
 * - `close`: 0 a flat blade hand, {@link BLOCK} wrapped square round a
 *   rifle's stock, 1 closed on a pole;
 * - `roll`: turned about its fingers' line from the hand bone, radians, the
 *   thumb's side toward the back of the hand for a positive turn;
 * - `tilt`: turned about its palm's normal at the wrist, radians, away from
 *   the thumb's side for a negative turn;
 * - `lift`: how far the knuckles stand back from the bone's line, meters,
 *   so a piece on that line lies in the palm and not through it.
 */
export type HandShape = readonly [
    close: number,
    roll: number,
    tilt: number,
    lift: number,
];
/** A flat hand in line with the forearm: what a hand off its piece is. */
export const BLADE_HAND: HandShape = [0, 0, 0, 0];
/** The `close` whose fingers go square round a rifle's stock. */
export const BLOCK = 0.7;

/** Half the palm's thickness at the knuckles, and where along the hand they are, meters. */
export const PALM_HALF = 0.011;
const KNUCKLES = 0.072;
/** Where the thumb leaves the palm. */
const THUMB_ROOT: Vec3 = [-0.004, 0.022, 0.026];
/** How much of the knuckles' lift the thumb's root takes. */
const THUMB_LIFT = 0.3;
const RAD = Math.PI / 180;
/** How far the knuckles, and the two joints past them, bend on a pole. */
const FINGER_FLEX: Vec3 = [30 * RAD, 88 * RAD, 30 * RAD];

/** The thumb at a `close`: the way it leaves the palm, the way it curls, and how far its two joints bend. */
interface ThumbKey {
    along: Vec3;
    curl: Vec3;
    flex: [number, number];
}
/** The thumb of a blade hand (beside the first finger), on a stock (up its side), and on a pole (over the fingertips). */
const THUMB: readonly [ThumbKey, ThumbKey, ThumbKey] = [
    { along: [-0.05, 0.965, 0.26], curl: [-1, 0, 0], flex: [0.05, 0.1] },
    {
        along: [-0.609, 0.665, 0.431],
        curl: [-0.548, -0.258, -0.373],
        flex: [45 * RAD, 5 * RAD],
    },
    {
        along: [-0.476, 0.774, 0.417],
        curl: [-0.046, 0.45, -0.889],
        flex: [30 * RAD, 45 * RAD],
    },
];

const PALM_PART = 0;
const FINGER = 1;
const THUMB_PART = 2;

/** A vertex's bend: how much of each of its digit's three joints it turns with, and its digit's kind. */
type Bend = [number, number, number, number];
/** Its digit's joints: how far along the straight digit each is, and how far from its center line they hinge. */
type Hinge = [number, number, number, number];

/** A hand as triangles: each vertex with its place on the straight hand, its bend and its hinges. */
export interface HandMesh {
    positions: number[];
    bends: number[];
    hinges: number[];
    indices: number[];
}

interface Ring {
    y: number;
    x?: number;
    z?: number;
    /** Half its thickness (X) and half its width (Z). */
    half: [number, number];
    turns?: [number, number, number];
}
/** Points round a ring. */
const AROUND = 6;
const NO_HINGE: Hinge = [0, 0, 0, 0];

/** Joins `rings` into a closed tube, its ends capped. */
function tube(out: HandMesh, rings: Ring[], kind: number, hinge: Hinge): void {
    const first = out.positions.length / 3;
    const put = (p: Vec3, turns: [number, number, number]) => {
        out.positions.push(...p);
        out.bends.push(...turns, kind);
        out.hinges.push(...hinge);
    };
    const still: [number, number, number] = [0, 0, 0];
    for (const { y, x = 0, z = 0, half, turns = still } of rings)
        for (let i = 0; i < AROUND; i++) {
            // a flat top and bottom, the edges at the sides
            const a = (i / AROUND) * 2 * Math.PI;
            put(
                [
                    x + (half[0] * Math.sin(a)) / Math.sin(Math.PI / 3),
                    y,
                    z + half[1] * Math.cos(a),
                ],
                turns,
            );
        }
    const at = (ring: number, i: number) =>
        first + ring * AROUND + (i % AROUND);
    const last = rings.length - 1;
    for (let r = 0; r < last; r++)
        for (let i = 0; i < AROUND; i++)
            out.indices.push(
                ...[at(r, i), at(r + 1, i), at(r, i + 1)],
                ...[at(r, i + 1), at(r + 1, i), at(r + 1, i + 1)],
            );
    for (let i = 1; i < AROUND - 1; i++) {
        out.indices.push(at(0, 0), at(0, i), at(0, i + 1));
        out.indices.push(at(last, 0), at(last, i + 1), at(last, i));
    }
}

/** Each finger from the first to the little one: its place across the palm, its knuckle, its three bones' lengths and its half width. */
const FINGERS: readonly {
    z: number;
    knuckle: number;
    bones: Vec3;
    half: number;
}[] = [
    { z: 0.0275, knuckle: 0.072, bones: [0.036, 0.022, 0.018], half: 0.0094 },
    { z: 0.009, knuckle: 0.076, bones: [0.039, 0.025, 0.019], half: 0.0096 },
    { z: -0.0095, knuckle: 0.073, bones: [0.037, 0.023, 0.018], half: 0.0094 },
    { z: -0.027, knuckle: 0.066, bones: [0.031, 0.018, 0.016], half: 0.0085 },
];
/** The thumb's bones. */
const THUMB_BONES: Vec3 = [0.034, 0.029, 0.023];
/** Fingers hinge nearer the palm's side, so a bent joint keeps its thickness at the back. */
const HINGE_X = -0.003;

/** The right hand's mesh, flat; the left's is its mirror (`bendHand`'s `side`). */
export function handMesh(): HandMesh {
    const out: HandMesh = {
        positions: [],
        bends: [],
        hinges: [],
        indices: [],
    };
    tube(
        out,
        [
            { y: -0.016, half: [0.014, 0.017] },
            { y: 0.006, half: [0.021, 0.025] },
            { y: 0.034, half: [0.0185, 0.034], z: 0.001 },
            { y: 0.066, half: [0.0125, 0.038] },
            { y: 0.079, half: [0.0085, 0.034] },
        ],
        PALM_PART,
        NO_HINGE,
    );
    for (const { z, knuckle, bones, half } of FINGERS) {
        const [a, b] = [knuckle + bones[0], knuckle + bones[0] + bones[1]];
        const thick = half * 0.95;
        tube(
            out,
            [
                { y: knuckle - 0.014, z, half: [thick * 0.8, half * 0.9] },
                { y: knuckle, z, half: [thick, half], turns: [0.5, 0, 0] },
                { y: a, z, half: [thick * 0.94, half], turns: [1, 0.5, 0] },
                {
                    y: b,
                    z,
                    half: [thick * 0.86, half * 0.94],
                    turns: [1, 1, 0.5],
                },
                {
                    y: b + bones[2] * 0.7,
                    z,
                    half: [thick * 0.76, half * 0.86],
                    turns: [1, 1, 1],
                },
                {
                    y: b + bones[2],
                    z,
                    half: [thick * 0.38, half * 0.46],
                    turns: [1, 1, 1],
                },
            ],
            FINGER,
            [knuckle, a, b, HINGE_X],
        );
    }
    const [m, p, d] = THUMB_BONES;
    tube(
        out,
        [
            { y: -0.012, half: [0.011, 0.012] },
            { y: m * 0.45, half: [0.0145, 0.0135] },
            { y: m, half: [0.0112, 0.0108], turns: [0, 0.5, 0] },
            { y: m + p, half: [0.0098, 0.0104], turns: [0, 1, 0.5] },
            { y: m + p + d * 0.7, half: [0.0078, 0.0094], turns: [0, 1, 1] },
            { y: m + p + d, half: [0.004, 0.005], turns: [0, 1, 1] },
        ],
        THUMB_PART,
        [0, m, m + p, HINGE_X],
    );
    return out;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
    mix(a[0], b[0], t),
    mix(a[1], b[1], t),
    mix(a[2], b[2], t),
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
    const l = Math.sqrt(dot(a, a));
    return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * Where vertex `p` of {@link handMesh}, with its `bend` and `hinge`, is on
 * a hand shaped `shape`, in the hand bone's frame. `side` is 1 for the
 * right hand and -1 for the left.
 */
export function bendHand(
    p: Vec3,
    bend: Bend,
    hinge: Hinge,
    [close, roll, tilt, lift]: HandShape,
    side: 1 | -1,
): Vec3 {
    const c = clamp01(close);
    // how far to a stock, and from there to a pole
    const u = clamp01(c / BLOCK),
        v = clamp01((c - BLOCK) / (1 - BLOCK));
    const kind = bend[3];
    let [x, y, z] = p;
    let raised = lift * clamp01(y / KNUCKLES);
    if (kind > 0.5) {
        const thumb = kind > 1.5;
        const flex: Vec3 = thumb
            ? [
                  0,
                  mix(
                      mix(THUMB[0].flex[0], THUMB[1].flex[0], u),
                      THUMB[2].flex[0],
                      v,
                  ),
                  mix(
                      mix(THUMB[0].flex[1], THUMB[1].flex[1], u),
                      THUMB[2].flex[1],
                      v,
                  ),
              ]
            : [FINGER_FLEX[0] * v, FINGER_FLEX[1] * u, FINGER_FLEX[2] * c];
        // the last joint first, so each turns all that is past it
        for (let k = 2; k >= 0; k--) {
            const a = flex[k] * bend[k];
            const [dx, dy] = [x - hinge[3], y - hinge[k]];
            x = hinge[3] + dx * Math.cos(a) - dy * Math.sin(a);
            y = hinge[k] + dx * Math.sin(a) + dy * Math.cos(a);
        }
        raised = lift;
        if (thumb) {
            const Y = unit(
                mix3(
                    mix3(THUMB[0].along, THUMB[1].along, u),
                    THUMB[2].along,
                    v,
                ),
            );
            const curl = mix3(
                mix3(THUMB[0].curl, THUMB[1].curl, u),
                THUMB[2].curl,
                v,
            );
            const on = dot(curl, Y);
            const X = unit([
                on * Y[0] - curl[0],
                on * Y[1] - curl[1],
                on * Y[2] - curl[2],
            ]);
            const Z: Vec3 = [
                X[1] * Y[2] - X[2] * Y[1],
                X[2] * Y[0] - X[0] * Y[2],
                X[0] * Y[1] - X[1] * Y[0],
            ];
            [x, y, z] = [0, 1, 2].map(
                (k) => THUMB_ROOT[k] + X[k] * x + Y[k] * y + Z[k] * z,
            );
            raised = lift * THUMB_LIFT;
        }
    }
    x += raised;
    [y, z] = [
        y * Math.cos(tilt) - z * Math.sin(tilt),
        y * Math.sin(tilt) + z * Math.cos(tilt),
    ];
    [x, z] = [
        x * Math.cos(roll) + z * Math.sin(roll),
        z * Math.cos(roll) - x * Math.sin(roll),
    ];
    return [x * side, y, z];
}

const f = (x: number) => x.toFixed(6);
const vec = (...v: number[]) => `vec${v.length}(${v.map(f).join(", ")})`;
const keyed = (get: (k: ThumbKey) => number[]) =>
    `mix(mix(${vec(...get(THUMB[0]))}, ${vec(...get(THUMB[1]))}, u), ${vec(...get(THUMB[2]))}, v)`;

/** {@link bendHand} in GLSL, from the same numbers. */
export const HAND_GLSL = /* glsl */ `
vec3 bendHand(vec3 p, vec4 bend, vec4 hinge, vec4 shape, float side) {
  float c = clamp(shape.x, 0.0, 1.0);
  float u = clamp(c / ${f(BLOCK)}, 0.0, 1.0), v = clamp((c - ${f(BLOCK)}) / ${f(1 - BLOCK)}, 0.0, 1.0);
  float raised = shape.w * clamp(p.y / ${f(KNUCKLES)}, 0.0, 1.0);
  if (bend.w > 0.5) {
    bool thumb = bend.w > 1.5;
    vec3 flex = thumb ? vec3(0.0, ${keyed((k) => k.flex)}) : ${vec(...FINGER_FLEX)} * vec3(v, u, c);
    for (int k = 2; k >= 0; k--) {
      float a = flex[k] * bend[k], s = sin(a), t = cos(a);
      vec2 d = p.xy - vec2(hinge.w, hinge[k]);
      p.xy = vec2(hinge.w, hinge[k]) + vec2(d.x * t - d.y * s, d.x * s + d.y * t);
    }
    raised = shape.w;
    if (thumb) {
      vec3 Y = normalize(${keyed((k) => k.along)});
      vec3 curl = ${keyed((k) => k.curl)};
      vec3 X = normalize(dot(curl, Y) * Y - curl);
      p = ${vec(...THUMB_ROOT)} + mat3(X, Y, cross(X, Y)) * p;
      raised = shape.w * ${f(THUMB_LIFT)};
    }
  }
  p.x += raised;
  float s = sin(shape.z), t = cos(shape.z);
  p.yz = vec2(p.y * t - p.z * s, p.y * s + p.z * t);
  s = sin(shape.y); t = cos(shape.y);
  p.xz = vec2(p.x * t + p.z * s, p.z * t - p.x * s);
  return vec3(p.x * side, p.yz);
}
`;
