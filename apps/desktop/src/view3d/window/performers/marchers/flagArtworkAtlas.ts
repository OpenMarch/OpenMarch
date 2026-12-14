/**
 * The show's flags' designs as the 3D View's silks' texture (fork #985): one tile per design
 * (`flagDesigns.ts`), in the show's order, drawn by `flagArtworkTexture.ts`. A silk carrying a
 * show flag reads its design's tile (`Carry.artwork`, `silkSet.ts`), so performers can swap flags
 * with Equipment cues and each shows its own design.
 */
import { useEffect, useMemo } from "react";
import type * as THREE from "three";
import { showAssetBlobCache } from "@/hooks/queries/useShowAssets";
import type { ShowFlag } from "@/showAssets/flags";
import { requestDraw } from "../../drawWake";
import { setFlagArtworks } from "./silkSet";
import { flagArtworkTiles, flagDesignKey, type FlagTiles } from "./flagDesigns";
import { disposeFlagArtworks, drawFlagArtworks } from "./flagArtworkTexture";

/** A design's PNG from the show's assets */
const readShowFlagArtwork = async (
    artwork: string,
): Promise<Uint8Array | null> =>
    ((await showAssetBlobCache.get(artwork)) as Uint8Array | null) ?? null;

/**
 * Keeps the silks' texture to the show's flags: drawn again whenever a flag is added, removed or
 * replaced. Until it's drawn, the silks of show flags are plain. Returns each design's tile, for
 * the silks (`useMarcherBodies`).
 */
export function useFlagArtworkAtlas(flags: readonly ShowFlag[]): FlagTiles {
    // what the texture depends on, in order: a design's tile is its place in the list
    const key = flags.map((f) => flagDesignKey(f)).join("|");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `flags` is read through `key`
    const atlas = useMemo(() => flagArtworkTiles(flags), [key]);
    useEffect(() => {
        const { designs } = atlas;
        if (designs.length === 0) return;
        let cancelled = false;
        let texture: THREE.Texture | null = null;
        void drawFlagArtworks(designs, readShowFlagArtwork)
            .then((drawn) => {
                if (cancelled) {
                    disposeFlagArtworks(drawn.texture);
                    return;
                }
                texture = drawn.texture;
                setFlagArtworks(drawn.texture, drawn.grid);
                requestDraw(600);
            })
            .catch((error: unknown) => {
                console.warn(
                    "3D View: couldn't draw the flags' designs",
                    error,
                );
            });
        return () => {
            cancelled = true;
            setFlagArtworks(null);
            if (texture) disposeFlagArtworks(texture);
        };
    }, [atlas]);
    return atlas.tiles;
}
