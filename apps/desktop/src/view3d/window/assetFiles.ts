/**
 * Reads the 3D View's own files: models, animation clips and their tables. The web editor's build
 * packs them with gzip (`vite.web3dAssets.mts`), so they download and are stored at a third of
 * their size; the desktop app's are as they are in the repository.
 */
// cspell:ignore gltf
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { PACKED_SUFFIX } from "./packedSuffix";

/** The file at `url`, unpacked. Throws if it can't be read. */
export async function fetchAsset(url: string): Promise<Response> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`3D View: ${url} ${response.status}`);
    if (!url.endsWith(PACKED_SUFFIX) || !response.body) return response;
    return new Response(
        response.body.pipeThrough(new DecompressionStream("gzip")),
    );
}

/** The self-contained GLB at `url` */
export async function loadGlb(url: string) {
    const file = await fetchAsset(url);
    return new GLTFLoader().parseAsync(await file.arrayBuffer(), "");
}
