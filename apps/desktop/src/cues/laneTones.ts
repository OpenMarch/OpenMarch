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
