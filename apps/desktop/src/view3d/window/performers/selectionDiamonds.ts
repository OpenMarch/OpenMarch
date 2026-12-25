/**
 * The diamond over each selected performer's head while the show is paused,
 * beside the ring at their feet (which anyone standing in front hides).
 *
 * One instanced mesh for the selection, unlit so it reads the same in every
 * lighting, its facets shaded in the vertex colors, inside the same light and dark line
 * as the performers' outline. It stands still: a paused
 * 3D View draws no frames (`drawPolicy.ts`), and a spinning marker would keep
 * the whole scene drawing.
 */
import {
    BufferGeometry,
    Color,
    DynamicDrawUsage,
    Float32BufferAttribute,
    InstancedMesh,
    MeshBasicMaterial,
    Vector2,
} from "three";
import {
    DARK_SHARE,
    LINE_DARK,
    LINE_LIGHT,
    LINE_WIDTH_GLSL,
} from "./selectionLine";
import { RING_Y, type PerformerSlots } from "./performerData";

/** From the ground to the diamond's lower tip, over a hat and its plume (m, height class 1.00). */
export const DIAMOND_BASE_M = 2.3;
/** Tip to tip, and half its width (m). */
export const DIAMOND_HEIGHT_M = 0.6;
const DIAMOND_RADIUS_M = 0.17;
const DIAMOND_SIDES = 6;
/** Never shorter than this on screen, in CSS px, so a few show from the press box. */
const DIAMOND_MIN_PX = 22;
/** Up to this many keep that size; more shrink, down to their real size, or a band's would hide it. */
const DIAMOND_FEW = 8;

/** The least height on screen of each of `count` diamonds (CSS px). */
export const diamondMinPx = (count: number): number =>
    count <= DIAMOND_FEW
        ? DIAMOND_MIN_PX
        : DIAMOND_MIN_PX * Math.sqrt(DIAMOND_FEW / count);

/** From the diamond's middle to its faces, the same for each: what the line's shells grow from. */
const DIAMOND_INNER_M = (() => {
    const across = DIAMOND_RADIUS_M * Math.cos(Math.PI / DIAMOND_SIDES);
    const up = DIAMOND_HEIGHT_M / 2;
    return (across * up) / Math.hypot(across, up);
})();

/**
 * The diamond, its lower tip at the origin: flat facets, light above and dark
 * below, each side a little different so the edges show. Then its line, two
 * larger shells turned inside out, so only what shows past the diamond draws.
 * `aLine` is how much of the line's width each vertex is pushed out.
 */
export function diamondGeometry(accent: Color): BufferGeometry {
    const position: number[] = [];
    const color: number[] = [];
    const line: number[] = [];
    const mid = DIAMOND_HEIGHT_M / 2;
    const rim = (i: number) => {
        const a = (i / DIAMOND_SIDES) * Math.PI * 2;
        return [
            Math.sin(a) * DIAMOND_RADIUS_M,
            mid,
            Math.cos(a) * DIAMOND_RADIUS_M,
        ];
    };
    const top = [0, DIAMOND_HEIGHT_M, 0];
    const tip = [0, 0, 0];
    const facet = (
        corners: number[][],
        rgb: readonly number[],
        pushed: number,
    ) => {
        for (const corner of corners) {
            position.push(...corner);
            color.push(...rgb);
            line.push(pushed);
        }
    };
    for (let i = 0; i < DIAMOND_SIDES; i++) {
        const side = 0.14 * (i % 2);
        const [a, b] = [rim(i), rim(i + 1)];
        const shaded = (by: number) => accent.toArray().map((c) => c * by);
        facet([a, b, top], shaded(1 - side), 0);
        facet([b, a, tip], shaded(0.62 - side), 0);
        for (const [rgb, pushed] of [
            [LINE_LIGHT, 1 - DARK_SHARE],
            [LINE_DARK, 1],
        ] as const) {
            facet([b, a, top], rgb, pushed);
            facet([a, b, tip], rgb, pushed);
        }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(position, 3));
    g.setAttribute("color", new Float32BufferAttribute(color, 3));
    g.setAttribute("aLine", new Float32BufferAttribute(line, 1));
    return g;
}

/** Writes each selected, placed performer's diamond, packed from 0; returns how many. */
export function writeDiamondMatrices(
    slots: PerformerSlots,
    selected: ReadonlySet<number>,
    xz: Float32Array,
    placed: Uint8Array,
    scales: ArrayLike<number>,
    lift: Float32Array,
    matrices: Float32Array,
): number {
    if (selected.size === 0) return 0;
    let count = 0;
    for (let i = 0; i < slots.ids.length; i++) {
        if (!placed[i] || !selected.has(slots.ids[i])) continue;
        const o = count * 16;
        matrices.fill(0, o, o + 16);
        matrices[o] = matrices[o + 5] = matrices[o + 10] = matrices[o + 15] = 1;
        matrices[o + 12] = xz[i * 2];
        matrices[o + 13] = RING_Y + lift[i] + DIAMOND_BASE_M * scales[i];
        matrices[o + 14] = xz[i * 2 + 1];
        count++;
    }
    return count;
}

export class SelectionDiamonds {
    readonly mesh: InstancedMesh;
    private readonly material: MeshBasicMaterial;
    private readonly minPx = { value: DIAMOND_MIN_PX };

    constructor(capacity: number, accent: string) {
        const viewportHeight = { value: 1 };
        this.material = new MeshBasicMaterial({
            vertexColors: true,
            fog: false,
        });
        this.material.onBeforeCompile = (shader) => {
            shader.uniforms.uViewportHeight = viewportHeight;
            shader.uniforms.uMinPx = this.minPx;
            // grows from its lower tip, so it never sinks into the head
            shader.vertexShader =
                `uniform float uViewportHeight, uMinPx;\nattribute float aLine;\n${LINE_WIDTH_GLSL}` +
                shader.vertexShader.replace(
                    "#include <begin_vertex>",
                    /* glsl */ `
  float tipW = (projectionMatrix * modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).w;
  float pxPerM = projectionMatrix[1][1] * uViewportHeight * 0.5 / max(tipW, 0.01);
  float grow = max(1.0, uMinPx / (${DIAMOND_HEIGHT_M.toFixed(3)} * pxPerM));
  // every face is as far from the middle, so scaling about it moves them all out alike
  float outM = aLine * selectionLineWidth(pxPerM, 1.0) / pxPerM;
  vec3 middle = vec3(0.0, ${(DIAMOND_HEIGHT_M / 2).toFixed(3)}, 0.0);
  vec3 transformed = grow * middle + (position - middle) * (grow + outM / ${DIAMOND_INNER_M.toFixed(4)});`,
                );
        };
        this.material.customProgramCacheKey = () => "selection-diamond";
        this.mesh = new InstancedMesh(
            diamondGeometry(new Color(accent)),
            this.material,
            capacity,
        );
        this.mesh.name = "view3d-selection-diamonds";
        this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = false;
        const size = new Vector2();
        this.mesh.onBeforeRender = (renderer) => {
            viewportHeight.value = renderer.getSize(size).y;
        };
        this.show(0);
    }

    /** Draws the first `count` diamonds written into the mesh's matrices. */
    show(count: number): void {
        if (count > 0) this.mesh.instanceMatrix.needsUpdate = true;
        this.minPx.value = diamondMinPx(count);
        this.mesh.count = count;
        this.mesh.visible = count > 0;
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        this.material.dispose();
        this.mesh.dispose();
    }
}
