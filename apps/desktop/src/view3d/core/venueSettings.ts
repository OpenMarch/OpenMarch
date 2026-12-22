/**
 * The show's 3D View venue settings (ADR 0010 D-5, docs/3d/design.md §3).
 *
 * Plain TypeScript and zod only: this module lives under `view3d/core/`, so it
 * must not import React, React Three Fiber, drei, Electron or the database.
 */
import * as z from "zod";
import { fieldFootprint, type FieldProperties } from "@openmarch/core";
import { ft } from "./environment/units";
import type {
    FieldFootprint,
    LightingPreset,
    VenueKitId,
    VenueParams,
} from "./types";
import {
    GUARD_UNIFORM_PRESET_IDS,
    UNIFORM_PRESET_IDS,
} from "./marchers/uniformPresets";
import {
    FINISHES,
    TUBA_MODELS,
    type Finish,
    type TubaModelId,
} from "./instruments/catalog";

/** The brass finish a show's settings name; lacquer when they name none. */
export const brassFinishOf = (value: unknown): Finish =>
    FINISHES.includes(value as Finish) ? (value as Finish) : "brass";

/** The Tuba section's horn a show's settings name; marching tubas by default. */
export const tubaModelOf = (value: unknown): TubaModelId =>
    TUBA_MODELS.includes(value as TubaModelId)
        ? (value as TubaModelId)
        : "contra";

export const VENUE_SETTINGS_VERSION = 1;

export const VENUE_KIT_IDS = [
    "hs",
    "bighs",
    "college",
    "pro",
    "markDiesel",
    "nightpound",
    "gym",
    "arena",
    "blank",
] as const satisfies readonly VenueKitId[];

export const LIGHTING_PRESETS = [
    "day",
    "dusk",
    "night",
    "roofClosed",
    "house",
    "show",
] as const satisfies readonly LightingPreset[];

/** "#rrggbb" */
const hexColorSchema = z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Expected a "#rrggbb" color');

export const venueParamsSchema = z.object({
    homeColor: hexColorSchema,
    awayColor: hexColorSchema,
    endZoneText: z.string(),
    endZoneColor: hexColorSchema,
});

/** Version 1 of the venue JSON stored in `view3d_venue.json_data`. */
export const venueSettingsSchema = z.object({
    version: z.literal(VENUE_SETTINGS_VERSION),
    kit: z.enum(VENUE_KIT_IDS),
    lighting: z.enum(LIGHTING_PRESETS),
    crowd: z.boolean(),
    params: venueParamsSchema,
    /**
     * The built-in uniform preset the band wears
     * (`marchers/uniformPresets.ts`); absent means West Point. Added
     * 2026-10-16 without a version bump: older builds ignore it.
     */
    uniforms: z.enum(UNIFORM_PRESET_IDS).optional(),
    /** The preset the guard wears, as `uniforms`; absent means Royal Sash. */
    guardUniforms: z.enum(GUARD_UNIFORM_PRESET_IDS).optional(),
    /**
     * The brass line's finish: clear gold lacquer ("brass") or silver
     * plate; absent means lacquer. Added 2026-11-09 without a version
     * bump, like `uniforms`: older builds ignore it.
     */
    brassFinish: z.enum(FINISHES).optional(),
    /**
     * What the Tuba section carries: marching tubas on the shoulder
     * ("contra") or sousaphones; absent means marching tubas. Added
     * 2026-11-09 without a version bump.
     */
    tuba: z.enum(TUBA_MODELS).optional(),
    /**
     * The shape of the guard's 6 ft flag silks (`sizes/silkShapes.ts`);
     * absent means the plain rectangle. Added 2026-11-15 (fork #973)
     * without a version bump, like `brassFinish`. A plain string, read
     * through `silkShapeOf`, so a shape a later build adds falls back to the
     * rectangle here instead of failing the whole venue.
     */
    silkShape: z.string().max(64).optional(),
    /**
     * The `view3d_silk_artwork` row the guard's flag silks are painted with
     * at the start of the show; absent means no Artwork. Added 2026-11-15
     * (fork #973) without a version bump.
     */
    silkArtwork: z.number().int().positive().optional(),
    /**
     * Whose lines a venue with a field of its own (`KITS_WITH_OWN_FIELD`)
     * paints: the show's field ("show") or the stadium's real ones
     * ("stadium"); absent means the show's. Added 2026-11-23 without a
     * version bump, like `brassFinish`: older builds ignore it.
     */
    fieldLines: z.enum(["show", "stadium"]).optional(),
    /**
     * The flats uniform the band wears in place of its preset
     * (`marchers/uniformArtwork.ts`, docs/3d/uniform-artwork.md); absent
     * means the preset. A string names a built-in flats uniform (only the
     * sample, "sample", offered with Custom uniforms (preview) on) or the show's imported
     * uniform, a show asset of kind `uniform`, as `library:<id>@<version
     * hash>` (fork #1257, `src/showAssets/ref.ts`). Numbers are kept so a
     * value an earlier preview wrote still parses, and name nothing. Read
     * through `flatsArtworkOf`: a value this build doesn't know falls back to
     * the preset instead of failing the whole venue. Added 2026-11-24 without
     * a version bump (ADR 0010 D-5): older builds ignore it, and drop it if
     * they save a venue change. A value that doesn't parse (too long, the
     * wrong type) is dropped on its own, so it never resets the rest of the
     * venue.
     */
    uniformArtwork: z
        .union([z.string().min(1).max(200), z.number().int().positive()])
        .optional()
        .catch(undefined),
    /**
     * The mode the band wears its imported uniform in, for the whole show
     * (a mode id of the pack `uniformArtwork` names; format version 3, step 5
     * of fork #1257). Absent, or naming no mode that pack has, means its
     * default mode (the first). A Uniform cue will pick a mode from a count on
     * once fork #976 lands; until then this is the only switch. Added
     * 2026-11-24 without a version bump: older builds ignore it (and refuse
     * a pack with modes as newer). A value that doesn't parse is dropped on
     * its own.
     */
    uniformMode: z
        .string()
        .regex(/^[a-z0-9][a-z0-9-]{0,31}$/)
        .optional()
        .catch(undefined),
    /**
     * How each group wears its hair where no hat covers it
     * (`marchers/hair/choice.ts`): "varied", "up", "down" or one style for
     * everyone; absent means varied. Added 2026-12-22 without a version bump:
     * older builds ignore it, and drop it if they save a venue change. Plain
     * strings, read through `hairChoiceOf`, so a style a later build adds
     * reads as varied here instead of failing the whole venue.
     */
    hair: z
        .object({
            guard: z.string().max(32).optional(),
            frontEnsemble: z.string().max(32).optional(),
            band: z.string().max(32).optional(),
        })
        .optional()
        .catch(undefined),
});

export type VenueSettings = z.infer<typeof venueSettingsSchema>;

export type FieldLines = NonNullable<VenueSettings["fieldLines"]>;

/**
 * Venues with a football field of their own, painted from the stadium's
 * turf drawings (`KIT_OWN_FIELD`): they never shrink to the show's field,
 * lay a floor on their turf as a tarp, and can paint their own lines in
 * place of the show's (`fieldLines`).
 */
export const KITS_WITH_OWN_FIELD: readonly VenueKitId[] = ["markDiesel"];

/** The lines a venue paints: the stadium's only where it has its own. */
export function fieldLinesFor(
    kit: VenueKitId,
    fieldLines: FieldLines | undefined,
): FieldLines {
    return KITS_WITH_OWN_FIELD.includes(kit) && fieldLines === "stadium"
        ? "stadium"
        : "show";
}

// Compile-time checks that the schema matches the shared contracts in types.ts.
type Equals<A, B> =
    (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
        ? true
        : false;
const _kitIdsMatch: Equals<VenueSettings["kit"], VenueKitId> = true;
const _lightingMatches: Equals<VenueSettings["lighting"], LightingPreset> =
    true;
const _paramsMatch: Equals<VenueSettings["params"], VenueParams> = true;
void _kitIdsMatch;
void _lightingMatches;
void _paramsMatch;

export const DEFAULT_VENUE_PARAMS: Readonly<VenueParams> = Object.freeze({
    homeColor: "#6442ff",
    awayColor: "#c23b3b",
    endZoneText: "OPENMARCH",
    endZoneColor: "#6442ff",
});

/**
 * Params a kit starts with instead of `DEFAULT_VENUE_PARAMS`: a venue with
 * a name of its own paints that name, in its own colors, until the show
 * chooses otherwise. (Mark Diesel's match `DIESEL_VENUE_PARAMS` in the kit.)
 */
export const KIT_VENUE_PARAMS: Readonly<
    Partial<Record<VenueKitId, Readonly<VenueParams>>>
> = {
    markDiesel: Object.freeze({
        homeColor: "#6442ff",
        awayColor: "#c23b3b",
        endZoneText: "OPENMARCH",
        endZoneColor: "#6442ff",
    }),
};

/** The params a kit starts with. */
export function defaultParamsForKit(kit: VenueKitId): VenueParams {
    return { ...(KIT_VENUE_PARAMS[kit] ?? DEFAULT_VENUE_PARAMS) };
}

/**
 * The params after switching kits: a show that never changed the old kit's
 * starting params gets the new kit's; one that chose its own keeps them.
 */
export function paramsForKitSwitch(
    from: VenueKitId,
    to: VenueKitId,
    params: VenueParams,
): VenueParams {
    const start = defaultParamsForKit(from);
    const untouched = (Object.keys(start) as (keyof VenueParams)[]).every(
        (key) => params[key] === start[key],
    );
    return untouched ? defaultParamsForKit(to) : params;
}

/**
 * The lighting presets each kit supports and its default (design.md §6).
 * Kit builders should report the same lists in `KitResult.lightingPresets`.
 */
export const KIT_LIGHTING: Readonly<
    Record<
        VenueKitId,
        {
            readonly presets: readonly LightingPreset[];
            readonly defaultLighting: LightingPreset;
        }
    >
> = {
    hs: { presets: ["day", "dusk", "night"], defaultLighting: "day" },
    bighs: { presets: ["day", "dusk", "night"], defaultLighting: "night" },
    college: { presets: ["day", "dusk", "night"], defaultLighting: "night" },
    pro: {
        presets: ["day", "night", "roofClosed"],
        defaultLighting: "roofClosed",
    },
    markDiesel: {
        presets: ["roofClosed", "day", "night"],
        defaultLighting: "roofClosed",
    },
    nightpound: { presets: ["show", "house"], defaultLighting: "show" },
    gym: { presets: ["house", "show"], defaultLighting: "house" },
    arena: { presets: ["house", "show"], defaultLighting: "show" },
    blank: { presets: ["day", "dusk", "night"], defaultLighting: "day" },
};

/**
 * Returns `lighting` if the kit supports it, otherwise the kit's default.
 */
export function lightingForKit(
    kit: VenueKitId,
    lighting: LightingPreset,
): LightingPreset {
    const { presets, defaultLighting } = KIT_LIGHTING[kit];
    return presets.includes(lighting) ? lighting : defaultLighting;
}

/** The settings for a kit with its default lighting and default params. */
export function defaultVenueForKit(kit: VenueKitId): VenueSettings {
    return {
        version: VENUE_SETTINGS_VERSION,
        kit,
        lighting: KIT_LIGHTING[kit].defaultLighting,
        crowd: true,
        params: defaultParamsForKit(kit),
    };
}

/**
 * Venues built round a floor of fixed size, in meters: `width` along the
 * front sideline, `depth` front to back. Only a field that fits inside it
 * can be shown there.
 *
 * Nightpound's is the WGI World Championships competition area at UD Arena
 * in Dayton, 106 ft by 78 ft, which is also the largest area WGI rules
 * allow anywhere (research in docs/3d/nightpound.md).
 */
export const KIT_FIXED_FLOOR: Readonly<
    Partial<
        Record<VenueKitId, { readonly width: number; readonly depth: number }>
    >
> = {
    nightpound: { width: ft(106), depth: ft(78) },
};

/**
 * Venues modeled on a real building at its real size, with the field or
 * floor they're built round. The venue picker lists them apart from the
 * venues that are sized to the show's field, and shows their size.
 */
export const REAL_VENUES: Readonly<
    Partial<
        Record<
            VenueKitId,
            {
                readonly surface: "field" | "floor";
                readonly width: number;
                readonly depth: number;
            }
        >
    >
> = {
    // Built round a football field with end zones (`fixedFieldFootprint`).
    markDiesel: { surface: "field", width: ft(360), depth: ft(160) },
    nightpound: { surface: "floor", width: ft(106), depth: ft(78) },
};

/** Whether a venue is a real building (`REAL_VENUES`) or sized to the show's field. */
export type VenueKind = "fitted" | "real";

export function venueKind(kit: VenueKitId): VenueKind {
    return REAL_VENUES[kit] ? "real" : "fitted";
}

/** The venue a show sees when its field doesn't fit its own venue's floor. */
export const KIT_FIXED_FLOOR_FALLBACK: VenueKitId = "arena";

/** Leeway for rounding in field sizes: a centimeter. */
const FIT_TOLERANCE = 0.01;

/** Whether a field fits the kit's floor. Kits without a fixed floor fit any field. */
export function kitFitsField(
    kit: VenueKitId,
    footprint: FieldFootprint,
): boolean {
    const floor = KIT_FIXED_FLOOR[kit];
    if (!floor) return true;
    return (
        footprint.maxX - footprint.minX <= floor.width + FIT_TOLERANCE &&
        footprint.maxZ - footprint.minZ <= floor.depth + FIT_TOLERANCE
    );
}

/**
 * The kit the 3D View builds for a show: its chosen kit, or the indoor
 * arena when the field is too big for a fixed-floor venue (the field changed
 * after the venue was chosen).
 */
export function kitForField(
    kit: VenueKitId,
    footprint: FieldFootprint,
): VenueKitId {
    return kitFitsField(kit, footprint) ? kit : KIT_FIXED_FLOOR_FALLBACK;
}

/** The parts of FieldProperties the default venue depends on. */
export type VenueFieldInfo = Pick<
    FieldProperties,
    "name" | "useHashes" | "yCheckpoints"
>;

export type FieldFamily = "football" | "grid" | "other";

/**
 * Classifies a field as football, a grid (indoor or SoundSport floor) or
 * something else. Works for the built-in templates and for custom fields
 * derived from them.
 */
export function fieldFamily(field: VenueFieldInfo): FieldFamily {
    const name = field.name.toLowerCase();
    if (name.includes("football")) return "football";
    if (/indoor|soundsport|sound sport|grid|gym/.test(name)) return "grid";

    // Grid templates name their front and back checkpoints "Front edge" and
    // "Back edge"; football templates use sidelines and hashes.
    const yNames = new Set(
        field.yCheckpoints.map((checkpoint) => checkpoint.name.toLowerCase()),
    );
    if (yNames.has("front edge") && yNames.has("back edge")) return "grid";
    if (field.useHashes || yNames.has("front sideline")) return "football";
    return "other";
}

const KIT_FOR_FAMILY: Readonly<Record<FieldFamily, VenueKitId>> = {
    football: "hs",
    grid: "gym",
    other: "blank",
};

/**
 * The venue a show uses when it has no `view3d_venue` row: `hs` for football
 * fields, `gym` for grid, indoor and SoundSport floors, `blank` otherwise.
 */
export function defaultVenueForField(field: VenueFieldInfo): VenueSettings {
    return defaultVenueForKit(KIT_FOR_FAMILY[fieldFamily(field)]);
}

/**
 * Validates venue settings and moves lighting the kit doesn't support to the
 * kit's default. Throws a ZodError if the value doesn't match the schema.
 */
export function parseVenueSettings(value: unknown): VenueSettings {
    const settings = venueSettingsSchema.parse(value);
    return {
        ...settings,
        lighting: lightingForKit(settings.kit, settings.lighting),
    };
}

/**
 * Like {@link parseVenueSettings}, but takes the stored JSON text and returns
 * `undefined` instead of throwing when it is malformed or invalid.
 */
export function parseVenueSettingsJson(
    json: string,
): VenueSettings | undefined {
    let raw: unknown;
    try {
        raw = JSON.parse(json);
    } catch {
        return undefined;
    }
    const result = venueSettingsSchema.safeParse(raw);
    if (!result.success) return undefined;
    return {
        ...result.data,
        lighting: lightingForKit(result.data.kit, result.data.lighting),
    };
}

/**
 * The kit a show's venue shows as, in the 3D View and on the 2D field
 * (`kitForField`): the saved kit, or the fallback when the show's field has
 * outgrown its fixed floor. Before the field loads, the saved kit.
 */
export function shownKit(
    kit: VenueKitId,
    fieldProperties: FieldProperties | undefined,
): VenueKitId {
    return fieldProperties
        ? kitForField(kit, fieldFootprint(fieldProperties))
        : kit;
}
