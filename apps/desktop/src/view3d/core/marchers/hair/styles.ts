/**
 * Whose hair is whose: the styles, the natural colors, and what each
 * performer draws from them (`hairFor`). A performer's hair hangs on their
 * marcher ID alone, like their body and skin tone, so it is the same every
 * time the show opens. A show can choose how a group wears it (`choice.ts`),
 * which changes the style only.
 * Pure: no three.js.
 */

/**
 * The styles, tight ones first. The tight ones ride the head and never move;
 * the others have a part that hangs and swings (`strands.ts`).
 */
export const HAIR_STYLES = [
    // short
    "crop",
    "swept",
    "curls",
    "fade",
    "afro",
    "twists",
    // up
    "lowBun",
    "highBun",
    "puff",
    // hanging
    "lowPony",
    "highPony",
    "curlyPony",
    "bubblePony",
    "braid",
    "twinBraids",
    "boxBraids",
    "locs",
    "halfUp",
    // all the way down
    "loose",
    "wavy",
    "curlyDown",
    "braidsDown",
    "locsDown",
    "shoulderCut",
] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

/** One performer's hair. */
export interface Hair {
    style: HairStyle;
    /** sRGB */
    color: number;
    /** How long what hangs is, of the style's own length. */
    length: number;
    /** How full it is, of the style's own fullness. */
    volume: number;
}

/** What a style is worn with: textured hair, straight or wavy hair, or either. */
type Texture = "any" | "textured" | "straight";

/**
 * How often each style is drawn on the feminine and the masculine frame, and
 * the hair it takes. Longer styles are common on the one and short ones on the
 * other, and every style turns up on both.
 */
const WEIGHTS: Record<HairStyle, readonly [number, number, Texture]> = {
    crop: [3, 16, "any"],
    swept: [2, 12, "straight"],
    curls: [3, 11, "any"],
    fade: [1, 14, "any"],
    afro: [4, 6, "textured"],
    twists: [2, 8, "textured"],
    lowBun: [14, 2, "any"],
    highBun: [9, 2.5, "any"],
    puff: [6, 1.5, "textured"],
    lowPony: [10, 2, "straight"],
    highPony: [10, 0.8, "straight"],
    curlyPony: [6, 1, "any"],
    bubblePony: [4, 0.3, "any"],
    braid: [9, 0.7, "any"],
    twinBraids: [5, 0.4, "any"],
    boxBraids: [6, 1, "textured"],
    locs: [3, 5, "textured"],
    halfUp: [4, 0.7, "straight"],
    loose: [4, 1, "straight"],
    wavy: [5, 1.2, "straight"],
    curlyDown: [5, 1.6, "any"],
    braidsDown: [5, 0.8, "textured"],
    locsDown: [3, 3, "textured"],
    shoulderCut: [5, 1.4, "straight"],
};

/** How much a texture's weights count by skin tone, `SKIN_TONES`' order (light to dark). */
const BY_TONE: Record<Texture, readonly number[]> = {
    any: [1, 1, 1, 1, 1, 1],
    textured: [0.12, 0.2, 0.6, 1.3, 2, 2.2],
    straight: [1.1, 1.1, 1, 0.8, 0.45, 0.35],
};

/** The natural hair colors (sRGB), dark to light, and the reds. */
export const HAIR_COLORS = {
    black: 0x15110f,
    softBlack: 0x211a17,
    espresso: 0x2e211b,
    darkBrown: 0x412b1d,
    coolBrown: 0x54433a,
    chestnut: 0x643c25,
    lightBrown: 0x80603f,
    darkBlond: 0x9a7a4e,
    honey: 0xbd9358,
    blond: 0xd6b680,
    auburn: 0x6e2f1b,
    copper: 0xa34d24,
} as const;
export type HairColorName = keyof typeof HAIR_COLORS;

/**
 * How often each color is drawn by skin tone, light to dark: blonds and
 * copper on the lighter ones, black and the dark browns on every one.
 */
const COLOR_WEIGHTS: Record<HairColorName, readonly number[]> = {
    black: [4, 10, 22, 34, 48, 60],
    softBlack: [6, 12, 20, 26, 30, 28],
    espresso: [10, 16, 20, 18, 14, 10],
    darkBrown: [16, 18, 18, 12, 6, 2],
    coolBrown: [12, 10, 5, 2, 0, 0],
    chestnut: [12, 12, 8, 4, 1, 0],
    lightBrown: [11, 8, 3, 1, 0, 0],
    darkBlond: [10, 5, 1, 0, 0, 0],
    honey: [8, 4, 1, 1, 0, 0],
    blond: [5, 1, 0, 0, 0, 0],
    auburn: [5, 4, 2, 2, 1, 0],
    copper: [4, 1, 0, 0, 0, 0],
};

/** Lengths and fullness spread this far either side of the style's own. */
const LENGTH_SPREAD = 0.14;
const VOLUME_SPREAD = 0.1;
/** A color's own lightness spreads this far, so two of the same don't match. */
const COLOR_SPREAD = 0.12;

// cspell:ignore lowbias
/** `looks.ts`'s hash32 (lowbias32); here so the two files don't need each other. */
function hash(n: number): number {
    let x = n >>> 0;
    x ^= x >>> 16;
    x = Math.imul(x, 0x7feb352d);
    x ^= x >>> 15;
    x = Math.imul(x, 0x846ca68b);
    x ^= x >>> 16;
    return x >>> 0;
}
/** A number in 0 to 1 for `seed`, a different one for each `salt`. */
const draw = (seed: number, salt: number) =>
    hash(hash(seed) ^ salt) / 0x1_0000_0000;

/** The entry `u` (0 to 1) falls on, each taking its weight's share. */
function pick<T>(entries: readonly (readonly [T, number])[], u: number): T {
    let left = u * entries.reduce((sum, [, w]) => sum + w, 0);
    for (const [value, w] of entries) {
        if (left < w) return value;
        left -= w;
    }
    return entries[0][0];
}

/** How often each style is drawn on `frame` at tone `tone` (0 the lightest to 5). */
export const styleWeights = (
    frame: "feminine" | "masculine",
    tone: number,
): [HairStyle, number][] =>
    HAIR_STYLES.map((style) => {
        const [feminine, masculine, texture] = WEIGHTS[style];
        return [
            style,
            (frame === "feminine" ? feminine : masculine) *
                BY_TONE[texture][tone],
        ];
    });

/** A style for performer `id` from `among`, by the same weights as their own. */
export const drawHairStyle = (
    id: number,
    frame: "feminine" | "masculine",
    tone: number,
    among: readonly HairStyle[],
): HairStyle =>
    pick(
        styleWeights(frame, tone).filter(([style]) => among.includes(style)),
        draw(id, 0x3d4a90c7),
    );

const channel = (x: number) => Math.min(255, Math.max(0, Math.round(x)));
function lighter(color: number, by: number): number {
    const f = (shift: number) => channel(((color >> shift) & 255) * by);
    return (f(16) << 16) | (f(8) << 8) | f(0);
}

/** The natural color performer `id`'s hair is a shade of, at skin tone `tone`. */
export const hairColorFor = (id: number, tone: number): HairColorName =>
    pick(
        (Object.keys(HAIR_COLORS) as HairColorName[]).map(
            (n) => [n, COLOR_WEIGHTS[n][tone]] as const,
        ),
        draw(id, 0x2f6b9d11),
    );

/**
 * The hair performer `id` wears, for their body's `frame` and skin tone
 * `tone` (0 the lightest to 5): the same every time.
 */
export function hairFor(
    id: number,
    frame: "feminine" | "masculine",
    tone: number,
): Hair {
    const spread = (salt: number, by: number) =>
        1 + (draw(id, salt) * 2 - 1) * by;
    return {
        style: pick(styleWeights(frame, tone), draw(id, 0x51ed270b)),
        color: lighter(
            HAIR_COLORS[hairColorFor(id, tone)],
            spread(0x7c3a11e5, COLOR_SPREAD),
        ),
        length: spread(0x1b56c4e9, LENGTH_SPREAD),
        volume: spread(0x63d83595, VOLUME_SPREAD),
    };
}
