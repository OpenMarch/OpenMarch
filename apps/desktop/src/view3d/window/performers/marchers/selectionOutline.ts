/**
 * The outline round each selected performer: a line of even width round the
 * shape they make on screen, with everything they wear and carry, from any
 * side.
 *
 * 1. The selected performers alone are drawn into a mask: who covers each
 *    pixel, and how far away they are. Every mesh keeps its own buffers and
 *    pose; the performers not selected are dropped in the vertex shader.
 * 2. A rectangle over them draws the line on every pixel near a performer's
 *    shape but outside it. It writes that performer's depth, so whoever
 *    stands in front still covers the line.
 *
 * The line is light with a dark edge: whatever color the uniform and the
 * ground behind it are, one of the two stands out.
 *
 * With nobody selected it is hidden and costs nothing.
 */
// cspell:ignore highp tonemapping
import * as THREE from "three";
import {
    DARK_SHARE,
    LINE_DARK,
    LINE_LIGHT,
    LINE_MAX_PX,
    LINE_WIDTH_GLSL,
} from "../selectionLine";

/** How far in front of the performer the line is depth tested (m), so the turf doesn't cut it at the feet. */
const LINE_AHEAD_M = 0.3;
/** Reach of a performer with a flag or a tuba from their chest (m), for the rectangle. */
const REACH_M = 3.2;
const CHEST_M = 1.3;

/** Texels per row of the marks, one texel per slot. */
const MARKS_PER_ROW = 1024;

/** Meshes whose geometry points each instance at its slot (`aSlot`), and a material that poses them. */
export interface OutlinedMeshes {
    meshes: readonly THREE.InstancedMesh[];
    /** The outline's own, disposed with it: posed and cut out like the meshes' material. */
    material: THREE.Material;
}

/** Makes `material` draw only the marked slots, writing (who, distance). */
function toMask(
    material: THREE.Material,
    marks: { value: THREE.Texture },
): THREE.Material {
    const base = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.side = THREE.DoubleSide;
    material.alphaToCoverage = false;
    material.onBeforeCompile = (shader, renderer) => {
        base.call(material, shader, renderer);
        shader.uniforms.uMarks = marks;
        shader.vertexShader = shader.vertexShader.replace(
            "void main() {",
            /* glsl */ `
uniform sampler2D uMarks;
varying float vWho;
void main() {
  int markSlot = int(aSlot + 0.5);
  // half floats hold whole numbers up to 2048
  vWho = float(markSlot % 2000 + 1);
  if (texelFetch(uMarks, ivec2(markSlot % ${MARKS_PER_ROW}, markSlot / ${MARKS_PER_ROW}), 0).r < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }`,
        );
        const f = shader.fragmentShader;
        const end = f.lastIndexOf("}");
        shader.fragmentShader =
            "varying float vWho;\n" +
            f.slice(0, end) +
            "  gl_FragColor = vec4(floor(vWho + 0.5), 1.0 / gl_FragCoord.w, 0.0, 1.0);\n}";
    };
    material.customProgramCacheKey = () => key + "|selection-mask";
    return material;
}

/** Steps from a pixel to its farthest sample. */
const STEPS = 6;

const LINE_VERTEX = /* glsl */ `
uniform vec4 uRect;
void main() { gl_Position = vec4(mix(uRect.xy, uRect.zw, position.xy), 0.0, 1.0); }
`;

const LINE_FRAGMENT = /* glsl */ `
uniform highp sampler2D uMask;
uniform vec2 uDepth;
uniform float uPixelRatio, uPxPerM;
uniform vec3 uLight, uDark;
#include <common>
${LINE_WIDTH_GLSL}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(uMask, 0) - 1;
  vec2 own = texelFetch(uMask, at, 0).rg;
  float stride = max(1.0, uPixelRatio * ${LINE_MAX_PX.toFixed(1)} / ${STEPS.toFixed(1)});
  float best = 1e9, bestAway = 0.0, bestWidth = 1.0;
  for (int y = -${STEPS}; y <= ${STEPS}; y++)
    for (int x = -${STEPS}; x <= ${STEPS}; x++) {
      if (x * x + y * y > ${STEPS * STEPS + 1}) continue;
      vec2 step = vec2(x, y) * stride;
      vec2 hit = texelFetch(uMask, clamp(at + ivec2(step), ivec2(0), last), 0).rg;
      if (hit.r < 0.5 || hit.r == own.r) continue;
      // over another outlined performer: only the one in front draws their line
      if (own.r > 0.5 && hit.g >= own.g) continue;
      float width = selectionLineWidth(uPxPerM / hit.g, uPixelRatio);
      // how far through the line this pixel is, from that performer's edge
      float through = (length(step) - 0.5) / width;
      if (through < best) { best = through; bestAway = hit.g; bestWidth = width; }
    }
  float soft = 0.5 / bestWidth;
  float alpha = 1.0 - smoothstep(1.0 - soft, 1.0 + soft, best);
  if (alpha <= 0.01) discard;
  float dark = smoothstep(${(1 - DARK_SHARE).toFixed(2)} - soft, ${(1 - DARK_SHARE).toFixed(2)} + soft, best);
  gl_FragColor = vec4(mix(uLight, uDark, dark), alpha);
  float away = max(bestAway - ${LINE_AHEAD_M.toFixed(2)}, 0.05);
  gl_FragDepth = clamp((uDepth.y / away - uDepth.x) * 0.5 + 0.5, 0.0, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class SelectionOutline {
    /** The line, for the scene. */
    readonly mesh: THREE.Mesh;
    private readonly line: THREE.ShaderMaterial;
    private readonly mask = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        generateMipmaps: false,
    });
    private readonly maskScene = new THREE.Scene();
    private readonly copies: {
        from: THREE.InstancedMesh;
        copy: THREE.InstancedMesh;
    }[] = [];
    private readonly materials: THREE.Material[] = [];
    private readonly marks: THREE.DataTexture;
    /** The marked performers' chests, x y z each. */
    private chests: number[] = [];

    constructor(slotCount: number, parts: readonly OutlinedMeshes[]) {
        const rows = Math.max(1, Math.ceil(slotCount / MARKS_PER_ROW));
        this.marks = new THREE.DataTexture(
            new Uint8Array(MARKS_PER_ROW * rows),
            MARKS_PER_ROW,
            rows,
            THREE.RedFormat,
        );
        const marks = { value: this.marks };
        for (const { meshes, material } of parts) {
            toMask(material, marks);
            this.materials.push(material);
            for (const from of meshes) {
                const copy = new THREE.InstancedMesh(
                    from.geometry,
                    material,
                    0,
                );
                // the mesh's own places, as last written
                copy.instanceMatrix = from.instanceMatrix;
                copy.frustumCulled = false;
                this.copies.push({ from, copy });
                this.maskScene.add(copy);
            }
        }
        this.line = new THREE.ShaderMaterial({
            vertexShader: LINE_VERTEX,
            fragmentShader: LINE_FRAGMENT,
            uniforms: {
                uMask: { value: this.mask.texture },
                uRect: { value: new THREE.Vector4() },
                uDepth: { value: new THREE.Vector2() },
                uPixelRatio: { value: 1 },
                uPxPerM: { value: 1 },
                uLight: { value: new THREE.Color(...LINE_LIGHT) },
                uDark: { value: new THREE.Color(...LINE_DARK) },
            },
            transparent: true,
            depthWrite: false,
        });
        const quad = new THREE.BufferGeometry();
        quad.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(
                [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0],
                3,
            ),
        );
        this.mesh = new THREE.Mesh(quad, this.line);
        this.mesh.name = "view3d-selection-outline";
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 2000;
        this.mesh.visible = false;
        this.mesh.onBeforeRender = (renderer, _scene, camera) =>
            this.prepare(renderer, camera);
    }

    /** Outlines the slots `marked` is 1 for, standing at (x, z), `lift` up; null outlines nobody. */
    mark(
        marked: Uint8Array | null,
        xz: Float32Array,
        lift: Float32Array | null,
    ): void {
        this.chests = [];
        if (marked) {
            const data = this.marks.image.data as Uint8Array;
            for (let i = 0; i < marked.length; i++) {
                data[i] = marked[i] ? 255 : 0;
                if (marked[i])
                    this.chests.push(
                        xz[i * 2],
                        CHEST_M + (lift?.[i] ?? 0),
                        xz[i * 2 + 1],
                    );
            }
            this.marks.needsUpdate = true;
        }
        this.mesh.visible = this.chests.length > 0;
    }

    /** Draws the mask as `camera` sees it, just before the line that reads it. */
    private prepare(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
        const target = renderer.getRenderTarget();
        const size = target
            ? SIZE.set(target.width, target.height)
            : renderer.getDrawingBufferSize(SIZE);
        if (this.mask.width !== size.x || this.mask.height !== size.y)
            this.mask.setSize(size.x, size.y);
        const p = camera.projectionMatrix.elements;
        const u = this.line.uniforms;
        u.uDepth.value.set(p[10], p[14]);
        u.uPixelRatio.value = renderer.getPixelRatio();
        u.uPxPerM.value = p[5] * size.y * 0.5;
        screenRect(this.chests, camera, u.uRect.value);

        for (const { from, copy } of this.copies) {
            copy.count = from.count;
            copy.visible = from.visible && from.count > 0;
        }
        renderer.getClearColor(CLEAR);
        const alpha = renderer.getClearAlpha();
        renderer.setClearColor(0x000000, 0);
        renderer.setRenderTarget(this.mask);
        renderer.clear();
        renderer.render(this.maskScene, camera);
        renderer.setClearColor(CLEAR, alpha);
        renderer.setRenderTarget(target);
    }

    dispose(): void {
        // the copies' geometries and places are the meshes' own
        this.maskScene.clear();
        this.copies.length = 0;
        for (const m of this.materials) m.dispose();
        this.mask.dispose();
        this.marks.dispose();
        this.line.dispose();
        this.mesh.geometry.dispose();
    }
}

const SIZE = new THREE.Vector2();
const CLEAR = new THREE.Color();
const POINT = new THREE.Vector3();

/** The part of the screen performers with these chests can cover: (left, bottom, right, top), -1 to 1. */
export function screenRect(
    chests: readonly number[],
    camera: THREE.Camera,
    out: THREE.Vector4,
): THREE.Vector4 {
    const p = camera.projectionMatrix.elements;
    out.set(1, 1, -1, -1);
    for (let i = 0; i < chests.length; i += 3) {
        POINT.fromArray(chests, i).applyMatrix4(camera.matrixWorldInverse);
        const away = -POINT.z;
        if (away < -REACH_M) continue;
        // beside the camera: they can cover any of it
        if (away < REACH_M * 1.5) return out.set(-1, -1, 1, 1);
        const near = away - REACH_M;
        const x = (p[0] * POINT.x - p[8] * away) / away;
        const y = (p[5] * POINT.y - p[9] * away) / away;
        const rx = (p[0] * REACH_M * (1 + Math.abs(x))) / near + 0.02;
        const ry = (p[5] * REACH_M * (1 + Math.abs(y))) / near + 0.02;
        out.x = Math.min(out.x, x - rx);
        out.y = Math.min(out.y, y - ry);
        out.z = Math.max(out.z, x + rx);
        out.w = Math.max(out.w, y + ry);
    }
    out.x = Math.max(out.x, -1);
    out.y = Math.max(out.y, -1);
    out.z = Math.min(out.z, 1);
    out.w = Math.min(out.w, 1);
    return out;
}
