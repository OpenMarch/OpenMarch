import { z } from "zod";
import {
    CUE_TYPES,
    cueLibraryValue,
    cueSettings,
    VISIBLE_OFF,
    VISIBLE_ON,
} from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { db, schema } from "@/global/database/db";
import { refuse } from "@/commands/runCommand";
import { getCues, type DatabaseCue } from "@/db-functions/cues";
import { getShowAssets } from "@/db-functions/showAssets";
import { turnCounts } from "@/cues/cueEdges";
import { itemKeyOf } from "@/cues/equipmentItems";
import { lowerBodyValueName } from "@/cues/lowerBody";
import { positionKeyOf, tossNumberOf } from "@/cues/position";
import { showFlags } from "@/showAssets/flags";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { momentOfIndex, type CueMoment } from "@/commands/cueAt";
import { EQUIPMENT_KEYS } from "@/commands/cues";
import { encodeId, encodeIds, idSchema } from "../agentIds";
import { agentRefusal } from "../agentResults";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    readResultSchema,
    type AgentToolSpec,
} from "../agentTool";

/**
 * `list_cues` (fork #1600 plan, step "Cues"): the show's cues with their ids (`cu_12`), what each
 * sets, when (beat, and page and count as get_context reports the playhead), lasting or for how
 * many counts, and who. Values read as set_equipment, set_facing and set_visible take them, so an
 * agent can pass them back. Reads only; opens no history step.
 */

const listParams = z
    .object({
        type: z
            .enum(CUE_TYPES as unknown as [string, ...string[]])
            .optional()
            .describe(
                "Only cues of this type. equipment, facing and visible are the ones agents set; position (how they hold or move what they hold, such as rifle.rightFlat or rifle.toss) and posture (their lower body: position, plie, lunge, barLunge, kneel, rondDeJambe or neutral for standing) you can move, lengthen and delete, not set; the others are listed with their stored value.",
            ),
        performers: z
            .array(idSchema("m"))
            .min(1)
            .max(1000)
            .optional()
            .describe(
                "Only cues that name any of these marchers or props, by id like m_41.",
            ),
        page: idSchema(
            "pg",
            "Only cues on a count of this page, by id like pg_31.",
        ).optional(),
    })
    .strict();

const cueSchema = z
    .object({
        id: z.string(),
        type: z.string(),
        /**
         * Equipment: a catalog key, usual, none or a flag's `library:` value; Facing: front, back,
         * side1, side2, travel, turn_left, turn_right or degrees; Visible: true or false; Position:
         * its key ("rifle.toss"); posture: its name ("lunge"); else stored
         */
        value: z.union([z.string(), z.number(), z.boolean()]),
        lasting: z.boolean(),
        /** A momentary cue's counts; null when lasting */
        length: z.number().nullable(),
        /** A Facing cue's turn: counts before the cue; null for other types */
        turn_counts: z.number().nullable(),
        /** A numbered toss's number (a 5 is 5); null for every other cue */
        toss_number: z.number().nullable(),
        /**
         * A lower body cue's settings, such as a lunge's direction in degrees from the way they
         * face (90 to their left); null for other types
         */
        lower_body: z.record(z.string(), z.unknown()).nullable(),
        at: z
            .object({
                beat: z.number(),
                page_id: z.string().nullable(),
                page_name: z.string().nullable(),
                count: z.number().nullable(),
            })
            .strict(),
        performers: z.array(z.string()),
        /** How its performers were picked, such as "Rifles": display only */
        label: z.string().nullable(),
    })
    .strict();

const listOutput = readResultSchema({
    cues: z.array(cueSchema),
    equipment: z
        .object({
            catalog: z.array(z.string()),
            flags: z.array(
                z.object({ equipment: z.string(), name: z.string() }).strict(),
            ),
        })
        .strict(),
});

/** A stored value as the set tools take it */
export function agentValueOf(cue: DatabaseCue): string | number | boolean {
    switch (cue.type) {
        case "equipment":
            return itemKeyOf(cue.value) ?? cue.value;
        case "facing": {
            const name = cue.value.replace(/^builtin:facing\./, "");
            if (name === "angle") {
                const degrees = cue.settings.degrees;
                return typeof degrees === "number" ? degrees : cue.value;
            }
            if (name === "turnLeft") return "turn_left";
            if (name === "turnRight") return "turn_right";
            return name === cue.value ? cue.value : name;
        }
        case "visible":
            return cue.value === VISIBLE_ON
                ? true
                : cue.value === VISIBLE_OFF
                  ? false
                  : cue.value;
        case "position":
            // An id the library has renamed reads as its new key
            return positionKeyOf(cue.value) ?? cue.value;
        case "posture":
            return lowerBodyValueName(cue.value) ?? cue.value;
        default:
            return cue.value;
    }
}

/**
 * The refusal for a `page` or `performers` filter naming an id the show doesn't have, so an agent
 * isn't told "no cues" for a typo (ADR 0022 §3); undefined when they're all there
 */
function unknownIdRefusal(
    pages: readonly { readonly id: number }[],
    marchers: readonly { readonly id: number }[],
    page: number | undefined,
    performers: readonly number[] | undefined,
) {
    const notFound = (param: string, ids: number[]) =>
        agentRefusal(
            refuse(
                "not_found",
                tolgee.t("commands.refusals.notFound", { param }),
                { param, ids },
            ),
            listParams,
        );
    if (page !== undefined && !pages.some((p) => p.id === page))
        return notFound("page", [page]);
    if (!performers) return undefined;
    const known = new Set(marchers.map((m) => m.id));
    const missing = performers.filter((id) => !known.has(id));
    return missing.length > 0 ? notFound("performers", missing) : undefined;
}

/** One cue as list_cues reads it */
const listedCue = (cue: DatabaseCue, moment: CueMoment) => ({
    id: encodeId("cu", cue.id),
    type: cue.type,
    value: agentValueOf(cue),
    lasting: cue.length === null,
    length: cue.length,
    turn_counts: cue.type === "facing" ? turnCounts(cue.transition) : null,
    toss_number: cue.type === "position" ? tossNumberOf(cue) : null,
    lower_body:
        cue.type === "posture"
            ? cueSettings(cueLibraryValue(cue.value), cue.settings)
            : null,
    at: {
        beat: moment.beat,
        page_id: moment.pageId === null ? null : encodeId("pg", moment.pageId),
        page_name: moment.pageName,
        count: moment.count,
    },
    performers: encodeIds("m", cue.marcherIds),
    label: cue.label,
});

export function listCuesTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "list_cues",
            titleKey: "agents.tools.listCues.title",
            descriptionKey: "agents.tools.listCues.description",
            input: jsonSchemaOf(listParams, "input"),
            output: listOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: listOutput,
        takesShow: false,
        run: async (args) => {
            const parsed = checkAgentParams(listParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const { type, performers, page } = parsed.data;
            const [{ beats, pages }, cues, assets, marchers] =
                await Promise.all([
                    readShowTiming(db),
                    getCues({ db }),
                    getShowAssets({ db }),
                    db
                        .select({ id: schema.marchers.id })
                        .from(schema.marchers)
                        .all(),
                ]);
            const unknown = unknownIdRefusal(pages, marchers, page, performers);
            if (unknown) return { result: unknown };
            const flags = pageFlags(pages);
            const indexOf = new Map(beats.map((b) => [b.id, b.index]));
            const wanted = performers ? new Set(performers) : null;
            const listed = cues.flatMap((cue) => {
                if (type !== undefined && cue.type !== type) return [];
                if (wanted && !cue.marcherIds.some((id) => wanted.has(id)))
                    return [];
                const index = indexOf.get(cue.beatId);
                if (index === undefined) return [];
                const moment = momentOfIndex(index, flags);
                if (page !== undefined && moment.pageId !== page) return [];
                // In time order below
                return [{ ...listedCue(cue, moment), _index: index }];
            });
            listed.sort((a, b) => a._index - b._index);
            return {
                result: {
                    ok: true,
                    summary: tolgee.t("agents.tools.listCues.summary", {
                        count: listed.length,
                    }),
                    cues: listed.map(({ _index, ...cue }) => cue),
                    equipment: {
                        catalog: ["usual", "none", ...EQUIPMENT_KEYS],
                        flags: showFlags(assets).map((flag) => ({
                            equipment: flag.value,
                            name: flag.name,
                        })),
                    },
                },
            };
        },
    };
}
