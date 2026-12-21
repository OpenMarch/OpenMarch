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
import { parseShowAssetRef } from "@/showAssets/ref";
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
    LIGHTING_PRESETS,
    VENUE_KIT_IDS,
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
import { CUSTOM_UNIFORMS_AVAILABLE } from "@/view3d/window/uniformArtworkPreview";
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

const color = z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Expected a "#rrggbb" color');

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
        crowd_colors: z
            .object({ home: color.optional(), away: color.optional() })
            .strict()
            .optional(),
        end_zones: z
            .object({
                text: z.string().trim().max(END_ZONE_TEXT_MAX).optional(),
                color: color.optional(),
            })
            .strict()
            .optional()
            .describe("The end zones' lettering and color; outdoor venues."),
        band_uniform: z
            .string()
            .min(1)
            .max(200)
            .optional()
            .describe(
                `A built-in uniform (${UNIFORM_PRESET_IDS.join(", ")}), "sample" for the sample flats uniform, or one of the show's imported uniforms by the name or value get_3d_setup lists.`,
            ),
        uniform_mode: z
            .string()
            .min(1)
            .max(32)
            .optional()
            .describe(
                "Band wears: a mode of the imported uniform the band wears, by id; get_3d_setup lists them.",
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

/** The one refusal for a choice the 3D View doesn't offer here: it names the ones it does */
const notOffered = (
    key: "notOffered" | "tooBig" | "notHere" | "notInShow" | "noModes",
    param: string,
    choices: readonly string[] = [],
): Refused =>
    refused(
        "invalid_params",
        `commands.setVenue.${key}`,
        { param, ...(choices.length ? { expected: choices.join(", ") } : {}) },
        { choices: choices.join(", ") },
    );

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
 * each one's newest. None in a build without custom uniforms.
 */
export async function showUniforms(
    db: DbConnection | DbTransaction,
    worn: FlatsArtworkKey | null,
) {
    if (!CUSTOM_UNIFORMS_AVAILABLE) return [];
    const packs = uniformPackEntries(await getShowAssets({ db }));
    const wornEntry = worn ? uniformEntryOf(packs, worn) : undefined;
    return packs.map((entry) => ({
        id: entry.id,
        name: entry.name,
        value: (entry === wornEntry ? worn! : entry.value) as FlatsArtworkKey,
    }));
}

/** The mode ids of the imported uniform `worn` names; none for a preset or the sample */
export const modesOf = async (worn: FlatsArtworkKey | null) =>
    (CUSTOM_UNIFORMS_AVAILABLE &&
        worn &&
        isUniformPackValue(worn) &&
        (await uniformPackModes(worn))) ||
    [];

/**
 * The band's uniform and mode as venue changes, worked out before the write: an imported
 * uniform's modes are read in a worker. The uniform the band already wears is no change.
 */
async function uniformChanges(
    { band_uniform: wanted, uniform_mode: mode }: SetVenueParams,
    db: DbConnection,
): Promise<VenueChange[] | Refused> {
    const worn = flatsArtworkOf((await readVenue(db)).venue.uniformArtwork);
    let wears = worn;
    const changes: VenueChange[] = [];
    if (wanted !== undefined) {
        const uniforms = await showUniforms(db, worn);
        const id = parseShowAssetRef(wanted)?.id;
        const flats =
            wanted === "sample" && CUSTOM_UNIFORMS_AVAILABLE
                ? "sample"
                : uniforms.find((u) => u.name === wanted || u.id === id)?.value;
        if (UNIFORM_PRESET_IDS.includes(wanted as UniformPresetId)) {
            wears = null;
            changes.push({
                kind: "uniforms",
                uniforms: wanted as UniformPresetId,
            });
        } else if (!flats)
            return notOffered("notInShow", "band_uniform", [
                ...UNIFORM_PRESET_IDS,
                ...(CUSTOM_UNIFORMS_AVAILABLE ? ["sample"] : []),
                ...uniforms.map((u) => u.name),
            ]);
        // the uniform it already wears keeps its mode
        else if (flats !== worn) {
            wears = flats;
            changes.push({ kind: "uniformArtwork", uniformArtwork: flats });
        }
    }
    if (mode !== undefined) {
        const modes = await modesOf(wears);
        if (!modes.includes(mode))
            return notOffered(
                modes.length ? "notOffered" : "noModes",
                "uniform_mode",
                modes,
            );
        changes.push({ kind: "uniformMode", uniformMode: mode });
    }
    return changes;
}

/** Every change the call asks for, checked against the venue it lands on, then the new venue */
function planVenue(
    p: SetVenueParams,
    uniform: VenueChange[],
    { field, venue }: Awaited<ReturnType<typeof readVenue>>,
): Refused | { next: VenueSettings; changed: boolean } {
    const changes: VenueChange[] = [];
    const kit = p.venue ?? venue.kit;
    if (p.venue !== undefined) {
        if (!venuesFor(field).includes(p.venue))
            return notOffered("tooBig", "venue", venuesFor(field));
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
    if (p.crowd !== undefined) changes.push({ kind: "crowd", crowd: p.crowd });
    if (p.end_zones && KITS_WITHOUT_END_ZONES.includes(kit))
        return notOffered(
            "notHere",
            "end_zones",
            VENUE_KIT_IDS.filter((k) => !KITS_WITHOUT_END_ZONES.includes(k)),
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
            async (db) => planVenue(p, uniform, await readVenue(db)),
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
