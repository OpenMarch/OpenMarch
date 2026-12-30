/**
 * The color of each thing held, of on and off the field, and of each Position and Posture value:
 * the one table the cue lanes' bars, the cue tabs' legend dots and the field's pips are colored
 * from (docs/timeline/ui.md, UI-35, UI-36), so a color means the same wherever it shows.
 *
 * A tone is a theme color at a strength. `fill` is that as the class the app's own elements
 * take (written out, so Tailwind finds it); the field, which draws in WebGL, reads `color` and
 * `alpha` (`fieldPips.ts`). `laneTones.test.ts` holds the two to each other.
 */
import type { LaneTone } from "./kindRows";

/** The theme colors a tone is made of (`--color-<name>` in the theme) */
export type ToneColor = "accent" | "yellow" | "green" | "red" | "text";

export interface ToneFill {
    readonly color: ToneColor;
    /** How strong, from 0 to 1 */
    readonly alpha: number;
    readonly fill: string;
}

export const LANE_TONES: Readonly<Record<LaneTone, ToneFill>> = {
    flag: { color: "accent", alpha: 0.6, fill: "bg-accent/60" },
    rifle: { color: "yellow", alpha: 0.7, fill: "bg-yellow/70" },
    sabre: { color: "green", alpha: 0.7, fill: "bg-green/70" },
    winds: { color: "text", alpha: 0.2, fill: "bg-text/20" },
    battery: { color: "red", alpha: 0.3, fill: "bg-red/30" },
    none: { color: "text", alpha: 0.1, fill: "bg-text/10" },
    on: { color: "green", alpha: 0.4, fill: "bg-green/40" },
    // Hidden: faint stripes, as the field draws hidden ones faint
    off: {
        color: "text",
        alpha: 0.1,
        fill: "bg-text/10 bg-[repeating-linear-gradient(135deg,transparent_0_4px,color-mix(in_srgb,currentColor_18%,transparent)_4px_8px)]",
    },
    // Position and Posture (UI-36): a value's place in its group. The group's home value is the
    // plain gray a horn's bar is; the others take the lanes' own colors in order
    pose0: { color: "text", alpha: 0.2, fill: "bg-text/20" },
    pose1: { color: "accent", alpha: 0.6, fill: "bg-accent/60" },
    pose2: { color: "yellow", alpha: 0.7, fill: "bg-yellow/70" },
    pose3: { color: "green", alpha: 0.7, fill: "bg-green/70" },
    pose4: { color: "red", alpha: 0.4, fill: "bg-red/40" },
    pose5: { color: "text", alpha: 0.45, fill: "bg-text/45" },
};

/** Each tone's class: a lane's bar, or a legend dot */
export const LANE_FILL = Object.fromEntries(
    Object.entries(LANE_TONES).map(([tone, { fill }]) => [tone, fill]),
) as Readonly<Record<LaneTone, string>>;

/**
 * Each tone drawn pale: what a row's people hold, under the solid blocks of what they do
 * (docs/timeline/ui.md, UI-39). The same color as `LANE_TONES`, at about a third of its strength.
 */
export const LANE_PALE: Readonly<Record<LaneTone, string>> = {
    flag: "bg-accent/20",
    rifle: "bg-yellow/25",
    sabre: "bg-green/25",
    winds: "bg-text/8",
    battery: "bg-red/12",
    none: "bg-text/5",
    on: "bg-green/15",
    off: "bg-text/5 bg-[repeating-linear-gradient(135deg,transparent_0_4px,color-mix(in_srgb,currentColor_12%,transparent)_4px_8px)]",
    pose0: "bg-text/8",
    pose1: "bg-accent/20",
    pose2: "bg-yellow/25",
    pose3: "bg-green/25",
    pose4: "bg-red/15",
    pose5: "bg-text/15",
};

/** The tones bright enough in the dark theme that a label on them has to be dark to be read */
const BRIGHT: ReadonlySet<ToneColor> = new Set<ToneColor>(["yellow", "green"]);

/**
 * Each tone as a solid block that carries a label: what a row's people do (UI-39). `LANE_FILL`
 * with the label's color where the theme's own text color can't be read on it: the dark
 * theme's yellow and green are light, so a label on them is dark.
 */
export const LANE_SOLID = Object.fromEntries(
    Object.entries(LANE_TONES).map(([tone, { fill, color, alpha }]) => [
        tone,
        BRIGHT.has(color) && alpha >= 0.5
            ? `${fill} dark:text-text-invert`
            : fill,
    ]),
) as Readonly<Record<LaneTone, string>>;

/** Many parts, or cues too close to tell apart: stripes of no color of their own */
export const LANE_STRIPES =
    "bg-text/8 bg-[repeating-linear-gradient(135deg,transparent_0_4px,color-mix(in_srgb,currentColor_22%,transparent)_4px_8px)]";
