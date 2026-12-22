/**
 * Lazy GLB animation clip reader for om-pose's packed clip libraries
 * (`clips-h*.glb` and `crab/clips-h*.glb`).
 *
 * Each packed GLB stores 575 to 1,470 animations, of which a typical show
 * plays 10 to 40. `GLTFLoader` eagerly allocates `AnimationClip` and
 * `KeyframeTrack` instances for every animation in the file (and
 * `restoreStillPose` then clones ~20 tracks onto each of them), blocking the
 * main thread for ~900 ms across 3 height classes + crab.
 *
 * This module parses only the GLB JSON header once (~3–8 ms) and decodes each
 * animation on demand the first time `get(name)` asks for it, restoring its
 * missing `__still` tracks at the same time.
 */
import * as THREE from "three";
import { STILL_POSE } from "./stillPose";

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"

interface GltfAccessor {
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    normalized?: boolean;
    count: number;
    type: "SCALAR" | "VEC2" | "VEC3" | "VEC4" | "MAT2" | "MAT3" | "MAT4";
    sparse?: unknown;
}

interface GltfBufferView {
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
}

interface GltfNode {
    name?: string;
}

interface GltfChannel {
    sampler: number;
    target: {
        node?: number;
        path: "translation" | "rotation" | "scale" | "weights";
    };
}

interface GltfSampler {
    input: number;
    // cspell:ignore CUBICSPLINE
    interpolation?: "LINEAR" | "STEP" | "CUBICSPLINE";
    output: number;
}

interface GltfAnimation {
    name?: string;
    channels: GltfChannel[];
    samplers: GltfSampler[];
}

interface GltfJson {
    nodes?: GltfNode[];
    accessors?: GltfAccessor[];
    bufferViews?: GltfBufferView[];
    animations?: GltfAnimation[];
}

const TYPE_COMPONENTS: Record<GltfAccessor["type"], number> = {
    SCALAR: 1,
    VEC2: 2,
    VEC3: 3,
    VEC4: 4,
    MAT2: 4,
    MAT3: 9,
    MAT4: 16,
};

const COMPONENT_BYTES: Record<number, number> = {
    5120: 1, // BYTE
    5121: 1, // UNSIGNED_BYTE
    5122: 2, // SHORT
    5123: 2, // UNSIGNED_SHORT
    5125: 4, // UNSIGNED_INT
    5126: 4, // FLOAT
};

/** Decodes a glTF accessor into a Float32Array (matching GLTFLoader's AnimationClip tracks). */
function readAccessorFloat32(
    json: GltfJson,
    bin: Uint8Array,
    accessorIndex: number,
): Float32Array {
    const acc = json.accessors![accessorIndex];
    if (acc.sparse !== undefined || acc.bufferView === undefined) {
        throw new Error(
            `GlbClipPack: unsupported sparse or bufferView-less accessor ${accessorIndex}`,
        );
    }
    const bv = json.bufferViews![acc.bufferView];
    const numComponents = TYPE_COMPONENTS[acc.type];
    const compSize = COMPONENT_BYTES[acc.componentType];
    const total = acc.count * numComponents;
    const baseOffset =
        bin.byteOffset + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const stride = bv.byteStride ?? numComponents * compSize;

    // Fast path: tightly packed FLOAT (5126), aligned to 4 bytes
    if (
        acc.componentType === 5126 &&
        stride === numComponents * 4 &&
        baseOffset % 4 === 0
    ) {
        return new Float32Array(bin.buffer, baseOffset, total);
    }

    const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    const relBase = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const out = new Float32Array(total);
    const normalized = !!acc.normalized;

    let write = 0;
    for (let i = 0; i < acc.count; i++) {
        let off = relBase + i * stride;
        for (let c = 0; c < numComponents; c++) {
            let v: number;
            switch (acc.componentType) {
                case 5126:
                    v = dv.getFloat32(off, true);
                    break;
                case 5122: {
                    const s = dv.getInt16(off, true);
                    v = normalized ? Math.max(s / 32767, -1) : s;
                    break;
                }
                case 5123: {
                    const u = dv.getUint16(off, true);
                    v = normalized ? u / 65535 : u;
                    break;
                }
                case 5120: {
                    const b = dv.getInt8(off);
                    v = normalized ? Math.max(b / 127, -1) : b;
                    break;
                }
                case 5121: {
                    const ub = dv.getUint8(off);
                    v = normalized ? ub / 255 : ub;
                    break;
                }
                case 5125:
                    v = dv.getUint32(off, true);
                    break;
                default:
                    throw new Error(
                        `GlbClipPack: unsupported componentType ${acc.componentType}`,
                    );
            }
            out[write++] = v;
            off += compSize;
        }
    }
    return out;
}

const PATH_PROP: Record<string, string> = {
    translation: "position",
    rotation: "quaternion",
    scale: "scale",
};

/**
 * A parsed GLB clip pack whose animations are decoded lazily on demand.
 */
export class GlbClipPack {
    private readonly json: GltfJson;
    private readonly bin: Uint8Array;
    private readonly nodeNames: string[];
    private readonly indexByName = new Map<string, number>();
    private readonly decoded = new Map<string, THREE.AnimationClip>();
    private stillTracks: THREE.KeyframeTrack[] | null | undefined = undefined;

    constructor(buffer: ArrayBuffer) {
        const dv = new DataView(buffer);
        if (buffer.byteLength < 20 || dv.getUint32(0, true) !== GLB_MAGIC) {
            throw new Error("GlbClipPack: not a valid GLB file");
        }
        let offset = 12;
        let json: GltfJson | null = null;
        let bin: Uint8Array | null = null;
        while (offset + 8 <= buffer.byteLength) {
            const len = dv.getUint32(offset, true);
            const type = dv.getUint32(offset + 4, true);
            const start = offset + 8;
            if (type === CHUNK_JSON) {
                const text = new TextDecoder().decode(
                    new Uint8Array(buffer, start, len),
                );
                json = JSON.parse(text) as GltfJson;
            } else if (type === CHUNK_BIN) {
                bin = new Uint8Array(buffer, start, len);
            }
            offset = start + len;
        }
        if (!json || !bin) {
            throw new Error("GlbClipPack: missing JSON or BIN chunk");
        }
        this.json = json;
        this.bin = bin;
        this.nodeNames = (json.nodes ?? []).map((n, i) =>
            THREE.PropertyBinding.sanitizeNodeName(n.name || `node_${i}`),
        );
        const animations = json.animations ?? [];
        for (let i = 0; i < animations.length; i++) {
            const name = animations[i].name ?? `animation_${i}`;
            if (!this.indexByName.has(name)) this.indexByName.set(name, i);
        }
    }

    has(name: string): boolean {
        return name !== STILL_POSE && this.indexByName.has(name);
    }

    /** Decodes and caches animation `name` with its missing `__still` tracks restored. */
    get(name: string): THREE.AnimationClip | undefined {
        if (name === STILL_POSE) return undefined;
        const cached = this.decoded.get(name);
        if (cached) return cached;
        const idx = this.indexByName.get(name);
        if (idx === undefined) return undefined;
        const clip = this.decodeRaw(idx, name);
        const still = this.getStillTracks();
        if (still && still.length > 0) {
            const have = new Set(clip.tracks.map((t) => t.name));
            for (const t of still) {
                if (have.has(t.name)) continue;
                const copy = t.clone();
                copy.times = Float32Array.from([0, clip.duration]);
                clip.tracks.push(copy);
            }
        }
        this.decoded.set(name, clip);
        return clip;
    }

    private getStillTracks(): THREE.KeyframeTrack[] | null {
        if (this.stillTracks !== undefined) return this.stillTracks;
        const idx = this.indexByName.get(STILL_POSE);
        this.stillTracks =
            idx === undefined ? null : this.decodeRaw(idx, STILL_POSE).tracks;
        return this.stillTracks;
    }

    private decodeRaw(index: number, name: string): THREE.AnimationClip {
        const anim = this.json.animations![index];
        const tracks: THREE.KeyframeTrack[] = [];
        const inputCache = new Map<number, Float32Array>();
        const outputCache = new Map<number, Float32Array>();

        for (const channel of anim.channels) {
            const nodeIdx = channel.target.node;
            if (nodeIdx === undefined) continue;
            const prop = PATH_PROP[channel.target.path];
            if (!prop) continue;
            const sampler = anim.samplers[channel.sampler];
            let times = inputCache.get(sampler.input);
            if (!times) {
                times = readAccessorFloat32(this.json, this.bin, sampler.input);
                inputCache.set(sampler.input, times);
            }
            let values = outputCache.get(sampler.output);
            if (!values) {
                values = readAccessorFloat32(
                    this.json,
                    this.bin,
                    sampler.output,
                );
                outputCache.set(sampler.output, values);
            }
            if (sampler.interpolation === "CUBICSPLINE") {
                throw new Error(
                    `GlbClipPack: CUBICSPLINE interpolation is not supported (clip "${name}")`,
                );
            }
            const interpolation =
                sampler.interpolation === "STEP"
                    ? THREE.InterpolateDiscrete
                    : THREE.InterpolateLinear;
            const trackName = `${this.nodeNames[nodeIdx]}.${prop}`;
            const TrackCtor =
                channel.target.path === "rotation"
                    ? THREE.QuaternionKeyframeTrack
                    : THREE.VectorKeyframeTrack;
            tracks.push(new TrackCtor(trackName, times, values, interpolation));
        }

        return new THREE.AnimationClip(name, undefined, tracks);
    }
}
