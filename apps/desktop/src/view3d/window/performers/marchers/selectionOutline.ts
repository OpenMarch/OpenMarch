/**
 * The outline round each selected performer: a line of even width round the
 * shape they make on screen, with everything they wear and carry, from any
 * side.
 *
 * 1. The selected performers alone are drawn into a mask: who covers each
 *    pixel, and how far away they are. The bodies' own shapes and pose are
 *    used, with only the selected performers' instances copied over.
 * 2. The mask is summed up in small tiles: who is in each and how near. Most
 *    of the screen holds nobody's edge, and one look at its tiles says so.
 * 3. A rectangle over them draws the line on every pixel near a performer's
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
import { disposeInstancedGeometry } from "../../../render/instanced-marchers.js";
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

/** Meshes whose geometry points each instance at its slot (`aSlot`), and a material that poses them. */
export interface OutlinedMeshes {
    meshes: readonly THREE.InstancedMesh[];
    /** The outline's own, disposed with it: posed and cut out like the meshes' material. */
    material: THREE.Material;
}

/** Makes `material` write (who, distance). */
function toMask(material: THREE.Material): THREE.Material {
    const base = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.side = THREE.DoubleSide;
    material.alphaToCoverage = false;
    material.onBeforeCompile = (shader, renderer) => {
        base.call(material, shader, renderer);
        shader.vertexShader = shader.vertexShader.replace(
            "void main() {",
            /* glsl */ `
varying float vWho;
void main() {
  // half floats hold whole numbers up to 2048
  vWho = float(int(aSlot + 0.5) % 2000 + 1);`,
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
/** Drawn pixels between two samples. */
const stride = (pixelRatio: number) =>
    Math.max(1, (pixelRatio * LINE_MAX_PX) / STEPS);
/** Drawn pixels along each side of a tile. */
const TILE = 8;

/** Fills the target. */
const TILE_VERTEX = /* glsl */ `
void main() { gl_Position = vec4(position.xy * 2.0 - 1.0, 0.0, 1.0); }
`;

/** Per tile: the lowest and highest who in it (0 for nobody), and the nearest distance. */
const TILE_FRAGMENT = /* glsl */ `
uniform highp sampler2D uMask;
void main() {
  ivec2 from = ivec2(gl_FragCoord.xy) * ${TILE};
  ivec2 to = min(from + ${TILE}, textureSize(uMask, 0));
  float low = 1e4, high = 0.0, near = 1e4;
  for (int y = from.y; y < to.y; y++)
    for (int x = from.x; x < to.x; x++) {
      vec2 hit = texelFetch(uMask, ivec2(x, y), 0).rg;
      if (hit.r < 0.5) continue;
      low = min(low, hit.r);
      high = max(high, hit.r);
      near = min(near, hit.g);
    }
  gl_FragColor = high < 0.5 ? vec4(0.0) : vec4(low, high, near, 1.0);
}
`;

const LINE_VERTEX = /* glsl */ `
uniform vec4 uRect;
void main() { gl_Position = vec4(mix(uRect.xy, uRect.zw, position.xy), 0.0, 1.0); }
`;

const LINE_FRAGMENT = /* glsl */ `
uniform highp sampler2D uMask, uTiles;
uniform vec2 uDepth;
uniform float uPixelRatio, uPxPerM, uStride;
uniform vec3 uLight, uDark;
#include <common>
${LINE_WIDTH_GLSL}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(uMask, 0) - 1;
  vec2 own = texelFetch(uMask, at, 0).rg;
  // the tiles in reach: with nobody else in them there is no line here
  int reach = int(ceil(uStride * ${STEPS.toFixed(1)}));
  ivec2 first = clamp(at - reach, ivec2(0), last) / ${TILE};
  ivec2 final = clamp(at + reach, ivec2(0), last) / ${TILE};
  bool other = false;
  float near = 1e9;
  for (int y = first.y; y <= final.y; y++)
    for (int x = first.x; x <= final.x; x++) {
      vec4 tile = texelFetch(uTiles, ivec2(x, y), 0);
      if (tile.a < 0.5) continue;
      near = min(near, tile.z);
      if (tile.x != own.r || tile.y != own.r) other = true;
    }
  if (!other) discard;
  // no line in reach is wider than the nearest performer's
  float widest = selectionLineWidth(uPxPerM / near, uPixelRatio) + 1.0;
  int steps = min(${STEPS}, int(ceil(widest / uStride)));
  float best = 1e9, bestAway = 0.0, bestWidth = 1.0;
  for (int y = -steps; y <= steps; y++)
    for (int x = -steps; x <= steps; x++) {
      if (x * x + y * y > ${STEPS * STEPS + 1}) continue;
      vec2 step = vec2(x, y) * uStride;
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

/** One mesh of the performers', and the copy of it the mask draws. */
export interface MaskCopy {
    from: THREE.InstancedMesh;
    /** Its own instances, the marked ones of `from`; the shape is `from`'s. */
    copy: THREE.InstancedMesh;
    /** What the instances were last copied from. */
    stamp: string;
}

export function maskCopy(
    from: THREE.InstancedMesh,
    material: THREE.Material,
): MaskCopy {
    const g = new THREE.BufferGeometry();
    g.index = from.geometry.index;
    g.groups = from.geometry.groups;
    for (const [name, a] of Object.entries(from.geometry.attributes)) {
        const own = isInstanced(a)
            ? new THREE.InstancedBufferAttribute(
                  a.array.slice(),
                  a.itemSize,
                  a.normalized,
                  a.meshPerAttribute,
              ).setUsage(THREE.DynamicDrawUsage)
            : a;
        g.setAttribute(name, own);
    }
    const room = from.instanceMatrix.count;
    const copy = new THREE.InstancedMesh(g, material, room);
    copy.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    copy.frustumCulled = false;
    copy.visible = false;
    return { from, copy, stamp: "" };
}

const isInstanced = (a: unknown): a is THREE.InstancedBufferAttribute =>
    (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute === true;

/** Copies the instances of `from` whose slot is marked, unless nothing changed since. */
export function copyMarked(
    c: MaskCopy,
    marks: Uint8Array,
    marksVersion: number,
) {
    const { from, copy } = c;
    const pairs = [
        [from.instanceMatrix, copy.instanceMatrix] as const,
        ...Object.entries(from.geometry.attributes)
            .filter(([, a]) => isInstanced(a))
            .map(
                ([name, a]) =>
                    [
                        a as THREE.InstancedBufferAttribute,
                        copy.geometry.attributes[
                            name
                        ] as THREE.InstancedBufferAttribute,
                    ] as const,
            ),
    ];
    const stamp = [
        marksVersion,
        from.count,
        ...pairs.map(([a]) => a.version),
    ].join();
    if (stamp !== c.stamp) {
        c.stamp = stamp;
        const slots = from.geometry.attributes.aSlot;
        let n = 0;
        for (let i = 0; i < from.count; i++) {
            if (!marks[Math.round(slots.getX(i))]) continue;
            for (const [a, b] of pairs)
                for (let k = 0; k < a.itemSize; k++)
                    b.array[n * a.itemSize + k] = a.array[i * a.itemSize + k];
            n++;
        }
        copy.count = n;
        for (const [, b] of pairs) b.needsUpdate = true;
    }
    copy.visible = from.visible && copy.count > 0;
}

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
    /** One texel per tile of the mask. */
    private readonly tiles = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        generateMipmaps: false,
        depthBuffer: false,
    });
    private readonly tileScene = new THREE.Scene();
    private readonly tiler: THREE.ShaderMaterial;
    private readonly copies: MaskCopy[] = [];
    private readonly materials: THREE.Material[] = [];
    /** Per slot: 1 while it is outlined. */
    private readonly marks: Uint8Array;
    private marksVersion = 0;
    /** The marked performers' chests, x y z each. */
    private chests: number[] = [];

    constructor(slotCount: number, parts: readonly OutlinedMeshes[]) {
        this.marks = new Uint8Array(slotCount);
        for (const { meshes, material } of parts) {
            toMask(material);
            this.materials.push(material);
            for (const from of meshes) {
                const c = maskCopy(from, material);
                this.copies.push(c);
                this.maskScene.add(c.copy);
            }
        }
        this.line = new THREE.ShaderMaterial({
            vertexShader: LINE_VERTEX,
            fragmentShader: LINE_FRAGMENT,
            uniforms: {
                uMask: { value: this.mask.texture },
                uTiles: { value: this.tiles.texture },
                uStride: { value: 1 },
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
        this.tiler = new THREE.ShaderMaterial({
            vertexShader: TILE_VERTEX,
            fragmentShader: TILE_FRAGMENT,
            uniforms: { uMask: { value: this.mask.texture } },
            blending: THREE.NoBlending,
            depthTest: false,
            depthWrite: false,
        });
        const tiler = new THREE.Mesh(quad, this.tiler);
        tiler.frustumCulled = false;
        this.tileScene.add(tiler);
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
            for (let i = 0; i < marked.length; i++) {
                if (marked[i] !== this.marks[i]) {
                    this.marks[i] = marked[i];
                    this.marksVersion++;
                }
                if (marked[i])
                    this.chests.push(
                        xz[i * 2],
                        CHEST_M + (lift?.[i] ?? 0),
                        xz[i * 2 + 1],
                    );
            }
        }
        this.mesh.visible = this.chests.length > 0;
    }

    /** Draws the mask as `camera` sees it, just before the line that reads it. */
    private prepare(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
        const target = renderer.getRenderTarget();
        const size = target
            ? SIZE.set(target.width, target.height)
            : renderer.getDrawingBufferSize(SIZE);
        if (this.mask.width !== size.x || this.mask.height !== size.y) {
            this.mask.setSize(size.x, size.y);
            this.tiles.setSize(
                Math.ceil(size.x / TILE),
                Math.ceil(size.y / TILE),
            );
        }
        const p = camera.projectionMatrix.elements;
        const u = this.line.uniforms;
        u.uDepth.value.set(p[10], p[14]);
        u.uPixelRatio.value = renderer.getPixelRatio();
        u.uPxPerM.value = p[5] * size.y * 0.5;
        u.uStride.value = stride(u.uPixelRatio.value);
        const rect = screenRect(this.chests, camera, u.uRect.value);
        if (rect.x >= rect.z || rect.y >= rect.w) {
            // Everybody selected is out of view. An inside-out rectangle can
            // still cover the screen and would show the last mask: draw none.
            rect.set(0, 0, 0, 0);
            return;
        }

        // only the part the line reads: whole tiles, with room for its reach
        const tiles = tileRect(rect, size, u.uStride.value * STEPS, TILES);
        const { x, y, z, w } = tiles;
        this.tiles.scissorTest = this.mask.scissorTest = true;
        this.tiles.scissor.set(x, y, z - x, w - y);
        this.mask.scissor.copy(this.tiles.scissor).multiplyScalar(TILE);

        for (const c of this.copies)
            copyMarked(c, this.marks, this.marksVersion);
        renderer.getClearColor(CLEAR);
        const alpha = renderer.getClearAlpha();
        renderer.setClearColor(0x000000, 0);
        renderer.setRenderTarget(this.mask);
        renderer.clear();
        renderer.render(this.maskScene, camera);
        renderer.setRenderTarget(this.tiles);
        renderer.render(this.tileScene, camera);
        renderer.setClearColor(CLEAR, alpha);
        renderer.setRenderTarget(target);
    }

    dispose(): void {
        for (const { copy } of this.copies) {
            // the shape is the performers' own: free only the instances
            disposeInstancedGeometry(copy.geometry);
            copy.dispose();
        }
        this.maskScene.clear();
        this.tileScene.clear();
        this.copies.length = 0;
        for (const m of this.materials) m.dispose();
        this.mask.dispose();
        this.tiles.dispose();
        this.tiler.dispose();
        this.line.dispose();
        this.mesh.geometry.dispose();
    }
}

const SIZE = new THREE.Vector2();
const TILES = new THREE.Vector4();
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

/**
 * The tiles (left, bottom, right, top; the last two not included) that hold
 * every pixel within `reach` pixels of `rect` (-1 to 1) on a screen of `size`.
 */
export function tileRect(
    rect: THREE.Vector4,
    size: THREE.Vector2,
    reach: number,
    out: THREE.Vector4,
): THREE.Vector4 {
    const first = (at: number, across: number) =>
        Math.max(0, Math.floor((((at + 1) / 2) * across - reach) / TILE));
    const end = (at: number, across: number) =>
        Math.min(
            Math.ceil(across / TILE),
            Math.ceil((((at + 1) / 2) * across + reach) / TILE),
        );
    return out.set(
        first(rect.x, size.x),
        first(rect.y, size.y),
        end(rect.z, size.x),
        end(rect.w, size.y),
    );
}
