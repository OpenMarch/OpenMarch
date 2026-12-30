// cspell:ignore skinbase
/**
 * The hands with fingers of the performers who handle guard equipment
 * (`core/marchers/hand.ts`): one instanced mesh for both hands of all of
 * them, riding their composed hand bones and bent in the vertex shader by
 * the shape the bake keeps in each bone's fourth row. Their bodies leave
 * their own mitts out ({@link withoutMitts}); everyone else's body, mesh and
 * shader are untouched.
 */
import * as THREE from "three";
import {
    COMPOSED_BONE_SHADER,
    composedSkinning,
    type Composer,
} from "@/view3d/render/composer";
import { HAND_GLSL, handMesh } from "@/view3d/core/marchers/hand";
import { handlesEquipment } from "./handGrip";
import { heldLooks } from "./hornSet";
import type { MarcherSlotLook } from "./marcherBodies";
import { WornSet } from "./wornSet";

/** The bodies' gloves part (`uniform-shader.js`). */
const GLOVES = 5;
const SLEEVES = 2;
/** The hand bones, right then left, and the way each hand's X runs. */
const HANDS = [
    ["DEF-handR", 1],
    ["DEF-handL", -1],
] as const;

/** Whether a slot's hands ever take a guard piece: it then has hands with fingers all show. */
export const hasFingers = (look: MarcherSlotLook): boolean =>
    heldLooks(look).some((u) => handlesEquipment(u.options.carry?.family));

/**
 * How far a hand's fingers close on anything but guard equipment (a horn,
 * sticks), which has no hand shapes in its rows: only a performer who swaps
 * one for the other shows it, as everyone else's hands are their body's own.
 */
export const PLAYING_CLOSE = 0.5;

/** Whether what slot look `look` holds, the `held`th of its looks, closes its hands so. */
export function playsWithHands(look: MarcherSlotLook, held: number): boolean {
    const family = heldLooks(look)[held]?.options.carry?.family;
    return family !== undefined && !handlesEquipment(family);
}

/**
 * `index` (or the source's own) less the triangles of the bodies' mitts:
 * those of the gloves' part carried wholly by a hand. The part's others
 * join the hand to the sleeve, and stay.
 */
export function withoutMitts(
    source: THREE.BufferGeometry,
    index: THREE.BufferAttribute,
    skeleton: THREE.Skeleton,
): THREE.BufferAttribute {
    const { _part, skinIndex, skinWeight } = source.attributes;
    const hands = HANDS.map(([name]) =>
        skeleton.bones.findIndex((b) => b.name === name),
    );
    const onHand = (i: number) => {
        if (Math.round(_part.getX(i)) !== GLOVES) return false;
        let share = 0;
        for (let k = 0; k < 4; k++)
            if (hands.includes(skinIndex.getComponent(i, k)))
                share += skinWeight.getComponent(i, k);
        return share > 0.5;
    };
    const keep: number[] = [];
    for (let t = 0; t < index.count; t += 3) {
        const tri = [0, 1, 2].map((k) => index.getX(t + k));
        if (!tri.every(onHand)) keep.push(...tri);
    }
    return new THREE.BufferAttribute(new Uint16Array(keep), 1);
}

/**
 * The bodies' parts with the gloves' part in the sleeve's color, for a body
 * without its mitts: what is left of that part runs up the forearm in
 * points, which would show as spikes of skin on the sleeve. The copy is the
 * caller's to free.
 */
export function sleevedWrists(
    source: THREE.BufferGeometry,
): THREE.BufferAttribute {
    const part = source.attributes._part;
    const own = Float32Array.from({ length: part.count }, (_, i) =>
        Math.round(part.getX(i)) === GLOVES ? SLEEVES : part.getX(i),
    );
    return new THREE.BufferAttribute(own, 1);
}

/** Both hands as one geometry, each vertex on its hand bone. */
export function handsGeometry(skeleton: THREE.Skeleton): THREE.BufferGeometry {
    const hand = handMesh();
    const count = hand.positions.length / 3;
    const g = new THREE.BufferGeometry();
    const twice = (a: number[]) => new Float32Array([...a, ...a]);
    g.setAttribute(
        "position",
        new THREE.BufferAttribute(twice(hand.positions), 3),
    );
    g.setAttribute("_bend", new THREE.BufferAttribute(twice(hand.bends), 4));
    g.setAttribute("_hinge", new THREE.BufferAttribute(twice(hand.hinges), 4));
    const skin = new Uint16Array(count * 2 * 4);
    const weight = new Float32Array(count * 2 * 4);
    HANDS.forEach(([name], h) => {
        const bone = skeleton.bones.findIndex((b) => b.name === name);
        for (let i = 0; i < count; i++) {
            skin[(h * count + i) * 4] = bone;
            weight[(h * count + i) * 4] = 1;
        }
    });
    g.setAttribute("skinIndex", new THREE.BufferAttribute(skin, 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
    // the mirror turns the left hand's faces inside out, so they wind the other way
    const mirrored: number[] = [];
    for (let t = 0; t < hand.indices.length; t += 3) {
        const [a, b, c] = hand.indices.slice(t, t + 3);
        mirrored.push(a + count, c + count, b + count);
    }
    g.setIndex([...hand.indices, ...mirrored]);
    return g;
}

/**
 * Patches a material from `composedSkinning` to bend the hands: each vertex
 * by the shape in its hand bone's fourth row, then from the bone's frame to
 * its place on the body at bind, where the skinning takes it from.
 */
function bendHands<M extends THREE.Material>(
    material: M,
    skeleton: THREE.Skeleton,
): M {
    const rest = HANDS.map(([name]) => {
        const i = skeleton.bones.findIndex((b) => b.name === name);
        return skeleton.boneInverses[i].clone().invert();
    });
    const left = skeleton.bones.findIndex((b) => b.name === HANDS[1][0]);
    const base = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
        base.call(material, shader, renderer);
        shader.uniforms.uHandRest = { value: rest };
        shader.uniforms.uHandLeft = { value: left };
        shader.vertexShader = shader.vertexShader
            .replace(
                COMPOSED_BONE_SHADER,
                `${COMPOSED_BONE_SHADER}
attribute vec4 _bend, _hinge;
attribute float aClose;
uniform mat4 uHandRest[2];
uniform int uHandLeft;
${HAND_GLSL}`,
            )
            .replace(
                "#include <begin_vertex>",
                /* glsl */ `
  // one bone a vertex, so bakeSkin is its matrix whole
  bool onLeft = int(skinIndex.x + 0.5) == uHandLeft;
  vec4 handShape = vec4(bakeSkin[0].w, bakeSkin[1].w, bakeSkin[2].w, bakeSkin[3].w - 1.0);
  handShape.x = max(handShape.x, aClose);
  vec3 bent = bendHand(position, _bend, _hinge, handShape, onLeft ? -1.0 : 1.0);
  vec3 transformed = ((onLeft ? uHandRest[1] : uHandRest[0]) * vec4(bent, 1.0)).xyz;`,
            );
    };
    material.customProgramCacheKey = () => key + "|hands";
    return material;
}

/** Closes the hands of the slots `playing` marks, among those `set` draws now. */
export function closeHands(set: WornSet, playing: Uint8Array): void {
    const close = set.mesh.geometry.attributes
        .aClose as THREE.InstancedBufferAttribute;
    set.drawn.forEach((slot, i) => {
        const now = playing[slot] ? PLAYING_CLOSE : 0;
        if (close.array[i] === now) return;
        close.array[i] = now;
        close.needsUpdate = true;
    });
}

/** The hands of every slot that {@link hasFingers}, in its gloves or its skin; null when none do. */
export function buildHands(
    skeleton: THREE.Skeleton,
    looks: readonly MarcherSlotLook[],
    composer: Composer,
): { set: WornSet; materials: THREE.Material[] } | null {
    const slots = looks.flatMap((l, i) => (hasFingers(l) ? [i] : []));
    if (slots.length === 0) return null;
    // as the bodies' own (`uniform-shader.js`), each in its instance's color
    const material = new THREE.MeshStandardMaterial({
        roughness: 0.78,
        metalness: 0,
        flatShading: true,
    });
    material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            "#include <color_fragment>\n  diffuseColor.rgb = vSkinTone;",
        );
    };
    material.customProgramCacheKey = () => "hands";
    const depth = new THREE.MeshDepthMaterial();
    const materials = [material, depth];
    for (const m of materials)
        bendHands(composedSkinning(m, composer), skeleton);
    const set = new WornSet(
        handsGeometry(skeleton),
        slots,
        material,
        "view3d-hands",
        slots.map((i) => {
            const { uniform, body } = looks[i];
            return uniform.options.gloves
                ? uniform.colors.gloves
                : body.skinTone;
        }),
    );
    set.mesh.customDepthMaterial = depth;
    set.mesh.castShadow = true;
    set.mesh.geometry.setAttribute(
        "aClose",
        new THREE.InstancedBufferAttribute(new Float32Array(slots.length), 1),
    );
    return { set, materials };
}
