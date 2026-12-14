/**
 * The 2D field's performer figures (fork #1319): each look's performer seen from straight above,
 * baked by the editor from the 3D View's models and kept in the show file (ADR 0019), packed into
 * one texture (`showFigures.ts`). Nothing 3D runs on the field: it draws each figure as a textured
 * square, to scale. Until a show's figures are ready the field draws dots (fork #1370).
 */
import type { Texture } from "three";
import type { PerformerFigures } from "@/stores/UiSettingsStore";

/** Field units in a meter (1 unit = 2 in). */
export const UNITS_PER_METER = 1 / 0.0508;

/** A figure in the atlas: its picture, in field units, and where the performer stands in it. */
export interface Figure {
    /** `[u0, v0, u1, v1]`, v down (the texture isn't flipped) */
    readonly uv: readonly [number, number, number, number];
    /** The picture's width and height, in field units */
    readonly size: readonly [number, number];
    /** The performer's spot, from the picture's top left, in field units */
    readonly anchor: readonly [number, number];
}

export interface FigureAtlas {
    readonly texture: Texture;
    /** Each look's figure, by its fingerprint (`figureLooks.ts`) */
    readonly figures: ReadonlyMap<string, Figure>;
}

/** How the field draws its performers for the Figures setting. */
export interface FiguresDrawn {
    /** The figures layer draws */
    figures: boolean;
    /** The dots give way to the figures: only selection rings draw (`figuresInstead`) */
    dotsInstead: boolean;
    /** The dots shrink to sit on the figures (`figuresUnder`) */
    dotsUnder: boolean;
}

/**
 * How the field draws its performers for `setting`, given whether the show's figures are ready
 * (`atlasReady`). Until they are, the dots draw at full size exactly as with Figures off: no
 * stand-in set, no blank field (fork #1370).
 */
export function figuresDrawn(
    setting: PerformerFigures,
    atlasReady: boolean,
): FiguresDrawn {
    const figures = setting !== "off" && atlasReady;
    return {
        figures,
        dotsInstead: figures && setting === "figures",
        dotsUnder: figures && setting === "withDots",
    };
}

/** No picture: draws nothing. */
const NO_FIGURE: Figure = { uv: [0, 0, 0, 0], size: [0, 0], anchor: [0, 0] };

/** The figure for `key`, or an empty one when the atlas hasn't it. */
export function figureOf(atlas: FigureAtlas, key: string | undefined): Figure {
    return (key !== undefined && atlas.figures.get(key)) || NO_FIGURE;
}
