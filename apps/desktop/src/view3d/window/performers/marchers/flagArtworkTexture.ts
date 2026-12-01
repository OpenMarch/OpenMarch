/**
 * Draws the show's flags' designs (fork #985) into the silks' texture: one texture with a square
 * tile per design (`flagDesigns.ts`), each tile the design's trim (the template's bleed cut off)
 * stretched over it inside a border (`FLAG_ARTWORK_GUTTER`). The 3D View draws one for the show's
 * flags (`flagArtworkAtlas.ts`); the 2D figures' bake draws one in its worker for the designs it
 * bakes (`bakeFigures.ts`).
 *
 * No React or database: the PNGs come from the caller, so a worker can draw it.
 */
import * as THREE from "three";
import { silkArtworkTrimRect } from "@/view3d/core/silkArtwork";
import { silkShapeSurface } from "@/view3d/core/artworkTemplates/surfaces";
import { silkShape } from "@/view3d/core/sizes/silkShapes";
import { FLAG_ARTWORK_GUTTER, type FlagArtworkGrid } from "./silkSet";
import type { FlagDesign } from "./flagDesigns";

/** A tile's side at most, in pixels: a silk's design up close */
export const FLAG_ARTWORK_TILE_PX = 512;
/** The texture's side at most, in pixels: what every GPU the 3D View runs on takes */
export const FLAG_ARTWORK_TEXTURE_PX = 4096;

/** The tiles' grid for `count` designs: near square, tiles smaller once there are many */
export function flagArtworkGrid(count: number): FlagArtworkGrid {
    const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
    const rows = Math.max(1, Math.ceil(count / cols));
    const tile = Math.min(
        FLAG_ARTWORK_TILE_PX,
        Math.floor(FLAG_ARTWORK_TEXTURE_PX / cols),
    );
    return { cols, rows, tile };
}

/** A design's PNG by its Artwork's blob hash; null when it can't be read. */
export type ReadFlagArtwork = (artwork: string) => Promise<Uint8Array | null>;

/**
 * Draws each design into its tile, in order; a design that can't be read leaves its tile clear.
 * `onError` hears which couldn't.
 */
async function drawTiles(
    designs: readonly FlagDesign[],
    read: ReadFlagArtwork,
    grid: FlagArtworkGrid,
    onError: (design: FlagDesign, error: unknown) => void,
): Promise<OffscreenCanvas> {
    const canvas = new OffscreenCanvas(
        grid.cols * grid.tile,
        grid.rows * grid.tile,
    );
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D canvas for the flags' designs");
    ctx.imageSmoothingQuality = "high";
    await Promise.all(
        designs.map(async (design, k) => {
            try {
                const png = await read(design.artwork);
                if (!png) throw new Error("no Artwork");
                const bitmap = await createImageBitmap(
                    new Blob([png as Uint8Array<ArrayBuffer>], {
                        type: "image/png",
                    }),
                    { premultiplyAlpha: "none" },
                );
                try {
                    const trim = silkArtworkTrimRect(
                        bitmap.width,
                        bitmap.height,
                        silkShapeSurface(silkShape(design.shape)),
                    );
                    const x = (k % grid.cols) * grid.tile;
                    const y = Math.floor(k / grid.cols) * grid.tile;
                    const gutter = grid.tile * FLAG_ARTWORK_GUTTER;
                    const draw = (at: number, side: number) =>
                        ctx.drawImage(
                            bitmap,
                            trim.x * bitmap.width,
                            trim.y * bitmap.height,
                            trim.width * bitmap.width,
                            trim.height * bitmap.height,
                            x + at,
                            y + at,
                            side,
                            side,
                        );
                    // the border: the design stretched over the whole tile, then the design inside
                    draw(0, grid.tile);
                    draw(gutter, grid.tile - 2 * gutter);
                } finally {
                    bitmap.close();
                }
            } catch (error) {
                onError(design, error);
            }
        }),
    );
    return canvas;
}

/** The silks' texture of `designs`, tile `k` the `k`-th design, and its grid. */
export interface FlagArtworks {
    texture: THREE.Texture;
    grid: FlagArtworkGrid;
    /** The designs that couldn't be read: their tiles are clear, their silks plain */
    unread: FlagDesign[];
}

/** Draws `designs` (each once, in tile order) into the silks' texture. */
export async function drawFlagArtworks(
    designs: readonly FlagDesign[],
    read: ReadFlagArtwork,
): Promise<FlagArtworks> {
    const grid = flagArtworkGrid(designs.length);
    const unread: FlagDesign[] = [];
    const canvas = await drawTiles(designs, read, grid, (design, error) => {
        unread.push(design);
        console.warn(
            `Flags: couldn't read the design ${design.artwork.slice(0, 8)}`,
            error,
        );
    });
    // three doesn't flip an ImageBitmap: flip it here, so the top row is at v = 1
    const bitmap = await createImageBitmap(canvas, {
        imageOrientation: "flipY",
        premultiplyAlpha: "none",
    });
    const texture = new THREE.Texture(bitmap);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return { texture, grid, unread };
}

/** Frees a texture `drawFlagArtworks` made, and its picture. */
export function disposeFlagArtworks(texture: THREE.Texture): void {
    (texture.image as ImageBitmap | undefined)?.close?.();
    texture.dispose();
}
