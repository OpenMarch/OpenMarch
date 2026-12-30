/**
 * The 3D View's quality tiers (docs/3d/fidelity.md §4, fork #1267 item 7):
 * what Low, Medium and High each draw, and which of those settings apply
 * live and which rebuild part of the scene. Pure: the scene reads it.
 *
 * Tiers change sharpness and density, never composition or color
 * (fidelity.md §3, principle 6): every tier has the blob shadows, the baked
 * occlusion, the detail maps, the lamps' glare and pools of light and the
 * haze, which cost next to nothing per frame (docs/3d/findings.md,
 * 2026-11-28 and 2026-11-29).
 *
 * | Setting            | Low          | Medium        | High          | Apply   |
 * | ------------------ | ------------ | ------------- | ------------- | ------- |
 * | Pixel ratio cap    | 1            | 1.5           | 2             | live    |
 * | Sun shadow         | off (blobs)  | ≤ 2048 texels | ≤ 4096 texels | live    |
 * | Bloom              | off          | off           | on            | live    |
 * | Lamp glare's halo  | its own      | its own       | the bloom's   | live    |
 * | Kit, crowd, bodies | low build    | high build    | high build    | rebuild |
 *
 * The build (`BuildQuality`, what kits, the crowd and the performers are
 * built at) is the only part that rebuilds. It follows the tier the viewer
 * chose, or the one Automatic opened on, never an automatic step
 * (`qualityLadder.ts`): Medium and High share a build, so switching between
 * them rebuilds nothing.
 */

export type View3dTier = "low" | "medium" | "high";

export const TIERS: readonly View3dTier[] = ["low", "medium", "high"];

/** What kits, the crowd and the performers are built at. */
export type BuildQuality = "low" | "high";

export interface TierSettings {
    /** Rebuild-class: the detail the scene is built at. */
    build: BuildQuality;
    /** The sun (and a kit's shadowed spots) cast a shadow map. */
    shadows: boolean;
    /** The sun's shadow map's long side, at most, texels. */
    shadowMapMax: number;
    /** The post pass blooms lamps, where the lighting asks for it. */
    bloom: boolean;
    /** The highest device pixel ratio drawn. */
    pixelRatioCap: number;
}

export const TIER_SETTINGS: Readonly<Record<View3dTier, TierSettings>> = {
    low: {
        build: "low",
        shadows: false,
        shadowMapMax: 0,
        bloom: false,
        pixelRatioCap: 1,
    },
    medium: {
        build: "high",
        shadows: true,
        shadowMapMax: 2048,
        bloom: false,
        pixelRatioCap: 1.5,
    },
    high: {
        build: "high",
        shadows: true,
        shadowMapMax: 4096,
        bloom: true,
        pixelRatioCap: 2,
    },
};

export function tierSettings(tier: View3dTier): TierSettings {
    return TIER_SETTINGS[tier];
}

/** The settings that apply without rebuilding anything. */
export const LIVE_SETTINGS = [
    "shadows",
    "shadowMapMax",
    "bloom",
    "pixelRatioCap",
] as const satisfies readonly (keyof TierSettings)[];

export type LiveSetting = (typeof LIVE_SETTINGS)[number];

export interface TierChange {
    /** Live settings that differ. */
    live: LiveSetting[];
    /** The build to rebuild at, or null when the build is unchanged. */
    rebuild: BuildQuality | null;
}

/** Splits a tier change into what applies live and what rebuilds. */
export function classifyTierChange(
    prev: View3dTier,
    next: View3dTier,
): TierChange {
    const a = TIER_SETTINGS[prev];
    const b = TIER_SETTINGS[next];
    return {
        live: LIVE_SETTINGS.filter((key) => a[key] !== b[key]),
        rebuild: a.build === b.build ? null : b.build,
    };
}

/**
 * Whether the sun casts a shadow map: only on a tier with shadows over a
 * high build, since a low build casts nothing (its kits clear `castShadow`),
 * so a map there would cost time and show nothing.
 */
export function drawsShadows(tier: View3dTier, build: BuildQuality): boolean {
    return TIER_SETTINGS[tier].shadows && build === "high";
}

export interface PixelRatioInputs {
    /** `window.devicePixelRatio`. */
    devicePixelRatio: number;
    tier: View3dTier;
    /** The Automatic ladder's render scale, 0..1 of the tier's ratio. */
    renderScale: number;
    /** The Resolution setting's cap (`renderPrefs.ts`). */
    resolutionCap: number;
    /** Battery saving draws at 1x. */
    onBattery: boolean;
}

/**
 * The pixel ratio to draw at: the screen's, between 1 and the tier's and the
 * Resolution setting's caps (1 on battery), times the render scale.
 */
export function pixelRatioFor({
    devicePixelRatio,
    tier,
    renderScale,
    resolutionCap,
    onBattery,
}: PixelRatioInputs): number {
    const device =
        Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
            ? devicePixelRatio
            : 1;
    const cap = onBattery
        ? 1
        : Math.min(TIER_SETTINGS[tier].pixelRatioCap, resolutionCap);
    const base = Math.max(1, Math.min(device, cap));
    const scale =
        Number.isFinite(renderScale) && renderScale > 0
            ? Math.min(1, renderScale)
            : 1;
    return base * scale;
}
