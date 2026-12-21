import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import {
    customUniformsOn,
    modesOf,
    readVenue,
    showUniforms,
    venuesFor,
    wornMode,
} from "@/commands/setVenue";
import {
    brassFinishOf,
    fieldLinesFor,
    KIT_LIGHTING,
    lightingForKit,
    tubaModelOf,
} from "@/view3d/core/venueSettings";
import {
    guardUniformPresetOf,
    uniformPresetOf,
} from "@/view3d/core/marchers/uniformPresets";
import {
    flatsArtworkOf,
    isUniformPackValue,
} from "@/view3d/core/marchers/uniformArtwork";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    readResultSchema,
    type AgentToolSpec,
} from "../agentTool";

/**
 * `get_3d_setup` (agent gap audit V8, the venue part): the show's 3D look as the 3D View's
 * settings show it, in `set_venue`'s parameter names, with the choices `set_venue` takes here.
 * Cameras and cuts come later.
 */

const params = z.object({}).strict();

const color = z.string();

const output = readResultSchema({
    look: z
        .object({
            venue: z.string(),
            lighting: z.string(),
            field_lines: z.enum(["show", "stadium"]),
            crowd: z.boolean(),
            crowd_colors: z.object({ home: color, away: color }).strict(),
            end_zones: z.object({ text: z.string(), color }).strict(),
            band_uniform: z.string(),
            uniform_mode: z.string().nullable(),
            guard_uniform: z.string(),
            brass: z.string(),
            tuba: z.string(),
        })
        .strict(),
    choices: z
        .object({
            venues: z.array(z.string()),
            lighting: z.array(z.string()),
            uniforms: z.array(
                z.object({ name: z.string(), value: z.string() }).strict(),
            ),
            uniform_modes: z.array(z.string()),
        })
        .strict(),
});

async function runGet3dSetup(args: Record<string, unknown>) {
    const parsed = checkAgentParams(params, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const { field, venue } = await readVenue(db);
    const stored = flatsArtworkOf(venue.uniformArtwork);
    const uniforms = await showUniforms(db, stored);
    // a uniform gone from the show: the band wears its preset, as the uniform picker says
    const worn =
        stored && isUniformPackValue(stored)
            ? (uniforms.find((u) => u.value === stored)?.value ?? null)
            : stored;
    const modes = await modesOf(worn);
    const on = customUniformsOn();
    const { params: p } = venue;
    return {
        result: {
            ok: true,
            summary: tolgee.t("agents.tools.view3dSetup.summary"),
            look: {
                venue: venue.kit,
                lighting: lightingForKit(venue.kit, venue.lighting),
                field_lines: fieldLinesFor(venue.kit, venue.fieldLines),
                crowd: venue.crowd,
                crowd_colors: { home: p.homeColor, away: p.awayColor },
                end_zones: { text: p.endZoneText, color: p.endZoneColor },
                band_uniform: worn ?? uniformPresetOf(venue.uniforms),
                uniform_mode: wornMode(modes, venue.uniformMode),
                guard_uniform: guardUniformPresetOf(venue.guardUniforms),
                brass: brassFinishOf(venue.brassFinish),
                tuba: tubaModelOf(venue.tuba),
            },
            choices: {
                venues: venuesFor(field),
                lighting: [...KIT_LIGHTING[venue.kit].presets],
                // as the picker offers them: only with custom uniforms on
                uniforms: on
                    ? uniforms.map(({ name, value }) => ({ name, value }))
                    : [],
                uniform_modes: on ? modes : [],
            },
        },
    };
}

export function get3dSetupTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "get_3d_setup",
            titleKey: "agents.tools.view3dSetup.title",
            descriptionKey: "agents.tools.view3dSetup.description",
            input: jsonSchemaOf(params, "input"),
            output,
            readOnly: true,
            idempotent: true,
        }),
        output,
        takesShow: false,
        run: runGet3dSetup,
    };
}
