import { DOT_RADIUS } from "@/field/editor/hitTest";
import { LANE_TONES, type ToneColor } from "@/cues/laneTones";
import type { LaneTone } from "@/cues/kindRows";
import { dotSizes, ringReach } from "./selectionRing";

/**
 * The Equipment pip drawn beside a performer's dot while the Equipment tab is open
 * (docs/timeline/ui.md, UI-35): a small disc in the color of what a cue has them hold, the color
 * that cue's bar has in the lanes (`laneTones.ts`). The pips layer draws it.
 *
 * It sits down and to the left of the dot on screen, clear of the drill number (above the dot, or
 * to its right) and outside a selection ring, so it is never read as one. Its fill is the lane's
 * tone over the field's background, inside a rim of the same color, stronger and a little toward
 * the field's ink, so a pale tone still has an edge: a held "nothing" is a pale disc with a gray
 * rim, which reads as empty.
 *
 * In field units (a dot's radius is 5) while zoomed in: about half the dot. Zoomed out, the pip
 * keeps {@link MIN_PIP_PX} on screen, about the size of the dot at 100%, where a smaller one
 * would have no color left to read.
 */
/** The pip's radius, rim included: about half the dot's. */
const PIP_RADIUS = 2.6;
const RIM_WIDTH = 0.7;
/** On screen, CSS px: the smallest pip's radius, its rim, and the background edge round it. */
const MIN_PIP_PX = 2.75;
const MIN_RIM_PX = 0.9;
const HALO_PX = 1;
/** How much stronger than its fill a pip's rim is, and how far toward the field's ink. */
const RIM_ALPHA = 0.45;
const RIM_INK = 0.3;

/** The tones in the order the pips layer numbers them. */
export const PIP_TONES = Object.keys(LANE_TONES) as readonly LaneTone[];

/** The pip at a zoom, in field units. */
export type PipSizes = {
    /** From the dot's center to the pip's, for a round dot */
    reach: number;
    /** The same for a selected marcher: past their selection ring */
    selectedReach: number;
    /** The pip's radius, rim included */
    radius: number;
    rim: number;
    /** The background-colored edge round the pip */
    halo: number;
};

/** The pip's sizes at `zoom` (CSS px per field unit). */
export function pipSizes(zoom: number): PipSizes {
    const radius = Math.max(PIP_RADIUS, MIN_PIP_PX / zoom);
    const halo = HALO_PX / zoom;
    return {
        reach: DOT_RADIUS * dotSizes(zoom).scale + halo + radius,
        selectedReach: ringReach(zoom) + halo + radius,
        radius,
        rim: Math.max(RIM_WIDTH, MIN_RIM_PX / zoom),
        halo,
    };
}

type Rgb = { readonly r: number; readonly g: number; readonly b: number };

const over = (
    color: Rgb,
    alpha: number,
    under: Rgb,
): [number, number, number] => [
    (color.r * alpha + under.r * (1 - alpha)) / 255,
    (color.g * alpha + under.g * (1 - alpha)) / 255,
    (color.b * alpha + under.b * (1 - alpha)) / 255,
];

/**
 * Each tone's fill and rim on a field, 0 to 1, three numbers per tone in {@link PIP_TONES}'
 * order: the lane's color at the lane's strength over the field's `background` (the rim
 * {@link RIM_ALPHA} stronger and {@link RIM_INK} of the way to the ink). `colorOf` gives a theme color; the gray tones take the field's own
 * `ink`, since the field keeps its colors when the app goes dark. Pure.
 */
export function pipColors({
    colorOf,
    ink,
    background,
}: {
    colorOf: (color: Exclude<ToneColor, "text">) => Rgb;
    ink: Rgb;
    background: Rgb;
}): { fill: Float32Array; rim: Float32Array } {
    const fill = new Float32Array(PIP_TONES.length * 3);
    const rim = new Float32Array(PIP_TONES.length * 3);
    PIP_TONES.forEach((tone, i) => {
        const { color, alpha } = LANE_TONES[tone];
        const rgb = color === "text" ? ink : colorOf(color);
        const edge = {
            r: rgb.r + (ink.r - rgb.r) * RIM_INK,
            g: rgb.g + (ink.g - rgb.g) * RIM_INK,
            b: rgb.b + (ink.b - rgb.b) * RIM_INK,
        };
        fill.set(over(rgb, alpha, background), i * 3);
        rim.set(over(edge, Math.min(1, alpha + RIM_ALPHA), background), i * 3);
    });
    return { fill, rim };
}

/**
 * A theme color as the app shows it now (`--color-<name>`), read from the page. The browser
 * resolves it, whatever form the stylesheet writes it in (a hex, `rgb()`): the computed color of
 * an element is always `rgb(r, g, b)`.
 */
export function themeColor(name: Exclude<ToneColor, "text">): Rgb {
    const probe = document.createElement("span");
    probe.style.display = "none";
    probe.style.color = `var(--color-${name})`;
    document.body.appendChild(probe);
    const css = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g);
    probe.remove();
    return css && css.length >= 3
        ? { r: Number(css[0]), g: Number(css[1]), b: Number(css[2]) }
        : { r: 128, g: 128, b: 128 };
}
