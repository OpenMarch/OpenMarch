/**
 * Small pieces some performers wear or hold, apart from their instruments: the
 * front ensemble's mallets and sticks while they play (`core/pit/handGear.ts`) and short
 * hair on a bare head (`core/marchers/hair.ts`). One instanced mesh per piece
 * for the whole band, skinned from the composer's bones like the
 * instruments, each instance riding its slot. A slot draws its piece only
 * while `show` says so; each instance can take its own color (hair) through
 * the composer's per-instance tone.
 */
import * as THREE from "three";
import { writeMatrix } from "@/view3d/render/instanced-marchers.js";
import {
    composedGeometry,
    composedSkinning,
    writeInstance,
    type Composer,
} from "@/view3d/render/composer";
import { STAND_Y } from "../performerData";

export class WornSet {
    readonly mesh: THREE.InstancedMesh;
    /** Slots in instance order this frame. */
    drawn: readonly number[] = [];

    /**
     * @param slots the slots that may wear it, in order
     * @param colors sRGB per slot of `slots`, for a material that reads the
     *   instance tone (`hairMaterial`); none leaves the piece's own colors
     */
    constructor(
        source: THREE.BufferGeometry,
        private readonly slots: readonly number[],
        material: THREE.Material,
        name: string,
        private readonly colors: readonly number[] | null = null,
    ) {
        this.mesh = new THREE.InstancedMesh(
            composedGeometry(source, slots.length),
            material,
            slots.length,
        );
        this.mesh.name = name;
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = false;
        this.mesh.count = 0;
    }

    /**
     * Places the piece on every placed slot that `show` marks (all of them
     * when null), packed, and points each instance at its slot when the
     * packing changed. `lift` raises each slot (m); null stands all on the ground.
     */
    writeFrame(
        xz: Float32Array,
        heading: Float32Array,
        placed: Uint8Array,
        scale: Float32Array,
        lift: Float32Array | null,
        show: Uint8Array | null,
    ): void {
        const list: number[] = [];
        const colorOf: number[] = [];
        this.slots.forEach((slot, n) => {
            if (!placed[slot] || (show && !show[slot])) return;
            list.push(slot);
            colorOf.push(n);
        });
        const changed =
            list.length !== this.drawn.length ||
            list.some((s, i) => s !== this.drawn[i]);
        const matrices = this.mesh.instanceMatrix.array as Float32Array;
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
            if (changed)
                writeInstance(
                    this.mesh,
                    i,
                    slot,
                    this.colors ? this.colors[colorOf[i]] : undefined,
                );
        });
        this.mesh.count = list.length;
        this.mesh.instanceMatrix.needsUpdate = true;
        this.drawn = list;
    }

    dispose(): void {
        // the geometry wraps the source's buffers; its own are the instance ones
        this.mesh.geometry.dispose();
        this.mesh.dispose();
    }
}

/** How rough hair is: a soft sheen, no mirror. */
const HAIR_ROUGHNESS = 0.8;

/**
 * Hair's material: matte, skinned from the composed bones, each instance in
 * its own color (written as its tone by `WornSet`).
 */
export function hairMaterial(composer: Composer): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        metalness: 0,
        roughness: HAIR_ROUGHNESS,
        // the shell is open at the hairline: its inside must not show through
        side: THREE.DoubleSide,
    });
    // composedSkinning chains onto this and declares vSkinTone, the instance's color
    material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            "#include <color_fragment>\n  diffuseColor.rgb = vSkinTone;",
        );
    };
    material.customProgramCacheKey = () => "hair";
    return composedSkinning(material, composer);
}
