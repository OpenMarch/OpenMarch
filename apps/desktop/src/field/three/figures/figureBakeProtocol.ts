/** Messages between the editor and the figure bake worker (`figureBake.worker.ts`). */
import type { UniformLook } from "@/view3d/core/marchers/looks";
import type { FlatsLayout } from "@/view3d/core/marchers/uniformArtwork";
import type { FlatsAtlasRect } from "@/view3d/render/uniform-flats.js";
import type { BakedFigure } from "./bakeFigures";

/**
 * A custom uniform's art for the figures' body, composed by the editor (`flatsAtlas.ts`), which
 * a worker can't do: the atlas as a bitmap, and the body type's lookup table as bytes.
 */
export interface FigureFlatsArt {
    /** `flatsResourceKey` of the look's artwork and the figures' body */
    key: string;
    atlas: ImageBitmap;
    rect: FlatsAtlasRect;
    /** The body type's lookup table: RGBA half floats */
    lut: Uint16Array;
    layout: FlatsLayout;
}

export interface FigureBakeRequest {
    looks: readonly UniformLook[];
    /** The PNG of each show flag design the looks hold, by its Artwork's hash */
    flagArtworks: ReadonlyMap<string, Uint8Array>;
    /** The art of each custom uniform the looks wear (moved to the worker) */
    flats: readonly FigureFlatsArt[];
}

export type FigureBakeReply =
    /** Each look's figure, in order: null for a look that drew nothing */
    | { type: "baked"; figures: (BakedFigure | null)[]; reports: string[] }
    /** This worker can't draw (no `OffscreenCanvas` or no WebGL 2 in workers) */
    | { type: "unsupported" }
    | { type: "error"; message: string; reports: string[] };
