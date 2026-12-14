/**
 * The show's flags' designs (fork #985) as a view paints them: one square tile per design in a
 * texture of the view's own (`flagArtworkTexture.ts`). A design is a flag's Artwork cut to its silk
 * shape, so a carry names it by the Artwork's blob hash (`Carry.artwork`) and its silk shape. The
 * look (`performerLook`) names designs, never tiles: each view lays out its own texture, and a
 * design keeps its name however many flags the show has.
 *
 * Pure: no three.js, React or database.
 */
import type { Carry } from "@/view3d/core/instruments/catalog";
import {
    DEFAULT_SILK_SHAPE,
    type SilkShapeId,
} from "@/view3d/core/sizes/silkShapes";

/** One design: a flag's Artwork (its blob hash) on its silk shape. */
export interface FlagDesign {
    readonly artwork: string;
    readonly shape: SilkShapeId;
}

/** Each design's tile in a view's flags' texture, by `flagDesignKey`. */
export type FlagTiles = ReadonlyMap<string, number>;

export const NO_FLAG_TILES: FlagTiles = new Map();

/** A design's name among the tiles. */
export const flagDesignKey = (design: FlagDesign): string =>
    `${design.artwork} ${design.shape}`;

/** The design a carry paints its silk with, or null for one without a show flag's design. */
export function flagDesignOf(
    carry: Carry | null | undefined,
): FlagDesign | null {
    if (!carry || carry.artwork === undefined) return null;
    return {
        artwork: carry.artwork,
        shape: carry.options?.silkShape ?? DEFAULT_SILK_SHAPE,
    };
}

/** The designs, each once, in order, and each one's tile. */
export function flagArtworkTiles(designs: readonly FlagDesign[]): {
    designs: FlagDesign[];
    tiles: FlagTiles;
} {
    const tiles = new Map<string, number>();
    const distinct: FlagDesign[] = [];
    for (const design of designs) {
        const key = flagDesignKey(design);
        if (tiles.has(key)) continue;
        tiles.set(key, distinct.length);
        distinct.push({ artwork: design.artwork, shape: design.shape });
    }
    return { designs: distinct, tiles };
}
