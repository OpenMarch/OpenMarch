/**
 * The uniform flats' textures as the shader reads them (docs/3d/uniform-artwork.md): a body
 * type's lookup table, and a composed atlas's bitmap. Only three.js, so a worker can build them
 * too: the figure bake (`field/three/figures/bakeFigures.ts`) gets an atlas the editor composed
 * (`flatsAtlas.ts`) as a bitmap, and its table as bytes.
 */
import * as THREE from "three";
import type { FlatsLayout } from "@/view3d/core/marchers/uniformArtwork";

/** A table's bytes (RGBA half floats, `angles` x `rows`) as a texture the shader reads. */
export function flatsLutTexture(
    layout: FlatsLayout,
    buf: ArrayBuffer,
): THREE.DataTexture {
    const data = new Uint16Array(buf);
    if (data.length !== layout.angles * layout.rows * 4)
        throw new Error(
            `3D View: flats table holds ${data.length} values, expected ${layout.angles * layout.rows * 4}`,
        );
    const t = new THREE.DataTexture(
        data,
        layout.angles,
        layout.rows,
        THREE.RGBAFormat,
        THREE.HalfFloatType,
    );
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    // round the body: the back centre (psi = +-pi) sits between the last and first columns
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
}

/**
 * A composed atlas's bitmap (premultiplied, top row first) as the texture the shader samples.
 * Disposing the texture closes the bitmap.
 */
export function flatsAtlasTexture(bitmap: ImageBitmap): THREE.Texture {
    const texture = new THREE.Texture(bitmap);
    texture.colorSpace = THREE.SRGBColorSpace;
    // the bitmap is premultiplied already; ImageBitmaps upload as they are
    texture.premultiplyAlpha = false;
    texture.flipY = false;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    // 4: the shader keeps the hem clear by what this filter reads (omFlatHemReach)
    texture.anisotropy = 4;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.needsUpdate = true;
    texture.addEventListener("dispose", () => bitmap.close());
    return texture;
}
