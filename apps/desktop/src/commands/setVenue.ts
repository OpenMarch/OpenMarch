import { z } from "zod";
import { fieldFootprint, type FieldProperties } from "@openmarch/core";
import { queryClient } from "@/global/queryClient";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { getFieldPropertiesInTransaction } from "@/db-functions/fieldEdits";
import { getShowAssets } from "@/db-functions/showAssets";
import {
    getVenueSettings,
    updateVenueSettingsInTransaction,
} from "@/db-functions/view3dVenue";
import { venueSettingsKeys } from "@/hooks/queries/useVenueSettings";
import {
    uniformEntryOf,
    uniformPackEntries,
    uniformPackModes,
} from "@/hooks/queries/useUniformPack";
import { parseShowAssetRef, showAssetRefValue } from "@/showAssets/ref";
import {
    applyVenueChange,
    venueChanged,
    type VenueChange,
} from "@/view3d/core/venueChange";
import {
    END_ZONE_TEXT_MAX,
    KIT_LIGHTING,
    KITS_WITH_OWN_FIELD,
    KITS_WITHOUT_END_ZONES,
    KITS_WITHOUT_STANDS,
    LIGHTING_PRESETS,
    VENUE_KIT_IDS,
    hexColorSchema,
    kitFitsField,
    type VenueSettings,
} from "@/view3d/core/venueSettings";
import {
    GUARD_UNIFORM_PRESET_IDS,
    UNIFORM_PRESET_IDS,
    type UniformPresetId,
} from "@/view3d/core/marchers/uniformPresets";
import {
    flatsArtworkOf,
    isUniformPackValue,
    type FlatsArtworkKey,
} from "@/view3d/core/marchers/uniformArtwork";
import { FINISHES, TUBA_MODELS } from "@/view3d/core/instruments/catalog";
import type { VenueKitId } from "@/view3d/core/types";
import { useCustomUniformsStore } from "@/view3d/window/uniformArtworkPreview";
import { refused, succeed } from "./runCommand";
import { NothingChanged, planAndWrite, summaryOf } from "./writeStep";
import type { CommandRefusal } from "./result";
import type { CommandDefinition } from "./types";

/**
 * **Set the 3D look** (agent gap audit V1): the show's venue, lighting, crowd, end zones and
 * uniforms, as the 3D View's settings set them, as one undo step in `view3d_venue`'s history. Each
 * choice goes through `applyVenueChange`, as the person's controls do (`useVenueRequest`), and is
 * checked against what those controls offer here. Agents never fetch files: a uniform has to be in
 * the show already. `get_3d_setup` (`agents/tools/view3dTools.ts`) reads the same fields.
 */

// lowercase, as the color fields commit it
const color = hexColorSchema.toLowerCase();

/** A nested choice that names at least one thing */
const someOf = <T extends z.ZodRawShape>(shape: T) =>
    z
        .object(shape)
        .strict()
        .refine((o) => Object.keys(o).length > 0, "give at least one")
        .optional();

const params = z
    .object({
        venue: z.enum(VENUE_KIT_IDS).optional(),
        lighting: z
            .enum(LIGHTING_PRESETS)
            .optional()
            .describe("One of the venue's presets; get_3d_setup lists them."),
        field_lines: z
            .enum(["show", "stadium"])
            .optional()
            .describe(
                `Venues with a field of their own (${KITS_WITH_OWN_FIELD.join(", ")}): paint the show's lines, or the stadium's.`,
            ),
        crowd: z.boolean().optional().describe("Whether the stands are full."),
        crowd_colors: someOf({
            home: color.optional(),
            away: color.optional(),
        }).describe("While the crowd is on."),
        end_zones: someOf({
            text: z.string().trim().max(END_ZONE_TEXT_MAX).optional(),
            color: color.optional(),
        }).describe("The end zones' lettering and color; outdoor venues."),
        band_uniform: z
            .string()
            .min(1)
            .max(200)
            .optional()
            .describe(
                `A built-in uniform (${UNIFORM_PRESET_IDS.join(", ")}), "sample" for the sample flats uniform, or one of the show's imported uniforms by the name or value get_3d_setup lists. Custom uniforms only while the person has them on.`,
            ),
        uniform_mode: z
            .string()
            .min(1)
            .max(32)
            .optional()
            .describe(
                "Band wears: a mode of the imported uniform the band wears, by id, when it has two or more; get_3d_setup lists them.",
            ),
        guard_uniform: z.enum(GUARD_UNIFORM_PRESET_IDS).optional(),
        brass: z.enum(FINISHES).optional().describe("The brass line's finish."),
        tuba: z
            .enum(TUBA_MODELS)
            .optional()
            .describe("What the Tuba section carries."),
    })
    .strict();

export type SetVenueParams = z.infer<typeof params>;

type Refused = { refusal: CommandRefusal };

/**
 * The one refusal for a choice the 3D View doesn't offer here. `choices` go in the reason, so only
 * the app's own ids; `expected` may add the show's uniform names (text people wrote)
 */
const notOffered = (
    key:
        | "notOffered"
        | "tooBig"
        | "notHere"
        | "notInShow"
        | "sameName"
        | "noModes"
        | "customOff"
        | "crowdOff",
    param: string,
    choices: readonly string[] = [],
    expected: readonly string[] = choices,
): Refused =>
    refused(
        "invalid_params",
        `commands.setVenue.${key}`,
        {
            param,
            ...(expected.length ? { expected: expected.join(", ") } : {}),
        },
        { choices: choices.join(", ") },
    );

/** The venues offered here that have something, for a refusal on one that doesn't */
const venuesWithout = (
    offered: readonly VenueKitId[],
    without: readonly VenueKitId[],
) => offered.filter((k) => !without.includes(k));

/** Whether the uniform picker offers custom uniforms: the build has them and the person has them on */
export function customUniformsOn(): boolean {
    const { available, enabled } = useCustomUniformsStore.getState();
    return available && enabled;
}

/** The show's field and the venue it has now (stored, or the field's default) */
export async function readVenue(db: DbConnection | DbTransaction) {
    const field = await getFieldPropertiesInTransaction({ tx: db });
    return { field, venue: await getVenueSettings({ db, field }) };
}

/** The venues the 3D View offers for `field`: those whose floor it fits */
export const venuesFor = (field: FieldProperties) =>
    VENUE_KIT_IDS.filter((kit) => kitFitsField(kit, fieldFootprint(field)));

/**
 * The show's imported uniforms as the uniform picker lists them: the version the band wears, else
 * each one's newest
 */
export async function showUniforms(
    db: DbConnection | DbTransaction,
    worn: FlatsArtworkKey | null,
) {
    const packs = uniformPackEntries(await getShowAssets({ db }));
    const wornEntry = worn ? uniformEntryOf(packs, worn) : undefined;
    return packs.map((entry) => ({
        id: entry.id,
        name: entry.name,
        value: (entry === wornEntry ? worn! : entry.value) as FlatsArtworkKey,
    }));
}

/**
 * The modes "Band wears" offers for the uniform `worn` names: none for a preset, the sample, or
 * an imported uniform with fewer than two
 */
export async function modesOf(worn: FlatsArtworkKey | null) {
    const modes =
        (worn && isUniformPackValue(worn) && (await uniformPackModes(worn))) ||
        [];
    return modes.length >= 2 ? modes : [];
}

/** The mode the band wears in `modes`: the stored one, else the first */
export const wornMode = (modes: readonly string[], stored?: string) =>
    stored !== undefined && modes.includes(stored)
        ? stored
        : (modes[0] ?? null);

/**
 * The band's uniform and mode as venue changes, worked out before the write: an imported
 * uniform's modes are read in a worker. What the band already wears is no change.
 */
async function uniformChanges(
    { band_uniform: wanted, uniform_mode: mode }: SetVenueParams,
    db: DbConnection,
): Promise<VenueChange[] | Refused> {
    const { venue } = await readVenue(db);
    const worn = flatsArtworkOf(venue.uniformArtwork);
    const on = customUniformsOn();
    const builtIn = [...UNIFORM_PRESET_IDS, ...(on ? ["sample"] : [])];
    let wears = worn;
    const changes: VenueChange[] = [];
    if (wanted !== undefined) {
        const uniforms = await showUniforms(db, worn);
        const id = parseShowAssetRef(wanted)?.id;
        const matches = uniforms.filter((u) =>
            id ? u.id === id : u.name === wanted,
        );
        const flats = wanted === "sample" ? "sample" : matches[0]?.value;
        if (UNIFORM_PRESET_IDS.includes(wanted as UniformPresetId)) {
            wears = null;
            changes.push({
                kind: "uniforms",
                uniforms: wanted as UniformPresetId,
            });
        } else if (on && matches.length > 1)
            return notOffered(
                "sameName",
                "band_uniform",
                [],
                matches.map((u) => u.value),
            );
        else if (flats !== undefined && flats === worn) {
            // already worn: keeps its mode
        } else if (!on)
            return notOffered("customOff", "band_uniform", UNIFORM_PRESET_IDS);
        else if (!flats)
            return notOffered("notInShow", "band_uniform", builtIn, [
                ...builtIn,
                ...uniforms.map((u) => u.value),
            ]);
        else {
            wears = flats;
            changes.push({ kind: "uniformArtwork", uniformArtwork: flats });
        }
    }
    if (mode !== undefined) {
        if (!on)
            return notOffered(
                "customOff",
                "uniform_mode",
                UNIFORM_PRESET_IDS,
                [],
            );
        const modes = await modesOf(wears);
        if (!modes.includes(mode))
            return notOffered(
                modes.length ? "notOffered" : "noModes",
                "uniform_mode",
                modes,
            );
        // the mode it wears already (a new uniform starts in its first) is no change
        const now = wornMode(
            modes,
            wears === worn ? venue.uniformMode : undefined,
        );
        if (mode !== now)
            changes.push({ kind: "uniformMode", uniformMode: mode });
    }
    return changes;
}

/** A picked imported uniform that left the show while the call waited (Remove unused assets) */
async function uniformGone(
    uniform: VenueChange[],
    db: DbConnection | DbTransaction,
) {
    const picked = uniform.find((c) => c.kind === "uniformArtwork");
    if (!picked || !isUniformPackValue(picked.uniformArtwork)) return undefined;
    const assets = await getShowAssets({ db });
    return assets.some((a) => showAssetRefValue(a) === picked.uniformArtwork)
        ? undefined
        : notOffered("notInShow", "band_uniform", [
              ...UNIFORM_PRESET_IDS,
              "sample",
          ]);
}

/** Every change the call asks for, checked against the venue it lands on, then the new venue */
function planVenue(
    p: SetVenueParams,
    uniform: VenueChange[],
    { field, venue }: Awaited<ReturnType<typeof readVenue>>,
): Refused | { next: VenueSettings; changed: boolean } {
    const changes: VenueChange[] = [];
    const kit = p.venue ?? venue.kit;
    const offered = venuesFor(field);
    if (p.venue !== undefined) {
        if (!offered.includes(p.venue))
            return notOffered("tooBig", "venue", offered);
        changes.push({ kind: "kit", kit: p.venue });
    }
    if (p.lighting !== undefined) {
        const { presets } = KIT_LIGHTING[kit];
        if (!presets.includes(p.lighting))
            return notOffered("notOffered", "lighting", presets);
        changes.push({ kind: "lighting", lighting: p.lighting });
    }
    if (p.field_lines !== undefined) {
        if (!KITS_WITH_OWN_FIELD.includes(kit))
            return notOffered("notHere", "field_lines", KITS_WITH_OWN_FIELD);
        changes.push({ kind: "fieldLines", fieldLines: p.field_lines });
    }
    for (const param of ["crowd", "crowd_colors"] as const)
        if (p[param] !== undefined && KITS_WITHOUT_STANDS.includes(kit))
            return notOffered(
                "notHere",
                param,
                venuesWithout(offered, KITS_WITHOUT_STANDS),
            );
    if (p.crowd !== undefined) changes.push({ kind: "crowd", crowd: p.crowd });
    // the colors show only while the crowd is on
    if (p.crowd_colors && !(p.crowd ?? venue.crowd))
        return notOffered("crowdOff", "crowd_colors");
    if (p.end_zones && KITS_WITHOUT_END_ZONES.includes(kit))
        return notOffered(
            "notHere",
            "end_zones",
            venuesWithout(offered, KITS_WITHOUT_END_ZONES),
        );
    const venueParams = {
        homeColor: p.crowd_colors?.home,
        awayColor: p.crowd_colors?.away,
        endZoneText: p.end_zones?.text,
        endZoneColor: p.end_zones?.color,
    };
    const given = Object.fromEntries(
        Object.entries(venueParams).filter(([, v]) => v !== undefined),
    );
    if (Object.keys(given).length > 0)
        changes.push({ kind: "params", params: given });
    changes.push(...uniform);
    if (p.guard_uniform !== undefined)
        changes.push({ kind: "guardUniforms", guardUniforms: p.guard_uniform });
    if (p.brass !== undefined)
        changes.push({ kind: "brassFinish", brassFinish: p.brass });
    if (p.tuba !== undefined) changes.push({ kind: "tuba", tuba: p.tuba });
    const next = changes.reduce(applyVenueChange, venue);
    return { next, changed: venueChanged(venue, next) };
}

export const setVenueCommand: CommandDefinition<SetVenueParams> = {
    id: "setVenue",
    params,
    writes: true,
    forAgents: {
        name: "set_venue",
        titleKey: "commands.setVenue.title",
        descriptionKey: "commands.setVenue.description",
        destructive: true,
        idempotent: true,
    },
    run: async (p, ctx) => {
        if (Object.keys(p).length === 0)
            return refused(
                "invalid_params",
                "commands.refusals.invalidParamsAll",
            ).refusal;
        const uniform = await uniformChanges(p, ctx.db);
        if ("refusal" in uniform) return uniform.refusal;
        const done = await planAndWrite(
            ctx,
            // the person's venue change's step name (`updateVenueSettings`)
            "updateVenueSettings",
            async (db) =>
                (await uniformGone(uniform, db)) ??
                planVenue(p, uniform, await readVenue(db)),
            async (tx, { next, changed }) => {
                if (!changed) throw new NothingChanged(undefined);
                await updateVenueSettingsInTransaction({ tx, settings: next });
            },
        );
        if ("refusal" in done) return done.refusal;
        const changed = ctx.dryRun
            ? done.planned.changed
            : done.committed === true;
        if (done.committed)
            await queryClient.invalidateQueries({
                queryKey: venueSettingsKeys.all(),
            });
        return succeed(
            summaryOf(ctx, changed, [
                "commands.setVenue.summary",
                "commands.setVenue.summaryDryRun",
            ]),
            ctx.dryRun ? { dryRun: true } : {},
        );
    },
};
