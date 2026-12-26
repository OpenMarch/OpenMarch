import { z } from "zod";
import type { FieldProperties } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { db, schema } from "@/global/database/db";
import { queryClient } from "@/global/queryClient";
import { refuse } from "@/commands/runCommand";
import { encodeId, idSchema } from "../agentIds";
import { agentRefusal } from "../agentResults";
import { withTimelineWriteLock } from "@/db-functions/history";
import { getItemGeometry, getItems } from "@/db-functions/items";
import { getMarcherRowsIncludingItems } from "@/db-functions/marcher";
import { getSectionAppearances } from "@/db-functions/sectionAppearance";
import { getShowAssets } from "@/db-functions/showAssets";
import { libraryModels } from "@/showAssets/libraryModels";
import { ReadableCoords } from "@/global/classes/ReadableCoords";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { isBasicMode } from "@/stores/EditorModeStore";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import { isPreviewMode } from "@/stores/PreviewModeStore";
import { getSelectedPage } from "@/stores/SelectedPageStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageEndBeat } from "@/timeline/timelineCanvas";
import { readTimelinePageSnapshot } from "@/timeline/timelinePagePositions";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    readResultSchema,
    type AgentToolSpec,
    type AgentToolResult,
} from "../agentTool";

/**
 * The read tools (ADR 0022 §3): the show summary, marchers and sections, positions on a page, props
 * and section colors. The person's selection and time selection are `get_context`'s
 * (`contextTools.ts`). They read only and never open a history step.
 * Text the person wrote (names, notes, section names) stays in data fields, never in `summary`.
 */

const noParams = z.object({}).strict();

export async function fieldProperties(): Promise<FieldProperties> {
    return queryClient.fetchQuery(fieldPropertiesQueryOptions());
}

/** A position in steps from the field's center front: x toward side 2, y toward the back */
function stepsFrom(field: FieldProperties, x: number, y: number) {
    const round = (value: number) => Math.round(value * 100) / 100;
    return {
        x_steps: round(
            (x - field.centerFrontPoint.xPixels) / field.pixelsPerStep,
        ),
        y_steps: round(
            (field.centerFrontPoint.yPixels - y) / field.pixelsPerStep,
        ),
    };
}

/**
 * A canvas position as agents read it: in steps (`stepsFrom`) and as a written coordinate. Call
 * `ReadableCoords.setFieldProperties(field)` first.
 */
export const spotOf = (field: FieldProperties, x: number, y: number) => ({
    ...stepsFrom(field, x, y),
    coordinate: new ReadableCoords({ x, y, roundingDenominator: 4 }).toString(),
});

const ok = (
    summary: string,
    data: Record<string, unknown>,
): AgentToolResult => ({
    ok: true,
    summary,
    ...data,
});

// ---------------------------------------------------------------------------------------------
// get_show_summary

const pageSchema = z
    .object({
        id: z.string(),
        name: z.string(),
        counts: z.number(),
        order: z.number(),
    })
    .strict();

const fieldLineSchema = z
    .object({ steps: z.number(), name: z.string(), visible: z.boolean() })
    .strict();

/** A field's lines on one axis, front to back or side 1 to side 2, as agents place them */
function fieldLines(field: FieldProperties, axis: "x" | "y") {
    return (axis === "x" ? field.xCheckpoints : field.yCheckpoints)
        .map((c) => ({
            // y lines are stored from the front, negative toward the back
            steps:
                Math.round(
                    (axis === "y"
                        ? -c.stepsFromCenterFront
                        : c.stepsFromCenterFront) * 1000,
                ) / 1000 || 0,
            name: c.name,
            visible: c.visible !== false,
        }))
        .sort((a, b) => a.steps - b.steps);
}

const summaryOutput = readResultSchema({
    mode: z.enum(["basic", "expert"]),
    playing: z.boolean(),
    preview: z.boolean(),
    field: z
        .object({
            name: z.string(),
            width_steps: z.number(),
            height_steps: z.number(),
            step_size_inches: z.number(),
            /**
             * The field's lines, by where they are (configure_field names them so): x in steps from
             * the center toward side 2, y in steps from the front sideline toward the back
             */
            lines: z
                .object({
                    x: z.array(fieldLineSchema),
                    y: z.array(fieldLineSchema),
                })
                .strict(),
        })
        .strict(),
    marcher_count: z.number().int(),
    prop_count: z.number().int(),
    equipment_count: z.number().int(),
    sections: z.array(
        z.object({ section: z.string(), count: z.number().int() }).strict(),
    ),
    pages: z.array(pageSchema),
    selected_page_id: z.string().nullable(),
});

function showSummaryTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "get_show_summary",
            titleKey: "agents.tools.showSummary.title",
            descriptionKey: "agents.tools.showSummary.description",
            input: jsonSchemaOf(noParams, "input"),
            output: summaryOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: summaryOutput,
        takesShow: false,
        run: async (args) => {
            const parsed = checkAgentParams(noParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const [field, rows, items, timing] = await Promise.all([
                fieldProperties(),
                getMarcherRowsIncludingItems({ db }),
                getItems({ db }),
                readShowTiming(db),
            ]);
            const { pages } = timing;
            const performers = rows.filter((row) => row.type !== "item");
            const propCount = items.filter((i) => i.kind === "prop").length;
            const equipmentCount = items.length - propCount;
            const sections = new Map<string, number>();
            for (const marcher of performers)
                sections.set(
                    marcher.section,
                    (sections.get(marcher.section) ?? 0) + 1,
                );
            return {
                result: ok(
                    tolgee.t("agents.tools.showSummary.summary", {
                        marchers: performers.length,
                        pages: pages.length,
                    }),
                    {
                        mode: isBasicMode() ? "basic" : "expert",
                        playing: getIsPlaying(),
                        preview: isPreviewMode(),
                        field: {
                            name: field.name,
                            width_steps: field.width / field.pixelsPerStep,
                            height_steps: field.height / field.pixelsPerStep,
                            step_size_inches: field.stepSizeInches,
                            lines: {
                                x: fieldLines(field, "x"),
                                y: fieldLines(field, "y"),
                            },
                        },
                        marcher_count: performers.length,
                        prop_count: propCount,
                        equipment_count: equipmentCount,
                        sections: [...sections].map(([section, count]) => ({
                            section,
                            count,
                        })),
                        pages: pages.map((page) => ({
                            id: encodeId("pg", page.id),
                            name: page.name,
                            counts: page.counts,
                            order: page.order,
                        })),
                        selected_page_id: ((id) =>
                            id === undefined ? null : encodeId("pg", id))(
                            getSelectedPage()?.id,
                        ),
                    },
                ),
            };
        },
    };
}

// ---------------------------------------------------------------------------------------------
// list_marchers

const marcherSchema = z
    .object({
        id: z.string(),
        drill_number: z.string(),
        drill_prefix: z.string(),
        drill_order: z.number().int(),
        name: z.string().nullable(),
        section: z.string(),
        year: z.string().nullable(),
        notes: z.string().nullable(),
        locked: z.boolean(),
        tags: z.array(z.string()),
    })
    .strict();

const tagSchema = z
    .object({
        id: z.string(),
        name: z.string().nullable(),
        members: z.array(z.string()),
        looks: z.number().int(),
    })
    .strict();

const marchersOutput = readResultSchema({
    marchers: z.array(marcherSchema),
    tags: z.array(tagSchema),
});

function listMarchersTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "list_marchers",
            titleKey: "agents.tools.listMarchers.title",
            descriptionKey: "agents.tools.listMarchers.description",
            input: jsonSchemaOf(noParams, "input"),
            output: marchersOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: marchersOutput,
        takesShow: false,
        run: async (args) => {
            const parsed = checkAgentParams(noParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const [rows, tags, links, looks] = await Promise.all([
                getMarcherRowsIncludingItems({ db }),
                db.select().from(schema.tags).all(),
                db.select().from(schema.marcher_tags).all(),
                db
                    .select({ tag_id: schema.tag_appearances.tag_id })
                    .from(schema.tag_appearances)
                    .all(),
            ]);
            const performers = rows.filter((row) => row.type !== "item");
            const tagsOf = (marcherId: number) =>
                links
                    .filter((l) => l.marcher_id === marcherId)
                    .map((l) => encodeId("tg", l.tag_id));
            return {
                result: ok(
                    tolgee.t("agents.tools.listMarchers.summary", {
                        count: performers.length,
                    }),
                    {
                        marchers: performers.map((m) => ({
                            id: encodeId("m", m.id),
                            drill_number: `${m.drill_prefix}${m.drill_order}`,
                            drill_prefix: m.drill_prefix,
                            drill_order: m.drill_order,
                            name: m.name,
                            section: m.section,
                            year: m.year,
                            notes: m.notes,
                            locked: m.locked,
                            tags: tagsOf(m.id),
                        })),
                        // Members include props, which list_props lists
                        tags: tags.map((tag) => ({
                            id: encodeId("tg", tag.id),
                            name: tag.name,
                            members: links
                                .filter((l) => l.tag_id === tag.id)
                                .map((l) => encodeId("m", l.marcher_id)),
                            // What deleting the tag would take with it (edit_tags)
                            looks: looks.filter((l) => l.tag_id === tag.id)
                                .length,
                        })),
                    },
                ),
            };
        },
    };
}

// ---------------------------------------------------------------------------------------------
// get_page_positions

const pageParams = z
    .object({
        page: idSchema(
            "pg",
            "The page's id like pg_31, from the show summary's `pages` (not its number).",
        ),
    })
    .strict();

const positionsOutput = readResultSchema({
    page_id: z.string(),
    positions: z.array(
        z
            .object({
                id: z.string(),
                x_steps: z.number(),
                y_steps: z.number(),
                coordinate: z.string(),
            })
            .strict(),
    ),
});

function pagePositionsTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "get_page_positions",
            titleKey: "agents.tools.pagePositions.title",
            descriptionKey: "agents.tools.pagePositions.description",
            input: jsonSchemaOf(pageParams, "input"),
            output: positionsOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: positionsOutput,
        takesShow: false,
        run: async (args) => {
            const parsed = checkAgentParams(pageParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const field = await fieldProperties();
            // One moment: every write started before this has committed
            const snapshot = await withTimelineWriteLock(() =>
                readTimelinePageSnapshot(db),
            );
            const page = snapshot.pages.find((p) => p.id === parsed.data.page);
            if (!page)
                return {
                    result: agentRefusal(
                        refuse(
                            "not_found",
                            tolgee.t("commands.refusals.notFound", {
                                param: "page",
                            }),
                            { param: "page", ids: [parsed.data.page] },
                        ),
                        pageParams,
                    ),
                };
            const ids = snapshot.resolver.marcherIds();
            const buffer = new Float64Array(2 * ids.length);
            snapshot.resolver.positionsAt(pageEndBeat(page), buffer);
            ReadableCoords.setFieldProperties(field);
            const positions = ids.map((id, i) => ({
                id: encodeId("m", id),
                ...spotOf(field, buffer[2 * i]!, buffer[2 * i + 1]!),
            }));
            return {
                result: ok(
                    tolgee.t("agents.tools.pagePositions.summary", {
                        count: positions.length,
                    }),
                    { page_id: encodeId("pg", page.id), positions },
                ),
            };
        },
    };
}

// ---------------------------------------------------------------------------------------------
// list_props

const propsOutput = readResultSchema({
    props: z.array(
        z
            .object({
                id: z.string(),
                drill_number: z.string(),
                name: z.string().nullable(),
                kind: z.string(),
                surface_type: z.string().nullable(),
                outline_type: z.string().nullable(),
                model: z.string().nullable(),
                color: z.string().nullable(),
                locked: z.boolean(),
                from_preset: z.boolean(),
                width_m: z.number().nullable(),
                depth_m: z.number().nullable(),
                height_m: z.number().nullable(),
            })
            .strict(),
    ),
    imported_models: z.array(
        z
            .object({
                model: z.string(),
                name: z.string(),
                width_m: z.number(),
                depth_m: z.number(),
                height_m: z.number(),
            })
            .strict(),
    ),
});

function listPropsTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "list_props",
            titleKey: "agents.tools.listProps.title",
            descriptionKey: "agents.tools.listProps.description",
            input: jsonSchemaOf(noParams, "input"),
            output: propsOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: propsOutput,
        takesShow: false,
        run: async (args) => {
            const parsed = checkAgentParams(noParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const [items, geometry, assets] = await Promise.all([
                getItems({ db }),
                getItemGeometry({ db }),
                getShowAssets({ db }),
            ]);
            // The first outline each item has (its size at the start of the show)
            const firstSize = new Map<number, (typeof geometry)[number]>();
            for (const row of [...geometry].sort(
                (a, b) => a.beat_id - b.beat_id,
            ))
                if (!firstSize.has(row.item_id))
                    firstSize.set(row.item_id, row);
            const props = items.map((item) => {
                const size = firstSize.get(item.id);
                return {
                    id: encodeId("m", item.marcher_id),
                    drill_number: `${item.marcher.drill_prefix}${item.marcher.drill_order}`,
                    name: item.marcher.name ?? null,
                    kind: item.kind,
                    surface_type: item.surface_type ?? null,
                    outline_type: size?.outline_type ?? null,
                    model: item.model ?? null,
                    color: item.color ?? null,
                    locked: Boolean(item.locked),
                    from_preset: Boolean(item.from_preset),
                    width_m: size?.width ?? null,
                    depth_m: size?.depth ?? null,
                    height_m: size?.height ?? null,
                };
            });
            const imported_models = [...libraryModels(assets).values()].map(
                (m) => ({
                    model: m.value,
                    name: m.name,
                    width_m: m.sidecar.sizeM.width,
                    depth_m: m.sidecar.sizeM.depth,
                    height_m: m.sidecar.sizeM.height,
                }),
            );
            return {
                result: ok(
                    tolgee.t("agents.tools.listProps.summary", {
                        count: props.length,
                    }),
                    { props, imported_models },
                ),
            };
        },
    };
}

// ---------------------------------------------------------------------------------------------
// list_section_appearances

const appearancesOutput = readResultSchema({
    sections: z.array(
        z
            .object({
                section: z.string(),
                fill_color: z.string().nullable(),
                outline_color: z.string().nullable(),
                shape: z.string().nullable(),
                visible: z.boolean(),
            })
            .strict(),
    ),
});

function sectionAppearancesTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "list_section_appearances",
            titleKey: "agents.tools.sectionAppearances.title",
            descriptionKey: "agents.tools.sectionAppearances.description",
            input: jsonSchemaOf(noParams, "input"),
            output: appearancesOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: appearancesOutput,
        takesShow: false,
        run: async (args) => {
            const parsed = checkAgentParams(noParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const appearances = await getSectionAppearances({ db });
            return {
                result: ok(
                    tolgee.t("agents.tools.sectionAppearances.summary", {
                        count: appearances.length,
                    }),
                    {
                        sections: appearances.map((a) => ({
                            section: a.section,
                            fill_color: a.fill_color ?? null,
                            outline_color: a.outline_color ?? null,
                            shape: a.shape_type ?? null,
                            visible: Boolean(a.visible),
                        })),
                    },
                ),
            };
        },
    };
}

/** Every read tool, in the order agents see them */
export function readTools(): AgentToolSpec[] {
    return [
        showSummaryTool(),
        listMarchersTool(),
        pagePositionsTool(),
        listPropsTool(),
        sectionAppearancesTool(),
    ];
}
