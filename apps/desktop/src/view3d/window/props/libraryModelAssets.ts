/**
 * Loads imported models in the 3D View window (fork #1000): each GLB part of a model asset, by its
 * blob hash, read from the show through the window's read-only proxy (`showAssetBlobCache`) and
 * parsed with bare `GLTFLoader` (the stored GLB is plain: ADR 0010 amendment 2026-11-15).
 *
 * Every item drawn as the same model shares one parse. Unlike the built-ins, which stay loaded for
 * the window's lifetime, an imported model is counted: when the last user lets go its geometry,
 * materials and textures leave the GPU, so a show that swaps models doesn't pile them up.
 *
 * A downloaded model can be many small meshes. Meshes that share a material are merged into one
 * part as it loads, so a model costs a draw per material, not per mesh (each part is one
 * `InstancedMesh`, `PitModels.tsx`).
 */
// cspell:ignore gltf
import { useSyncExternalStore } from "react";
import {
    Texture,
    type Mesh,
    type BufferAttribute,
    type BufferGeometry,
    type InterleavedBufferAttribute,
    type Material,
} from "three";
import {
    GLTFLoader,
    type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { showAssetBlobCache } from "@/hooks/queries/useShowAssets";
import { solidifyOpaqueBlends } from "@/view3d/core/solidBlends";
import { partsOf, type PitPart } from "./pitModelAssets";

/** Reads a part's bytes by hash; undefined when the show doesn't have it (or it's corrupt). */
export type ReadModelBytes = (hash: string) => Promise<Uint8Array | undefined>;

let readBytes: ReadModelBytes = (hash) => showAssetBlobCache.get(hash);

/** Swaps how parts are read, for tests; null restores the show's. */
export function _setLibraryModelBytes(read: ReadModelBytes | null): void {
    readBytes = read ?? ((hash) => showAssetBlobCache.get(hash));
}

/** The error a load ends with when its last user let go before it finished */
export class LibraryModelReleased extends Error {
    constructor(hash: string) {
        super(`model part ${hash} was let go while loading`);
    }
}

interface Entry {
    users: number;
    load: Promise<PitPart[]>;
    parts: PitPart[] | null;
    released: boolean;
}

const entries = new Map<string, Entry>();

/** Between a model's hash and its larger textures' in a key (`withExportTextures`). */
const TEXTURES_SEPARATOR = "+";

/**
 * The key a Full-quality video export holds a model by (#1522): its GLB with its larger textures
 * put on (`LibraryModel.exportTextures`). A load of its own, so the 3D View's copy of the model
 * keeps its own textures.
 */
export function withExportTextures(
    modelHash: string,
    textures: ReadonlyMap<number, string>,
): string {
    const listed = [...textures]
        .sort(([a], [b]) => a - b)
        .map(([index, hash]) => `${index}:${hash}`);
    return [modelHash, ...listed].join(TEXTURES_SEPARATOR);
}

function parseKey(key: string): {
    hash: string;
    textures: Map<number, string>;
} {
    const [hash, ...listed] = key.split(TEXTURES_SEPARATOR);
    const textures = new Map<number, string>();
    for (const entry of listed) {
        const [index, textureHash] = entry.split(":");
        if (index && textureHash) textures.set(Number(index), textureHash);
    }
    return { hash: hash!, textures };
}

/** The glTF image a loaded texture shows, from GLTFLoader's record of the texture it made. */
function imageIndexOf(
    parser: Pick<GLTF["parser"], "associations" | "json">,
    texture: Texture,
): number | undefined {
    const textureIndex = (
        parser.associations.get(texture) as { textures?: number } | undefined
    )?.textures;
    if (textureIndex === undefined) return undefined;
    const def = (
        parser.json as {
            textures?: {
                source?: number;
                extensions?: Record<string, { source?: number }>;
            }[];
        }
    ).textures?.[textureIndex];
    return def?.source ?? def?.extensions?.EXT_texture_webp?.source;
}

/**
 * Puts a model's larger pictures on it as it loads (#1522): each loaded texture showing a glTF
 * image that has one gets it. Textures are matched by the picture they share (`Source`), so a copy
 * GLTFLoader made for another UV set or texture transform changes with its original. A picture
 * that can't be read or decoded stays as stored.
 */
export async function applyExportTextures(
    gltf: Pick<GLTF, "scene"> & {
        parser: Pick<GLTF["parser"], "associations" | "json">;
    },
    images: ReadonlyMap<number, string>,
    read: ReadModelBytes,
    decode: (bytes: Uint8Array) => Promise<ImageBitmap> = decodeTexture,
): Promise<number> {
    const textures: Texture[] = [];
    gltf.scene.traverse((object) => {
        const material = (object as Mesh).material as
            | Material
            | Material[]
            | undefined;
        for (const m of Array.isArray(material)
            ? material
            : material
              ? [material]
              : [])
            for (const value of Object.values(m))
                if (value instanceof Texture) textures.push(value);
    });
    // The image behind each picture, from the textures GLTFLoader recorded
    const imageOfSource = new Map<Texture["source"], number>();
    for (const texture of textures) {
        const image = imageIndexOf(gltf.parser, texture);
        if (image !== undefined) imageOfSource.set(texture.source, image);
    }
    const byImage = new Map<number, Set<Texture>>();
    for (const texture of textures) {
        const image = imageOfSource.get(texture.source);
        if (image === undefined || !images.has(image)) continue;
        const list = byImage.get(image) ?? new Set<Texture>();
        list.add(texture);
        byImage.set(image, list);
    }
    let applied = 0;
    for (const [image, list] of byImage) {
        try {
            const bytes = await read(images.get(image)!);
            if (!bytes) continue;
            const picture = await decode(bytes);
            const before = new Set<unknown>();
            for (const texture of list) {
                before.add(texture.image);
                texture.image = picture;
                texture.needsUpdate = true;
            }
            for (const old of before)
                (old as { close?: () => void } | null)?.close?.();
            applied++;
        } catch (error) {
            console.warn(`Kept image ${image} as stored`, error);
        }
    }
    return applied;
}

/** A picture decoded as GLTFLoader's ImageBitmapLoader does: as stored, not flipped. */
function decodeTexture(bytes: Uint8Array): Promise<ImageBitmap> {
    return createImageBitmap(new Blob([bytes.slice()]), {
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
    });
}

async function parse(key: string): Promise<PitPart[]> {
    const { hash, textures } = parseKey(key);
    const bytes = await readBytes(hash);
    if (!bytes) throw new Error(`the show has no model part ${hash}`);
    // The cache's array is shared with every reader: parse a copy
    const gltf = await new GLTFLoader().parseAsync(bytes.slice().buffer, "");
    if (textures.size > 0) await applyExportTextures(gltf, textures, readBytes);
    solidifyOpaqueBlends(gltf.scene);
    return mergeByMaterial(
        partsOf(gltf.scene, `model part ${hash.slice(0, 12)}`),
    );
}

type Attribute = BufferAttribute | InterleavedBufferAttribute;

/** What two geometries must share to merge: the same attributes, laid out the same way */
function layoutOf(geometry: BufferGeometry): string | null {
    const names = Object.keys(geometry.attributes).sort();
    const attributes = names.map(
        (name) => geometry.attributes[name] as Attribute,
    );
    // Interleaved buffers and morph targets stay as they are (the import drops morphs anyway)
    if (
        attributes.some((a) => "isInterleavedBufferAttribute" in a) ||
        Object.keys(geometry.morphAttributes).length > 0
    )
        return null;
    return [
        geometry.index ? "indexed" : "flat",
        ...attributes.map(
            (a, i) =>
                `${names[i]}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`,
        ),
    ].join("|");
}

/**
 * Merges the parts that share a material and a vertex layout into one part each (one draw); the
 * others are kept as they are. The merged parts' own geometries are disposed.
 */
export function mergeByMaterial(parts: readonly PitPart[]): PitPart[] {
    const out: PitPart[] = [];
    const groups = new Map<Material, Map<string, PitPart[]>>();
    for (const part of parts) {
        const layout = layoutOf(part.geometry);
        if (Array.isArray(part.material) || layout === null) {
            out.push(part);
            continue;
        }
        let byLayout = groups.get(part.material);
        if (!byLayout) groups.set(part.material, (byLayout = new Map()));
        const list = byLayout.get(layout);
        if (list) list.push(part);
        else byLayout.set(layout, [part]);
    }
    for (const [material, byLayout] of groups)
        for (const list of byLayout.values()) {
            const merged =
                list.length > 1
                    ? mergeGeometries(list.map((part) => part.geometry))
                    : null;
            if (!merged) {
                out.push(...list);
                continue;
            }
            for (const part of list) part.geometry.dispose();
            out.push({ geometry: merged, material });
        }
    return out;
}

/** Frees a model's GPU memory: its geometry, its materials and their textures. */
export function disposeParts(parts: readonly PitPart[]): void {
    const materials = new Set<Material>();
    for (const part of parts) {
        part.geometry.dispose();
        for (const material of Array.isArray(part.material)
            ? part.material
            : [part.material])
            materials.add(material);
    }
    for (const material of materials) {
        for (const value of Object.values(material))
            if (value instanceof Texture) {
                value.dispose();
                // Disposing leaves a decoded ImageBitmap (GLTFLoader's, in Chromium) to be closed
                const image = value.image as { close?: () => void } | null;
                image?.close?.();
            }
        material.dispose();
    }
}

/**
 * One GLB part of an imported model, by blob hash, held until {@link releaseLibraryModel}: the
 * first call loads it, later ones share it. Rejects with {@link LibraryModelReleased} when every
 * user let go before it loaded.
 */
export function acquireLibraryModel(hash: string): Promise<PitPart[]> {
    let entry = entries.get(hash);
    if (!entry) {
        const created: Entry = {
            users: 0,
            parts: null,
            released: false,
            load: Promise.resolve([]),
        };
        created.load = parse(hash).then((parts) => {
            if (created.released) {
                disposeParts(parts);
                throw new LibraryModelReleased(hash);
            }
            created.parts = parts;
            return parts;
        });
        entries.set(hash, created);
        entry = created;
    }
    entry.users++;
    return entry.load;
}

/** Lets go of one hold on a part; the last one frees it. */
export function releaseLibraryModel(hash: string): void {
    const entry = entries.get(hash);
    if (!entry || --entry.users > 0) return;
    entries.delete(hash);
    entry.released = true;
    if (entry.parts) disposeParts(entry.parts);
}

/**
 * What a view must change to hold exactly the parts it `needed` (part key to hash) when it holds
 * `held`: the parts to start holding, and those to let go, including a key whose hash changed.
 */
export function holdChanges(
    held: ReadonlyMap<string, string>,
    needed: ReadonlyMap<string, string>,
): { acquire: [string, string][]; release: [string, string][] } {
    const acquire: [string, string][] = [];
    const release: [string, string][] = [];
    for (const [k, hash] of needed)
        if (held.get(k) !== hash) acquire.push([k, hash]);
    for (const [k, hash] of held)
        if (needed.get(k) !== hash) release.push([k, hash]);
    return { acquire, release };
}

/** How many parts are held now, for tests. */
export const _heldLibraryModelCount = (): number => entries.size;

let drawn: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

/**
 * Says which imported models (`items.model` values) the 3D View draws as their model now: their
 * items stop drawing as blocks (`PropBlocks.tsx`). Until then, and after a failure, they draw as
 * blocks at the same footprint and height.
 */
export function setDrawnLibraryModels(values: ReadonlySet<string>): void {
    if (
        values.size === drawn.size &&
        [...values].every((value) => drawn.has(value))
    )
        return;
    drawn = values;
    listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/** The imported models drawn as their model now (`setDrawnLibraryModels`). */
export const useDrawnLibraryModels = (): ReadonlySet<string> =>
    useSyncExternalStore(subscribe, () => drawn);
