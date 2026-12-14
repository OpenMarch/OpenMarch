import type { FieldProperties, FieldTheme } from "@openmarch/core";
import {
    Mesh,
    MeshStandardMaterial,
    PlaneGeometry,
    type CanvasTexture,
} from "three";
import {
    DETAIL_SIZE,
    detailMaps,
    GROUND_LAYER,
    paintCanvasTexture,
    setGroundLayer,
} from "../environment";
import type { VenueParams } from "../types";
import {
    paintPlan,
    textureLayout,
    textureLongSide,
    type TextureLayout,
} from "./paint";
import {
    createPlanContext,
    type EndZoneStyle,
    type FieldCenterArt,
    type TurfColors,
    type FieldPlan,
    type FieldSurfaceStyle,
    type ImageSize,
} from "./plan";
import { planTarp } from "./tarpPlan";
import { planTheme } from "./themePlan";
import { withFootballEndZones } from "./regulation";
import { planTurf } from "./turfPlan";
import { applyTurfShader } from "./turfSheen";
import { applyLightPools, type LightPool } from "./lightPools";

/**
 * Field surface (P2.1, design.md section 4). Framework-free: three.js only
 * (ADR 0010 D-1), in meters with the field at z <= 0 (D-2).
 *
 * `buildFieldSurface` plans the field from `FieldProperties` with the same
 * semantics as the 2D field's plan (`fieldPlan.ts`), paints the plan into one
 * canvas texture and returns a plane covering `fieldFootprint` at
 * y = `FIELD_SURFACE_Y`. Styles: `turf` (stadium kits), `theme` (blank) and
 * `tarp` (gym). Tests call `setTexturePainting(false)` from the environment
 * module, and can paint a plan into any 2D context with `paintPlan`.
 */
export type {
    EndZoneStyle,
    FieldCenterArt,
    TurfColors,
    TurfMarks,
    TurfSurface,
    FieldPlan,
    FieldSurfaceStyle,
    PlanItem,
    FieldRole,
} from "./plan";
export { END_ZONE_STYLES } from "./plan";
export { paintPlan, textureLayout, textureLongSide } from "./paint";
export { venueFootprint, withFootballEndZones } from "./regulation";
export { lightPoolsOf, lampsToWorld, type LightPool } from "./lightPools";
export type { TextureLayout } from "./paint";

/** Height of the surface above the kits' ground and floors. */
export const FIELD_SURFACE_Y = 0.02;

/** An image the 2D canvas would show as the field background. */
export type FieldImage = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

export interface FieldSurfaceInput {
    fieldProperties: FieldProperties;
    /** Defaults to `fieldProperties.theme`. Only the `theme` style uses it fully. */
    theme?: FieldTheme;
    style: FieldSurfaceStyle;
    params: VenueParams;
    /** Turf end-zone paint; defaults to `solid`. */
    endZoneStyle?: EndZoneStyle;
    /** The venue's own midfield artwork, in place of the OpenMarch logo (turf). */
    centerArt?: FieldCenterArt;
    /** The venue's own grass colors, in place of the shared turf's (turf). */
    turf?: TurfColors;
    /** The show's field background image, if it has one. */
    image?: FieldImage | null;
    /** `renderer.capabilities.maxTextureSize`; 8192 px textures need >= 8192. */
    maxTextureSize?: number;
    /** Explicit texture long side (px), e.g. 2048 for a fast launch preview. */
    longSide?: number;
    /** Skip building/binding the procedural turf detail normal map (fast preview). */
    skipDetail?: boolean;
    /** Skip painting the soft-light noise grain (fast preview). */
    skipGrain?: boolean;
    /** Whether to repaint after DM Sans loads. Defaults to true. */
    waitForFonts?: boolean;
    /** `renderer.capabilities.getMaxAnisotropy()`; defaults to 16. */
    anisotropy?: number;
}

export interface FieldSurface {
    mesh: Mesh<PlaneGeometry, MeshStandardMaterial>;
    plan: FieldPlan;
    /** Resolves after the surface is repainted with the loaded web font. */
    ready: Promise<void>;
    /**
     * Paints the lamps' pools of light (`lightPools.ts`, world space) at
     * `level` (0 by day). Only turf has them; elsewhere it does nothing.
     */
    setLightPools(pools: readonly LightPool[], level: number): void;
    dispose(): void;
}

const ROUGHNESS: Record<FieldSurfaceStyle, number> = {
    turf: 0.95,
    theme: 0.9,
    tarp: 0.7,
};

export function imageSize(image: FieldImage): ImageSize {
    const natural =
        "naturalWidth" in image && image.naturalWidth > 0
            ? { width: image.naturalWidth, height: image.naturalHeight }
            : { width: image.width, height: image.height };
    return natural;
}

/** Plans a field surface without painting it. */
export function planField(input: FieldSurfaceInput): FieldPlan {
    const image =
        input.image && imageSize(input.image).width > 0
            ? imageSize(input.image)
            : null;
    // Stadium turf always shows a football field's end zones (see
    // `withFootballEndZones`); the other styles paint the grid as it is.
    const ctx = createPlanContext({
        fieldProperties:
            input.style === "turf"
                ? withFootballEndZones(input.fieldProperties)
                : input.fieldProperties,
        theme: input.theme ?? input.fieldProperties.theme,
        style: input.style,
        params: input.params,
        endZoneStyle: input.endZoneStyle,
        centerArt: input.centerArt,
        turf: input.turf,
        image,
    });
    if (input.style === "turf") planTurf(ctx);
    else if (input.style === "tarp") planTarp(ctx);
    else planTheme(ctx);
    return { style: input.style, footprint: ctx.footprint, items: ctx.items };
}

export function buildFieldSurface(input: FieldSurfaceInput): FieldSurface {
    const plan = planField(input);
    const f = plan.footprint;
    const targetLongSide =
        input.longSide !== undefined
            ? Math.min(input.longSide, textureLongSide(input.maxTextureSize))
            : textureLongSide(input.maxTextureSize);
    const layout = textureLayout(f, targetLongSide);
    const paintedPlan = input.skipGrain
        ? { ...plan, items: plan.items.filter((i) => i.type !== "grain") }
        : plan;
    let painted = false;
    const paint = (g: CanvasRenderingContext2D) => {
        painted = true;
        g.clearRect(0, 0, layout.width, layout.height);
        paintPlan(g, paintedPlan, layout, input.image);
    };
    const texture = paintCanvasTexture(layout.width, layout.height, paint, {
        anisotropy: input.anisotropy ?? 16,
    });
    const material = new MeshStandardMaterial({
        color: 0xffffff,
        map: texture,
        roughness: ROUGHNESS[input.style],
    });
    setGroundLayer(material, GROUND_LAYER.field);
    // Turf gets blade detail, and synthetic turf shades its 5-yard rolls by
    // the view (`turfSheen.ts`). The theme and tarp styles stay as painted
    // (docs/3d/fidelity.md section 1a).
    if (input.style === "turf")
        applyTurfShader(material, {
            synthetic: input.turf?.surface === "synthetic",
            detail: input.skipDetail
                ? null
                : (detailMaps("turf")?.normal ?? null),
            detailSize: DETAIL_SIZE.turf.normal,
        });
    // Night: the floodlights' pools of light, painted (`lightPools.ts`),
    // chained after the turf patch.
    const setLightPools =
        input.style === "turf" ? applyLightPools(material) : () => {};
    const geometry = new PlaneGeometry(f.maxX - f.minX, f.maxZ - f.minZ);
    const mesh = new Mesh(geometry, material);
    mesh.name = "fieldSurface";
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(
        (f.minX + f.maxX) / 2,
        FIELD_SURFACE_Y,
        (f.minZ + f.maxZ) / 2,
    );
    mesh.receiveShadow = true;
    mesh.userData.fieldStyle = input.style;

    let disposed = false;
    // A venue's artwork is lettered as well, so it waits for the font too.
    const hasText = plan.items.some(
        (i) => i.type === "text" || i.type === "art",
    );
    const ready =
        hasText && input.waitForFonts !== false
            ? waitForFieldFonts().then(() => {
                  if (!disposed && painted) repaint(texture, layout, paint);
              })
            : Promise.resolve();

    return {
        mesh,
        plan,
        ready,
        setLightPools,
        dispose() {
            disposed = true;
            texture.dispose();
            material.dispose();
            geometry.dispose();
        },
    };
}

function repaint(
    texture: CanvasTexture,
    layout: TextureLayout,
    paint: (g: CanvasRenderingContext2D) => void,
): void {
    const canvas = texture.image as HTMLCanvasElement;
    const g = canvas.getContext("2d");
    if (!g || canvas.width !== layout.width) return;
    paint(g);
    texture.needsUpdate = true;
}

/** Waits for DM Sans (design.md section 4); never rejects. */
export function waitForFieldFonts(): Promise<void> {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (!fonts || typeof fonts.load !== "function") return Promise.resolve();
    return Promise.all([
        fonts.load('700 64px "DM Sans"'),
        fonts.load('600 64px "DM Sans"'),
    ]).then(
        () => undefined,
        () => undefined,
    );
}
