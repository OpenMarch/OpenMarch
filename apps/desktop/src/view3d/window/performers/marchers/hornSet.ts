/**
 * The marchers' instruments, drawn apart from their bodies
 * (docs/3d/instruments.md §4): one group per look, since an instrument's
 * shape doesn't depend on the body type, and at high quality two meshes per
 * group, full detail near the camera and low detail beyond. Each frame packs
 * every placed slot into its mesh's instances by distance, with hysteresis
 * so an instrument at the boundary doesn't flicker between them.
 *
 * Every v4 body shares one skeleton, so one geometry serves all body types.
 * A slot whose Equipment cues change what it holds has an instance in the
 * group of each piece it holds (`heldLooks`), drawn only while it holds that
 * piece.
 */
import * as THREE from "three";
import { writeMatrix } from "@/view3d/render/instanced-marchers.js";
import { STAND_Y } from "../performerData";
import { composedGeometry, writeInstance } from "@/view3d/render/composer";
import { instrumentModel, type Detail } from "@/view3d/core/instruments";
import { hold as holdFor } from "@/view3d/core/instruments/holds";
import {
    uniformKey,
    type BodyType,
    type UniformLook,
} from "@/view3d/core/marchers/looks";
import type { LoadedBody } from "./marcherAssets";
import { poseArms } from "./armPose";
import { instrumentGeometry } from "./instrumentGeometry";
import { fullDetail } from "@/view3d/core/exportDetail";
import type { MarcherQuality, MarcherSlotLook } from "./marcherBodies";

/** Closer than this (m) an instrument switches to full detail... */
export const HORN_NEAR_M = 28;
/** ...and farther than this it switches back to low detail. */
export const HORN_FAR_M = 34;

/**
 * Whether a carrier at (`x`, `z`) draws at full detail, from its distance
 * to the camera at chest height and whether it did last frame (`was`): the
 * gap between {@link HORN_NEAR_M} and {@link HORN_FAR_M} keeps one that
 * stands at the edge from flickering between tiers.
 */
export function isNearCarrier(
    x: number,
    z: number,
    camera: readonly [number, number, number],
    was: boolean | undefined,
): boolean {
    // A Full-quality video export draws every instrument at full detail
    if (fullDetail()) return true;
    const d = Math.hypot(x - camera[0], camera[1] - 1.4, z - camera[2]);
    if (was === undefined) return d < (HORN_NEAR_M + HORN_FAR_M) / 2;
    return was ? d < HORN_FAR_M : d < HORN_NEAR_M;
}

/** The looks a slot's hands take (`MarcherSlotLook.held`), the first being its own. */
export function heldLooks(look: MarcherSlotLook): readonly UniformLook[] {
    return look.held && look.held.length > 0 ? look.held : [look.uniform];
}

interface Tier {
    mesh: THREE.InstancedMesh;
    /** Slots in instance order this frame. */
    slots: number[];
}

interface HornGroup {
    slots: number[];
    /** Per slot of the group: which of its held looks this group draws. */
    held: number[];
    /** Full detail first when there are two. */
    tiers: Tier[];
    /** Per slot of the group: whether it was near last frame. */
    near: Map<number, boolean>;
}

export class HornSet {
    readonly meshes: THREE.InstancedMesh[] = [];
    private readonly groups: HornGroup[] = [];
    constructor(
        bodies: ReadonlyMap<BodyType, LoadedBody>,
        looks: readonly MarcherSlotLook[],
        quality: MarcherQuality,
        private readonly material: THREE.Material,
    ) {
        const skeleton = bodies.values().next().value!.mesh.skeleton;
        const byLook = new Map<
            string,
            { look: UniformLook; slots: number[]; held: number[] }
        >();
        looks.forEach((l, i) =>
            heldLooks(l).forEach((u, k) => {
                if (!u.options.carry) return;
                const key = uniformKey(u);
                let g = byLook.get(key);
                if (!g) byLook.set(key, (g = { look: u, slots: [], held: [] }));
                g.slots.push(i);
                g.held.push(k);
            }),
        );
        const details: Detail[] =
            quality === "high" ? ["high", "low"] : ["low"];
        for (const { look, slots, held } of byLook.values()) {
            const carry = look.options.carry!;
            const h = holdFor(carry.family, look.options.hold);
            const pose = poseArms(skeleton, h);
            const tiers: Tier[] = [];
            for (const detail of details) {
                const model = instrumentModel(
                    carry.model,
                    detail,
                    carry.options ?? {},
                );
                if (model.pieces.length === 0) break; // mapped, not modeled yet
                const source = instrumentGeometry(
                    skeleton,
                    pose,
                    h,
                    model,
                    look.options.finish,
                    look.options.carryColor ?? undefined,
                );
                const mesh = new THREE.InstancedMesh(
                    composedGeometry(source, slots.length),
                    material,
                    slots.length,
                );
                mesh.name = `view3d-horn-${carry.model}-${detail}`;
                mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
                mesh.frustumCulled = false;
                mesh.castShadow = false;
                mesh.receiveShadow = false;
                mesh.count = 0;
                tiers.push({ mesh, slots: [] });
                this.meshes.push(mesh);
            }
            if (tiers.length > 0)
                this.groups.push({ slots, held, tiers, near: new Map() });
        }
    }

    /** Draw calls per frame: one per mesh. */
    get drawCalls(): number {
        return this.meshes.length;
    }

    /**
     * Places every placed slot's instrument in its tier's mesh, packed, and
     * points each instance at its slot when the packing changed. `camera`
     * null draws everything at full detail. `lift` raises each slot (m), as
     * onto a platform; null stands them all on the ground. `held` is which
     * of each slot's held looks it holds (`MarcherBodies.setHeld`); null
     * holds each slot's own.
     */
    writeFrame(
        xz: Float32Array,
        heading: Float32Array,
        placed: Uint8Array,
        scale: Float32Array,
        camera: [number, number, number] | null,
        lift: Float32Array | null = null,
        held: Uint8Array | null = null,
    ): void {
        for (const g of this.groups) {
            const lists: number[][] = g.tiers.map(() => []);
            for (let n = 0; n < g.slots.length; n++) {
                const slot = g.slots[n];
                if (!placed[slot] || (held?.[slot] ?? 0) !== g.held[n])
                    continue;
                let tier = 0;
                if (g.tiers.length > 1 && camera) {
                    const near = isNearCarrier(
                        xz[slot * 2],
                        xz[slot * 2 + 1],
                        camera,
                        g.near.get(slot),
                    );
                    g.near.set(slot, near);
                    tier = near ? 0 : 1;
                }
                lists[tier].push(slot);
            }
            g.tiers.forEach((t, k) => {
                const list = lists[k];
                const changed =
                    list.length !== t.slots.length ||
                    list.some((s, i) => s !== t.slots[i]);
                const matrices = t.mesh.instanceMatrix.array as Float32Array;
                list.forEach((slot, i) => {
                    writeMatrix(
                        matrices,
                        i,
                        xz[slot * 2],
                        xz[slot * 2 + 1],
                        heading[slot],
                        scale[slot],
                        STAND_Y + (lift?.[slot] ?? 0),
                    );
                    if (changed) writeInstance(t.mesh, i, slot);
                });
                t.mesh.count = list.length;
                t.mesh.instanceMatrix.needsUpdate = true;
                t.slots = list;
            });
        }
    }

    dispose(): void {
        for (const mesh of this.meshes) {
            // each mesh's buffers are its own: built here, shared with nothing,
            // so a plain dispose frees the per-vertex and per-instance ones alike
            mesh.geometry.dispose();
            mesh.dispose();
        }
        this.meshes.length = 0;
        this.groups.length = 0;
        void this.material;
    }
}
