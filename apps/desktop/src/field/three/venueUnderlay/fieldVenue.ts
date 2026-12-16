import type { FieldProperties, FieldTheme } from "@openmarch/core";
import type {
    FieldPlan,
    FieldRole,
    FieldSurfaceStyle,
    PlanItem,
} from "@/view3d/core/field";
import { TURF } from "@/view3d/core/field/turfPlan";
import {
    NOTHING_PAINTED,
    type PaintedMarking,
    type PaintedMarkings,
} from "@/field/fieldPlan";
import { turfHashRows } from "@/view3d/core/field/turfPlan";
import {
    useUiSettingsStore,
    type FieldVenueAround,
    type FieldVenueLook,
} from "@/stores/UiSettingsStore";

/**
 * The venue on the 2D field (fork #1207): the 3D View's field surface, top
 * down, under the 2D grid, washed toward the field's background so the grid
 * and the marchers stay the main layer.
 */

/** How a look paints the venue, for the layer's shader. */
export interface VenueLook {
    /** Share of venue color mixed into the background (0 = background only). */
    amount: number;
    /** Saturation kept, 0..1. */
    saturation: number;
    /** Extra contrast for detail against the turf base: stripes, logo, end zones. */
    detail: number;
    /** Markings only: the logo and end zones as faint grey ink, no turf. */
    ink: boolean;
    /**
     * Paints the venue's own markings: its yard lines, hashes, numbers and arrows. The 2D grid
     * leaves out what the venue paints (`venuePaintedMarkings`) and draws the rest in light ink.
     */
    keepMarkings: boolean;
    /** Share of color for the stands around the field. */
    aroundAmount: number;
}

export const VENUE_LOOKS: Readonly<
    Record<Exclude<FieldVenueLook, "off">, VenueLook>
> = {
    faint: {
        amount: 0.17,
        saturation: 0.5,
        detail: 0.35,
        ink: false,
        keepMarkings: false,
        aroundAmount: 0.22,
    },
    soft: {
        amount: 0.38,
        saturation: 0.7,
        detail: 0.45,
        ink: false,
        keepMarkings: false,
        aroundAmount: 0.42,
    },
    markings: {
        amount: 0.2,
        saturation: 0,
        detail: 0,
        ink: true,
        keepMarkings: false,
        aroundAmount: 0.18,
    },
    full: {
        amount: 0.88,
        saturation: 0.9,
        detail: 0,
        ink: false,
        keepMarkings: true,
        aroundAmount: 0.8,
    },
};

/**
 * The look's numbers, or null when the venue is off. A Field only venue (the
 * theme's surface) has nothing to show, so the look, kept for every show, is
 * off there.
 */
export function venueLook(
    look: FieldVenueLook | undefined,
    style: FieldSurfaceStyle,
): VenueLook | null {
    return !look || look === "off" || !venueShows(style)
        ? null
        : VENUE_LOOKS[look];
}

/** False for a Field only venue, which has no surface of its own to show. */
export function venueShows(style: FieldSurfaceStyle): boolean {
    return style !== "theme";
}

/** What's drawn around the field: only stadium turf has an edge; elsewhere it's none. */
export function venueAround(
    around: FieldVenueAround | undefined,
    style: FieldSurfaceStyle,
): FieldVenueAround {
    const value = around ?? "edge";
    return value === "edge" && style !== "turf" ? "field" : value;
}

/** Roles the 2D grid draws itself; doubled lines a pixel apart look broken. */
const MARKINGS: ReadonlySet<FieldRole> = new Set<FieldRole>([
    "grid",
    "halfLine",
    "yardLine",
    "yLine",
    "hash",
    "tick",
    "dot",
    "border",
    "yardNumber",
    "arrow",
    "grain",
]);
/** Markings only: end zones as a light tint, the logo and lettering as ink. */
const INK_ZONES: ReadonlySet<FieldRole> = new Set<FieldRole>([
    "endZone",
    "endZoneHatch",
    "endZoneFade",
    "endZoneBorder",
]);
const INK_MARKS: ReadonlySet<FieldRole> = new Set<FieldRole>([
    "centerLogo",
    "endZoneText",
    "tarpArt",
    "image",
]);

/**
 * The plan's items a look paints, in passes: each pass is painted at its
 * alpha, in order. Markings only paints end zones lightly, then the logo and
 * lettering; Faint and Soft paint everything but what the 2D grid draws, and
 * Full color paints it all (the grid then leaves out what it paints).
 */
export function venuePasses(
    plan: FieldPlan,
    look: VenueLook,
): { items: PlanItem[]; alpha: number }[] {
    if (look.ink)
        return [
            {
                items: plan.items.filter((i) => INK_ZONES.has(i.role)),
                alpha: 0.35,
            },
            {
                items: plan.items.filter((i) => INK_MARKS.has(i.role)),
                alpha: 1,
            },
        ];
    return [
        {
            items: look.keepMarkings
                ? plan.items
                : plan.items.filter((i) => !MARKINGS.has(i.role)),
            alpha: 1,
        },
    ];
}

const VENUE_MARKINGS: readonly PaintedMarking[] = [
    "yardLine",
    "yLine",
    "yardNumber",
    "border",
];

/**
 * The markings the look paints from the venue, which the 2D grid then leaves out
 * (`planField2d`'s `painted`): in Full color, each one the venue's surface has. Stadium turf
 * paints its yard lines, hashes, numbers and border, so the grid keeps only its step grid, labels
 * and any reference hash the turf skips; a tarp paints only its edge, marks and dots, so the grid
 * keeps its lines and numbers.
 */
export function venuePaintedMarkings(
    plan: FieldPlan,
    look: VenueLook,
    fieldProperties: FieldProperties,
): PaintedMarkings {
    if (!look.keepMarkings || look.ink) return NOTHING_PAINTED;
    const roles = new Set<FieldRole>(plan.items.map((i) => i.role));
    return {
        kinds: new Set(VENUE_MARKINGS.filter((m) => roles.has(m))),
        hashRows: new Set(
            roles.has("hash")
                ? turfHashRows(fieldProperties.yCheckpoints).map(
                      (c) => c.stepsFromCenterFront,
                  )
                : [],
        ),
    };
}

/** The color most of the surface is (its background rect), as 0..1 RGB. */
export function planBaseColor(plan: FieldPlan): [number, number, number] {
    const background = plan.items.find(
        (i): i is Extract<PlanItem, { color: string }> =>
            i.role === "background" && "color" in i,
    );
    return hexToRgb(background?.color) ?? [0.24, 0.48, 0.2];
}

export function hexToRgb(
    color: string | undefined,
): [number, number, number] | null {
    const m = /^#?([0-9a-f]{6})$/i.exec(color?.trim() ?? "");
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Roughly the color the look paints the field's background: what the order
 * lanes measure their contrast against (`makeFloorSampler`), 0..255.
 */
export function washedColor(
    background: { r: number; g: number; b: number },
    base: [number, number, number],
    look: VenueLook,
): { r: number; g: number; b: number } {
    if (look.ink) return background;
    const l = 0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2];
    const mixed = base.map((c) => (l + (c - l) * look.saturation) * 255) as [
        number,
        number,
        number,
    ];
    const bg = [background.r, background.g, background.b];
    const out = bg.map((b, i) => b + (mixed[i] - b) * look.amount);
    return { r: out[0], g: out[1], b: out[2] };
}

/** A 0..1 RGB color, as the layer's shader takes it. */
export type Rgb = [number, number, number];

/** How the layer's shader washes a surface (`VenueUnderlayLayer`'s fragment shader). */
export interface Wash {
    amount: number;
    saturation: number;
    detail: number;
    ink: boolean;
    /** What the wash fades toward on the field. */
    background: Rgb;
    /**
     * What it fades toward past the field. In dark mode that's the page the turf edge feathers
     * into (#1228): the field's own background is the show's theme, light even in dark mode, so
     * turf washed toward it glows against a dark page. In light mode it stays the field's.
     */
    edgeBackground: Rgb;
}

/**
 * The field surface's wash: toward the field's background, and in dark mode toward the page
 * past the field. Light mode keeps the field's background all the way out, as before #1228.
 */
export function fieldWash(
    look: VenueLook,
    fieldBackground: { r: number; g: number; b: number },
    page: Rgb,
    dark: boolean,
): Wash {
    const background: Rgb = [
        fieldBackground.r / 255,
        fieldBackground.g / 255,
        fieldBackground.b / 255,
    ];
    return {
        amount: look.amount,
        saturation: look.saturation,
        detail: look.detail,
        ink: look.ink,
        background,
        edgeBackground: dark ? page : background,
    };
}

/** The stands' wash: toward the page everywhere, grey under Markings only. */
export function standsWash(look: VenueLook, page: Rgb): Wash {
    return {
        amount: look.aroundAmount,
        saturation: look.ink ? 0 : look.saturation,
        detail: 0,
        ink: false,
        background: page,
        edgeBackground: page,
    };
}

/**
 * What the wash fades toward at `outside`: 0 on the field's line and 1 a short way past it (the
 * layer's `EDGE_EASE`), eased between so there's no hard seam at the line. The shader's `washBg`
 * does the same per pixel.
 */
export function washBackground(wash: Wash, outside: number): Rgb {
    const t = Math.min(Math.max(outside, 0), 1);
    const s = t * t * (3 - 2 * t);
    return wash.background.map(
        (c, i) => c + (wash.edgeBackground[i] - c) * s,
    ) as Rgb;
}

const WHITE = (a: number) => ({ r: 255, g: 255, b: 255, a });

/**
 * The field with its lines and labels in light ink, for the Full color look,
 * where the turf is dark. Only the 2D grid's drawing uses it; the show's theme
 * is unchanged.
 */
export function withLightLines<T extends { theme: FieldTheme }>(field: T): T {
    return Object.assign(
        Object.create(Object.getPrototypeOf(field) as object) as T,
        field,
        {
            theme: {
                ...field.theme,
                primaryStroke: WHITE(0.95),
                secondaryStroke: WHITE(0.55),
                tertiaryStroke: WHITE(0.25),
                fieldLabel: WHITE(0.9),
            },
        },
    );
}

/** The color under a venue style before the wash: turf green, a tarp's navy, or the theme's. */
export function styleBaseColor(
    style: FieldSurfaceStyle,
    background: { r: number; g: number; b: number },
): [number, number, number] {
    if (style === "turf") return hexToRgb(TURF.base) ?? [0.24, 0.48, 0.2];
    if (style === "tarp") return [0.07, 0.08, 0.2];
    return [background.r / 255, background.g / 255, background.b / 255];
}

/** Picks a look (or off), remembering a look for Show venue on field. */
export function setFieldVenue(look: FieldVenueLook): void {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({
        ...uiSettings,
        fieldVenue: look,
        ...(look === "off" ? {} : { fieldVenueLast: look }),
    });
}
