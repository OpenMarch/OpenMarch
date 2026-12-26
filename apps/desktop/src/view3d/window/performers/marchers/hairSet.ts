// cspell:words XYZW glsl highp skinbase skinnormal beginnormal
/**
 * The hair of everyone who wears no hat (`core/marchers/hair`), drawn apart
 * from the bodies: one instanced mesh per detail for every head in the band,
 * whatever the style, so nineteen styles on 300 heads add one draw call near the
 * camera and one far from it. The styles lie in one small float texture, a
 * style after a style; an instance says which is its own, and the vertex
 * shader fetches its triangles there. A style with fewer triangles than the
 * longest folds the rest away.
 *
 * - What doesn't hang rides the head bone, skinned from the composer's
 *   texture like the instruments.
 * - What hangs (tails, braids, loose hair) lies along its strand's nodes, in a
 *   second small texture. Near the camera they are worked out from the show's
 *   last seconds (`strands.ts`), a function of the count alone; from
 *   {@link HAIR_STILL_M} away, on the low tier and on someone standing closed
 *   for a paused show, they hang still. Between the two the swing fades, so
 *   nothing jumps as the camera nears.
 */
import * as THREE from "three";
import { writeMatrix } from "@/view3d/render/instanced-marchers.js";
import {
    COMPOSED_BONE_SHADER,
    writeInstance,
    type Composer,
} from "@/view3d/render/composer";
import { fullDetail } from "@/view3d/core/exportDetail";
import {
    HAIR_STYLES,
    hairShape,
    wearsHair,
    type Hair,
    type HairDetail,
} from "@/view3d/core/marchers/hair";
import { HAIR_FLOATS } from "@/view3d/core/marchers/hair/mesh";
import {
    HAIR_PHYSICS,
    HairStrands,
    PLAIN_BACK,
    STRAND_NODES,
    STRAND_SEGMENTS,
    type Back,
    type HairReplay,
    type StrandSpec,
} from "@/view3d/core/marchers/hair/strands";
import { hash32, type BodyType } from "@/view3d/core/marchers/looks";
import { STAND_Y } from "../performerData";
import { isNearCarrier } from "./hornSet";
import type { MarcherQuality, MarcherSlotLook } from "./marcherBodies";
import type { LoadedBody } from "./marcherAssets";
import type { SilkHistory } from "./silkNets";
import type { SilkMotionFrame } from "./silkSet";

/** From how far hair swings less than wholly, and from how far it hangs still (m from the camera). */
export const HAIR_SWINGS_M = 36;
export const HAIR_STILL_M = 46;

/** How rough hair is: a soft sheen, no mirror. */
const HAIR_ROUGHNESS = 0.72;
/** A hair tie's color, linear. */
const TIE_COLOR = "vec3(0.008, 0.008, 0.01)";

/** Texels across the styles' texture, and strands to a row of theirs. */
const SHAPE_WIDTH = 2048;
const STRANDS_PER_ROW = 128;
const VERTEX_TEXELS = HAIR_FLOATS / 4;

const HEAD_BONE = "DEF-spine006";
const CHEST_BONE = "DEF-spine003";

/** The hair a look shows; null under a hat. Someone no hair was drawn for wears a dark crop. */
export function hairOf(look: MarcherSlotLook): Hair | null {
    if (!wearsHair(look.uniform)) return null;
    return (
        look.body.hair ?? {
            style: "crop",
            color: 0x2e211b,
            length: 1,
            volume: 1,
        }
    );
}

/** The slots whose hair has a part that hangs. */
export const hairSwingers = (looks: readonly MarcherSlotLook[]): number[] =>
    looks.flatMap((l, slot) => {
        const hair = hairOf(l);
        return hair && hairShape(hair.style, "high").strands.length > 0
            ? [slot]
            : [];
    });

/** The styles' triangles at one detail, end to end. */
interface Styles {
    texture: THREE.DataTexture;
    /** Each style's first vertex, by its place in `HAIR_STYLES`, and how many it has. */
    first: number[];
    count: number[];
}

/** Built once each: they depend on no show. */
const stylesAt = new Map<HairDetail, Styles>();

function stylesTexture(detail: HairDetail): Styles {
    let styles = stylesAt.get(detail);
    if (styles) return styles;
    const shapes = HAIR_STYLES.map((s) => hairShape(s, detail).data);
    const count = shapes.map((d) => d.length / HAIR_FLOATS);
    const first: number[] = [];
    let total = 0;
    for (const n of count) {
        first.push(total);
        total += n;
    }
    const rows = Math.ceil((total * VERTEX_TEXELS) / SHAPE_WIDTH);
    const data = new Float32Array(SHAPE_WIDTH * rows * 4);
    shapes.forEach((d, i) => data.set(d, first[i] * HAIR_FLOATS));
    const texture = new THREE.DataTexture(
        data,
        SHAPE_WIDTH,
        rows,
        THREE.RGBAFormat,
        THREE.FloatType,
    );
    texture.needsUpdate = true;
    styles = { texture, first, count };
    stylesAt.set(detail, styles);
    return styles;
}

/** Mirrors `strandPoint` (`strands.ts`) line for line. */
const HAIR_HEAD = /* glsl */ `
${COMPOSED_BONE_SHADER}
uniform highp sampler2D uHairStyles;
uniform highp sampler2D uHairStrands;
uniform int uHairHead;
attribute float aSlot;
attribute vec3 aSkin;
// the style's first vertex and how many it has, the first strand, the fullness
attribute vec4 aHair;
attribute vec3 aHairColor;
varying vec3 vHairColor;
vec3 strandNode(int strand, int k) {
  return texelFetch(uHairStrands, ivec2((strand % ${STRANDS_PER_ROW}) * ${STRAND_NODES} + k, strand / ${STRANDS_PER_ROW}), 0).xyz;
}
vec3 strandPoint(int strand, vec3 p) {
  float u = clamp(p.z, 0.0, 1.0) * ${STRAND_SEGMENTS.toFixed(1)};
  int i = min(int(floor(u)), ${STRAND_SEGMENTS - 1});
  float f = u - float(i);
  vec3 p1 = strandNode(strand, i), p2 = strandNode(strand, i + 1);
  vec3 p0 = i > 0 ? strandNode(strand, i - 1) : 2.0 * p1 - p2;
  vec3 p3 = i < ${STRAND_SEGMENTS - 1} ? strandNode(strand, i + 2) : 2.0 * p2 - p1;
  vec3 k1 = p2 - p0, k2 = 2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3, k3 = 3.0 * p1 - p0 - 3.0 * p2 + p3;
  vec3 c = p1 + 0.5 * f * (k1 + f * (k2 + f * k3));
  vec3 T = normalize(0.5 * (k1 + f * (2.0 * k2 + 3.0 * f * k3)));
  vec3 S = vec3(1.0 - T.x * T.x, -T.x * T.y, -T.x * T.z);
  S /= max(length(S), 0.15);
  return c + S * p.x + cross(T, S) * p.y;
}
`;

const HAIR_VERTEX = /* glsl */ `
  int hairAt = int(position.x + 0.5);
  vec3 hairPoint = vec3(0.0, 1.7, 0.0);
  vHairColor = aHairColor;
  if (hairAt < int(aHair.y + 0.5)) {
    int texel = (int(aHair.x + 0.5) + hairAt) * ${VERTEX_TEXELS};
    ivec2 at = ivec2(texel % ${SHAPE_WIDTH}, texel / ${SHAPE_WIDTH});
    vec4 place = texelFetch(uHairStyles, at, 0);
    vec4 grow = texelFetch(uHairStyles, at + ivec2(1, 0), 0);
    hairPoint = place.xyz + grow.xyz * (aHair.w - 1.0);
    if (place.w > -0.5) hairPoint = strandPoint(int(aHair.z + place.w + 0.5), hairPoint);
    vHairColor = grow.w < 0.0 ? ${TIE_COLOR}
      : grow.w < 2.0 ? aHairColor * grow.w
      : mix(aHairColor, aSkin, grow.w - 2.0);
  }
  transformed = (composedBone(int(aSlot + 0.5), uHairHead) * vec4(hairPoint, 1.0)).xyz;
`;

/** Hair's material: matte, flat-shaded from its faces as drawn, each instance in its own color. */
function hairMaterial(
    composer: Composer,
    head: number,
    styles: THREE.Texture,
    strands: THREE.Texture,
): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        metalness: 0,
        roughness: HAIR_ROUGHNESS,
        flatShading: true,
        // open at the hairline: its inside must not show through
        side: THREE.DoubleSide,
    });
    material.onBeforeCompile = (shader) => {
        composer.bindUniforms(shader.uniforms);
        shader.uniforms.uHairStyles = { value: styles };
        shader.uniforms.uHairStrands = { value: strands };
        shader.uniforms.uHairHead = { value: head };
        shader.vertexShader = shader.vertexShader
            .replace("#include <common>", `#include <common>\n${HAIR_HEAD}`)
            .replace("#include <skinning_vertex>", HAIR_VERTEX);
        shader.fragmentShader = shader.fragmentShader
            .replace(
                "#include <common>",
                "#include <common>\nvarying vec3 vHairColor;",
            )
            .replace(
                "#include <color_fragment>",
                "#include <color_fragment>\n  diffuseColor.rgb = vHairColor;",
            );
    };
    material.customProgramCacheKey = () => "view3d-hair";
    return material;
}

/**
 * How far `body`'s back reaches at each of `PLAIN_BACK`'s heights: the skin of
 * its own mesh at bind, cut at that height within a hand's breadth of the spine.
 */
export function backOf(body: LoadedBody): Back {
    const { y } = PLAIN_BACK;
    const g = body.mesh.geometry;
    const p = g.getAttribute("position");
    const part = g.getAttribute("_part");
    if (!part) return PLAIN_BACK;
    const deepest = y.map(() => 0);
    const n = g.index ? g.index.count : p.count;
    const at = (i: number) => (g.index ? g.index.getX(i) : i);
    for (let i = 0; i < n; i++) {
        // each edge of each triangle of the torso and the neck
        const a = at(i);
        const b = at(i % 3 === 2 ? i - 2 : i + 1);
        if (Math.round(part.getX(a)) > 1) continue;
        const low = p.getY(a);
        const rise = p.getY(b) - low;
        for (let k = 0; k < y.length; k++) {
            const t = (y[k] - low) / rise;
            if (!(t >= 0 && t <= 1)) continue;
            const x = p.getX(a) + t * (p.getX(b) - p.getX(a));
            const z = p.getZ(a) + t * (p.getZ(b) - p.getZ(a));
            if (Math.abs(x) < 0.05) deepest[k] = Math.max(deepest[k], -z);
        }
    }
    return {
        y,
        reach: deepest.map((d, k) => (d > 0 ? d : PLAIN_BACK.reach[k])),
    };
}

interface Wearer {
    slot: number;
    hair: Hair;
    skin: number;
    /** Its style's place in `HAIR_STYLES`. */
    style: number;
    /** Its first strand in the strands' texture. */
    strand: number;
    strands: readonly StrandSpec[];
    replay: HairReplay | null;
    /** What was taken in of its past (`SilkHistory.key`, `changes`). */
    key: number;
    seen: number;
    /** How much of its swing it shows: 0 hanging still, as the texture has it. */
    swing: number;
    near: boolean | undefined;
}

interface Tier {
    mesh: THREE.InstancedMesh;
    styles: Styles;
    wearers: number[];
}

/** The moment the strands are at. */
interface Moment {
    seconds: number;
    count: number;
    history: SilkHistory | null;
    closed: boolean;
}

export class HairSet {
    readonly meshes: THREE.InstancedMesh[] = [];
    readonly materials: THREE.Material[] = [];
    readonly physics = new HairStrands();
    private readonly wearers: Wearer[] = [];
    private readonly tiers: Tier[] = [];
    /** Every strand's nodes, on the head at bind. */
    readonly nodes: Float32Array;
    private readonly texture: THREE.DataTexture;
    private readonly wanted: number[];
    private moment: Moment | null = null;
    private readonly bones = new Float32Array(32);
    private readonly motion = new Float64Array(3);
    private readonly solved = new Float64Array(STRAND_NODES * 3 * 2);

    constructor(
        looks: readonly MarcherSlotLook[],
        private readonly composer: Composer,
        quality: MarcherQuality,
        bodies: ReadonlyMap<BodyType, LoadedBody>,
    ) {
        const { boneNames } = composer.bake;
        const head = boneNames.indexOf(HEAD_BONE);
        this.wanted = [head, boneNames.indexOf(CHEST_BONE)];
        const details: HairDetail[] =
            quality === "low" ? ["block"] : ["high", "low"];
        const backs = new Map<BodyType, Back>();
        const hung = new Map<string, StrandSpec[]>();
        let strand = 0;
        looks.forEach((l, slot) => {
            const hair = hairOf(l);
            if (!hair || head < 0) return;
            const { strands } = hairShape(hair.style, details[0]);
            const type = l.body.bodyType;
            let back = backs.get(type);
            if (!back) {
                const body = bodies.get(type);
                backs.set(type, (back = body ? backOf(body) : PLAIN_BACK));
            }
            const key = `${hair.style}|${hair.length}|${hair.volume}|${type}`;
            let own = hung.get(key);
            if (!own)
                hung.set(
                    key,
                    (own =
                        strands.length === 0
                            ? []
                            : this.physics.hung(
                                  strands,
                                  back,
                                  hair.length,
                                  hair.volume,
                              )),
                );
            this.wearers.push({
                slot,
                hair,
                skin: l.body.skinTone,
                style: HAIR_STYLES.indexOf(hair.style),
                strand,
                strands: own,
                replay:
                    own.length > 0 && quality === "high"
                        ? this.physics.replay(own, back)
                        : null,
                key: NaN,
                seen: 0,
                swing: 0,
                near: undefined,
            });
            strand += own.length;
        });
        const rows = Math.max(1, Math.ceil(strand / STRANDS_PER_ROW));
        this.nodes = new Float32Array(
            STRANDS_PER_ROW * STRAND_NODES * rows * 4,
        );
        this.texture = new THREE.DataTexture(
            this.nodes,
            STRANDS_PER_ROW * STRAND_NODES,
            rows,
            THREE.RGBAFormat,
            THREE.FloatType,
        );
        for (const w of this.wearers) this.writeNodes(w, 0);
        this.texture.needsUpdate = true;
        if (this.wearers.length === 0) return;
        for (const detail of details) this.addTier(detail, head);
    }

    private addTier(detail: HairDetail, head: number): void {
        const n = this.wearers.length;
        const styles = stylesTexture(detail);
        const longest = Math.max(
            ...this.wearers.map((w) => styles.count[w.style]),
        );
        const g = new THREE.BufferGeometry();
        // which vertex it is: the rest is fetched by it
        const which = new Float32Array(longest * 3);
        for (let i = 0; i < longest; i++) which[i * 3] = i;
        g.setAttribute("position", new THREE.BufferAttribute(which, 3));
        for (const [name, size] of [
            ["aSlot", 1],
            ["aSkin", 3],
            ["aHair", 4],
            ["aHairColor", 3],
        ] as const)
            g.setAttribute(
                name,
                new THREE.InstancedBufferAttribute(
                    new Float32Array(n * size),
                    size,
                ),
            );
        const material = hairMaterial(
            this.composer,
            head,
            styles.texture,
            this.texture,
        );
        const mesh = new THREE.InstancedMesh(g, material, n);
        mesh.name = `view3d-hair-${detail}`;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.count = 0;
        this.materials.push(material);
        this.meshes.push(mesh);
        this.tiers.push({ mesh, styles, wearers: [] });
    }

    get drawCalls(): number {
        return this.tiers.filter((t) => t.mesh.count > 0).length;
    }

    /** The slots whose hair hangs and swings. */
    get slots(): number[] {
        return this.wearers.filter((w) => w.replay).map((w) => w.slot);
    }

    /** Slot `slot`'s hair and where its strands' nodes are in {@link nodes} (4 floats each), for whoever measures it. */
    worn(slot: number): { hair: Hair; at: number; strands: number } | null {
        const w = this.wearers.find((x) => x.slot === slot);
        return w
            ? {
                  hair: w.hair,
                  at: this.nodeAt(w.strand),
                  strands: w.strands.length,
              }
            : null;
    }

    private nodeAt(strand: number): number {
        return strand * STRAND_NODES * 4;
    }

    /** Writes `w`'s nodes: hanging still, or `swing` of the way to where they were {@link solved}. */
    private writeNodes(w: Wearer, swing: number): void {
        w.swing = swing;
        w.strands.forEach((s, k) =>
            s.hang!.forEach((p, i) => {
                const o = this.nodeAt(w.strand + k) + i * 4;
                const from = (k * STRAND_NODES + i) * 3;
                for (let a = 0; a < 3; a++)
                    this.nodes[o + a] =
                        swing === 0
                            ? p[a]
                            : p[a] + swing * (this.solved[from + a] - p[a]);
            }),
        );
    }

    /** Works out `w`'s strands at `now`, from the show before it. */
    private solve(
        w: Wearer,
        now: Moment,
        heading: ArrayLike<number>,
        scale: number,
    ): void {
        const { slot } = w;
        const { history } = now;
        const r = w.replay!;
        const key = history?.key?.(slot) ?? 0;
        if (key !== w.key) {
            HairStrands.forget(r);
            w.key = key;
        }
        // by slot, so a line's replays don't all start in one frame
        const stagger = hash32(slot) % HAIR_PHYSICS.stay;
        const changes = history?.changes?.(slot) ?? 0;
        if (changes !== w.seen) {
            HairStrands.forgetFrom(
                r,
                history?.changedFrom?.(slot, w.seen) ?? -Infinity,
                stagger,
            );
            w.seen = changes;
        }
        const { bones, motion, composer, wanted } = this;
        this.physics.solve(
            now.seconds,
            stagger,
            (t, out, o) => {
                const c = history?.countAt(t) ?? now.count;
                composer.bonesInto(
                    slot,
                    c,
                    wanted,
                    bones,
                    history?.hornAt?.(slot, c),
                    history?.feetAt?.(slot, c),
                );
                motion[0] = heading[slot];
                motion[1] = motion[2] = 0;
                history?.motionAt(slot, c, motion);
                const cos = Math.cos(motion[0]);
                const sin = Math.sin(motion[0]);
                for (let b = 0; b < 2; b++)
                    for (let k = 0; k < 4; k++) {
                        const m = b * 16 + k * 4;
                        const at = o + b * 12 + k * 3;
                        out[at] = cos * bones[m] + sin * bones[m + 2];
                        out[at + 1] = bones[m + 1];
                        out[at + 2] = -sin * bones[m] + cos * bones[m + 2];
                    }
                out[o + 24] = motion[1] / scale;
                out[o + 25] = motion[2] / scale;
            },
            r,
            this.solved,
        );
    }

    /**
     * Places everyone's hair, near or far, and swings what hangs. `motion` is
     * the show's moment and its past, with the slots' channels set for `count`;
     * without it the show stands still and only the camera moved. The rest is
     * `MarcherBodies.writeFrame`'s.
     */
    writeFrame(
        xz: Float32Array,
        heading: Float32Array,
        placed: Uint8Array,
        scale: Float32Array,
        camera: readonly [number, number, number] | null,
        lift: Float32Array | null,
        motion: SilkMotionFrame | null,
        count: number,
    ): void {
        if (this.tiers.length === 0) return;
        if (motion) {
            const history = motion.history ?? null;
            if (history !== this.moment?.history)
                for (const w of this.wearers) {
                    if (w.replay) HairStrands.forget(w.replay);
                    w.seen = 0;
                }
            this.moment = {
                seconds: motion.seconds,
                count,
                history,
                closed: motion.closed ?? false,
            };
        }
        const lists: number[][] = this.tiers.map(() => []);
        let swung = false;
        this.wearers.forEach((w, i) => {
            const { slot } = w;
            if (!placed[slot]) return;
            const x = xz[slot * 2];
            const z = xz[slot * 2 + 1];
            let tier = 0;
            if (this.tiers.length > 1 && camera) {
                w.near = isNearCarrier(x, z, camera, w.near);
                tier = w.near ? 0 : 1;
            }
            lists[tier].push(i);
            if (!w.replay) return;
            const now = this.moment;
            const swing = !now || now.closed ? 0 : swingAt(x, z, camera);
            if (swing > 0) this.solve(w, now!, heading, scale[slot] || 1);
            else if (w.swing === 0) return;
            this.writeNodes(w, swing);
            swung = true;
        });
        if (swung) this.texture.needsUpdate = true;
        this.tiers.forEach((t, k) =>
            this.place(t, lists[k], xz, heading, scale, lift),
        );
    }

    private place(
        t: Tier,
        list: number[],
        xz: Float32Array,
        heading: Float32Array,
        scale: Float32Array,
        lift: Float32Array | null,
    ): void {
        const { mesh, styles } = t;
        const changed =
            list.length !== t.wearers.length ||
            list.some((w, i) => w !== t.wearers[i]);
        const matrices = mesh.instanceMatrix.array as Float32Array;
        const hair = mesh.geometry.getAttribute("aHair");
        const color = mesh.geometry.getAttribute("aHairColor");
        list.forEach((index, i) => {
            const w = this.wearers[index];
            const { slot } = w;
            writeMatrix(
                matrices,
                i,
                xz[slot * 2],
                xz[slot * 2 + 1],
                heading[slot],
                scale[slot],
                STAND_Y + (lift?.[slot] ?? 0),
            );
            if (!changed) return;
            writeInstance(mesh, i, slot, w.skin);
            hair.setXYZW(
                i,
                styles.first[w.style],
                styles.count[w.style],
                w.strand,
                w.hair.volume,
            );
            const c = lin.setHex(w.hair.color);
            color.setXYZ(i, c.r, c.g, c.b);
        });
        if (changed) hair.needsUpdate = color.needsUpdate = true;
        mesh.count = list.length;
        mesh.instanceMatrix.needsUpdate = true;
        t.wearers = list;
    }

    dispose(): void {
        for (const mesh of this.meshes) {
            mesh.geometry.dispose();
            mesh.dispose();
        }
        for (const m of this.materials) m.dispose();
        this.texture.dispose();
        this.meshes.length = this.tiers.length = 0;
    }
}

const lin = new THREE.Color();

/** How much of its swing hair at (`x`, `z`) shows to `camera`: 1 near it, 0 far. */
function swingAt(
    x: number,
    z: number,
    camera: readonly [number, number, number] | null,
): number {
    // A Full-quality video export swings every head
    if (!camera || fullDetail()) return 1;
    const d = Math.hypot(x - camera[0], camera[1] - 1.4, z - camera[2]);
    const t = Math.min(
        Math.max((HAIR_STILL_M - d) / (HAIR_STILL_M - HAIR_SWINGS_M), 0),
        1,
    );
    return t * t * (3 - 2 * t);
}
