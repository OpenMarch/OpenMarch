import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { itemGeometryAt } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { schema } from "@/global/database/db";
import { queryClient } from "@/global/queryClient";
import { idSchema } from "@/agents/agentIds";
import {
    getItemGeometry,
    getItems,
    setItemGeometryInTransaction,
    updateItemsInTransaction,
    type ModifiedItemArgs,
} from "@/db-functions/items";
import { getShowAssets } from "@/db-functions/showAssets";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { itemGeometryKeys, itemKeys } from "@/hooks/queries/useItems";
import { marcherKeys } from "@/hooks/queries/useMarchers";
import {
    beatIndexesById,
    itemOutlineChanges,
    outlineWriteBeat,
} from "@/items/itemOutlineTimeline";
import { storedPropColor } from "@/items/propColor";
import {
    hasModelHeight,
    libraryModels,
    proportionalSize,
    type ModelSide,
} from "@/showAssets/libraryModels";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { atSchema, momentOfIndex, playheadOfAt } from "./cueAt";
import { refuse, succeed } from "./runCommand";
import { NothingChanged, RefusedInWrite, writeStep } from "./writeStep";
import type { CommandRefusal, CommandResult } from "./result";
import type { CommandDefinition } from "./types";

/**
 * **Edit props** for agents (council plan 2026-12-11, Structure and checks): what the Inspector's
 * item editor (`ItemEditor`, shared by the Props and Front ensemble panels) changes on a prop or a
 * piece of equipment, as one undo step: its name, lock, color and surface (props), and its Outline
 * from a moment on: size, how many counts the change takes, and a Floor prop's roll-out. It writes
 * what the editor writes (`updateItemsInTransaction`, `setItemGeometryInTransaction`), the Outline
 * on the beat the editor would write with the playhead there. A prop's turn is its Facing
 * (`set_facing`), never its Outline. Adding and removing props wait on the owner.
 */

/** The Inspector's smallest width and depth (`CommitLength`'s `minMeters`) */
const METERS = z.number().min(0.01).max(1000);

const outlineSchema = z
    .object({
        at: atSchema,
        width_m: METERS.optional().describe(
            "Width across, in meters. With an imported model, give one of width and depth: the other follows (and the height too, for a model that stands up).",
        ),
        depth_m: METERS.optional().describe("Depth front to back, in meters."),
        height_m: z
            .number()
            .min(0)
            .max(1000)
            .optional()
            .describe(
                "Height in meters; 0 for a flat Floor prop. With an imported model that stands up, give it alone: the width and depth follow.",
            ),
        transition_counts: z
            .number()
            .int()
            .min(1)
            .max(10000)
            .optional()
            .describe(
                "How many counts the change takes to arrive; 1 is instant. Left out, a change already there keeps its length and a new one is instant.",
            ),
        rolls_out_from: z
            .enum(schema.LEADING_EDGES)
            .nullable()
            .optional()
            .describe(
                "Floor props only: the edge it rolls out from, revealing its artwork, or null for no roll-out.",
            ),
    })
    .strict()
    .describe(
        "The Outline from a moment on, as the Inspector's Outline fields write it with the playhead there. Give at least one field besides `at`.",
    );

const params = z
    .object({
        props: z
            .array(idSchema("m"))
            .min(1)
            .max(500)
            .refine((ids) => new Set(ids).size === ids.length, {
                message: "each prop once",
            })
            .describe(
                "The props or equipment to change, by id like m_41 (list_props gives them).",
            ),
        name: z
            .string()
            .max(200)
            .nullable()
            .optional()
            .describe(
                "The name; an empty string or null clears it, so its drill number shows.",
            ),
        color: z
            .string()
            .max(40)
            .nullable()
            .optional()
            .describe(
                'Props only: the color on the field and in the 3D View, as "#rrggbb" or "rgba(r, g, b, a)"; null clears it.',
            ),
        surface: z
            .enum(schema.SURFACE_TYPES)
            .optional()
            .describe(
                "Props only: floor (performers walk over it), platform (they stand on it) or obstacle.",
            ),
        locked: z
            .boolean()
            .optional()
            .describe(
                "Locks it so it can't be selected or moved on the field, or unlocks it. It keeps its moves either way.",
            ),
        outline: outlineSchema.optional(),
    })
    .strict();

export type EditPropsParams = z.infer<typeof params>;

const invalid = (param: string, expected: string): CommandRefusal =>
    refuse(
        "invalid_params",
        tolgee.t("commands.refusals.invalidParams", { param }),
        { param, expected },
    );

type Item = Awaited<ReturnType<typeof getItems>>[number];

/** One Outline write, as `setItemGeometryInTransaction` takes it without its transaction */
type OutlineWrite = Omit<
    Parameters<typeof setItemGeometryInTransaction>[0],
    "tx"
>;

/** The writes `p` makes, from the show as read in `db`, or the refusal naming the part at fault */
async function planOf(
    p: EditPropsParams,
    db: DbConnection | DbTransaction,
): Promise<
    | {
          items: ModifiedItemArgs[];
          outlines: OutlineWrite[];
          target?: { beat: number; page?: number | null; count?: number };
      }
    | { refusal: CommandRefusal }
> {
    const all = await getItems({ db });
    const byMarcher = new Map(all.map((i) => [i.marcher_id, i]));
    const missing = p.props.filter((id) => !byMarcher.has(id));
    if (missing.length > 0)
        return {
            refusal: refuse(
                "not_found",
                tolgee.t("commands.editProps.notProps"),
                { param: "props", ids: missing },
            ),
        };
    const items = p.props.map((id) => byMarcher.get(id)!);
    const equipment = items.filter((i) => i.kind !== "prop");
    if (equipment.length > 0 && (p.color !== undefined || p.surface))
        return {
            refusal: refuse(
                "edit_refused",
                tolgee.t("commands.editProps.propsOnly"),
                {
                    param: "props",
                    ids: equipment.map((i) => i.marcher_id),
                },
            ),
        };
    let color: string | null | undefined = undefined;
    if (p.color !== undefined) {
        color = p.color === null ? null : storedPropColor(p.color);
        if (color === undefined)
            return {
                refusal: invalid(
                    "color",
                    'a color as "#rrggbb", an 8-digit hex with alpha or "rgba(r, g, b, a)", or null',
                ),
            };
    }
    const name =
        p.name === undefined
            ? undefined
            : p.name?.trim()
              ? p.name.trim()
              : null;
    const itemEdits: ModifiedItemArgs[] = items.flatMap((item) => {
        const edit: ModifiedItemArgs = {
            itemId: item.id,
            ...(name !== undefined && name !== item.marcher.name
                ? { name }
                : {}),
            ...(color !== undefined && color !== item.color ? { color } : {}),
            ...(p.surface !== undefined && p.surface !== item.surface_type
                ? { surfaceType: p.surface }
                : {}),
            ...(p.locked !== undefined && p.locked !== item.locked
                ? { locked: p.locked }
                : {}),
        };
        return Object.keys(edit).length > 1 ? [edit] : [];
    });
    if (!p.outline) return { items: itemEdits, outlines: [] };
    const outline = await outlinesOf(p.outline, items, p.surface, db);
    if ("refusal" in outline) return outline;
    return { items: itemEdits, ...outline };
}

/** The Outline writes `outline` makes on `items`, or the refusal naming the part at fault */
// eslint-disable-next-line max-lines-per-function -- one check per Inspector rule, in the order it applies them
async function outlinesOf(
    outline: NonNullable<EditPropsParams["outline"]>,
    items: readonly Item[],
    surface: EditPropsParams["surface"],
    db: DbConnection | DbTransaction,
): Promise<
    | {
          outlines: OutlineWrite[];
          target: { beat: number; page?: number | null; count?: number };
      }
    | { refusal: CommandRefusal }
> {
    const { at, ...fields } = outline;
    if (Object.keys(fields).length === 0)
        return {
            refusal: invalid(
                "outline",
                "at least one of width_m, depth_m, height_m, transition_counts or rolls_out_from",
            ),
        };
    const { beats, pages } = await readShowTiming(db);
    const flags = pageFlags(pages);
    const head = playheadOfAt(at, flags, "outline.at");
    if ("refusal" in head) return head;
    // The beat the Inspector writes on with the playhead there: Home is beat 0, not a cue's beat 1
    const write = outlineWriteBeat(beats, head.playhead);
    if (!write)
        return {
            refusal: refuse(
                "edit_refused",
                tolgee.t("commands.cues.noCounts"),
                { param: "outline.at" },
            ),
        };
    const { index } = write;
    const rows = await getItemGeometry({ db });
    const changes = itemOutlineChanges({
        items,
        geometry: rows,
        beatIndexes: beatIndexesById(beats),
    });
    const models = libraryModels(await getShowAssets({ db }));
    const sides = (["width", "depth", "height"] as const).filter(
        (side) => fields[`${side}_m`] !== undefined,
    );
    const outlines: OutlineWrite[] = [];
    for (const item of items) {
        const shown = itemGeometryAt(changes.get(item.marcher_id) ?? [], index);
        // The Inspector has no Outline to edit where the item isn't on the field
        if (!shown)
            return {
                refusal: refuse(
                    "edit_refused",
                    tolgee.t("commands.editProps.noOutline"),
                    { param: "props", ids: [item.marcher_id] },
                ),
            };
        const floor = (surface ?? item.surface_type) === "floor";
        if (
            fields.rolls_out_from !== undefined &&
            fields.rolls_out_from !== null &&
            !floor
        )
            return {
                refusal: refuse(
                    "edit_refused",
                    tolgee.t("commands.editProps.rollOutFloorOnly"),
                    { param: "props", ids: [item.marcher_id] },
                ),
            };
        // An imported model resizes as the Inspector's `proportionalSize` does: one that stands
        // up keeps all three in proportion; a flat one keeps its footprint, its height its own
        const model = item.model ? models.get(item.model) : undefined;
        const standsUp = !!model && hasModelHeight(model.sidecar.sizeM);
        const lead: ModelSide[] = standsUp
            ? sides
            : model
              ? sides.filter((side) => side !== "height")
              : [];
        if (lead.length > 1)
            return {
                refusal: refuse(
                    "edit_refused",
                    tolgee.t(
                        standsUp
                            ? "commands.editProps.keepsProportions"
                            : "commands.editProps.keepsFootprint",
                    ),
                    { param: "props", ids: [item.marcher_id] },
                ),
            };
        let size: { width?: number; depth?: number; height?: number } = {
            ...(fields.width_m === undefined ? {} : { width: fields.width_m }),
            ...(fields.depth_m === undefined ? {} : { depth: fields.depth_m }),
            ...(fields.height_m === undefined
                ? {}
                : { height: fields.height_m }),
        };
        if (model && lead.length === 1) {
            const side = lead[0]!;
            size = {
                ...size,
                ...(proportionalSize(model.sidecar.sizeM, side, size[side]!) ??
                    {}),
            };
        }
        if (standsUp && size.height !== undefined && size.height <= 0)
            return {
                refusal: invalid("outline.height_m", "more than 0 m"),
            };
        const existing = rows.find(
            (r) => r.item_id === item.id && r.beat_id === write.id,
        );
        const rollsOutNow = floor && shown.rollsOut ? shown.leadingEdge : null;
        const geometry = {
            outlineType: shown.outlineType,
            customOutline: shown.customOutline ?? null,
            width: size.width ?? shown.width,
            depth: size.depth ?? shown.depth,
            height: size.height ?? shown.height,
            rotation: shown.rotation,
            transitionLength:
                fields.transition_counts ?? existing?.transition_length ?? 1,
            // A platform or obstacle drops its roll-out (`updateItemsInTransaction`)
            rollsOutFrom:
                fields.rolls_out_from !== undefined
                    ? fields.rolls_out_from
                    : rollsOutNow,
        };
        // As the Inspector's fields do, a value already shown writes nothing (no extra change)
        const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;
        if (
            same(geometry.width, shown.width) &&
            same(geometry.depth, shown.depth) &&
            same(geometry.height, shown.height) &&
            geometry.transitionLength === (existing?.transition_length ?? 1) &&
            geometry.rollsOutFrom === rollsOutNow
        )
            continue;
        outlines.push({ itemId: item.id, beatId: write.id, geometry });
    }
    const moment = momentOfIndex(index, flags);
    return {
        outlines,
        target: {
            beat: moment.beat,
            ...(moment.pageId === null
                ? {}
                : { page: moment.pageId, count: moment.count ?? undefined }),
        },
    };
}

/** Whether an Outline write changes the row already on its beat (a new row always does) */
async function outlineChanges(
    tx: DbConnection | DbTransaction,
    write: OutlineWrite,
): Promise<boolean> {
    const row = await tx
        .select()
        .from(schema.item_geometry)
        .where(
            and(
                eq(schema.item_geometry.item_id, write.itemId),
                eq(schema.item_geometry.beat_id, write.beatId),
            ),
        )
        .get();
    if (!row) return true;
    const g = write.geometry;
    const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;
    return !(
        close(row.width, g.width) &&
        close(row.depth, g.depth) &&
        close(row.height, g.height ?? 0) &&
        row.transition_length === (g.transitionLength ?? 1) &&
        (row.leading_edge ?? null) === (g.rollsOutFrom ?? null)
    );
}

export const editPropsCommand: CommandDefinition<EditPropsParams> = {
    id: "editProps",
    params,
    writes: true,
    forAgents: {
        name: "edit_props",
        titleKey: "commands.editProps.title",
        descriptionKey: "commands.editProps.description",
        destructive: true,
        idempotent: true,
    },
    stepLabel: () => tolgee.t("commands.editProps.step"),
    run: async (p, ctx): Promise<CommandResult> => {
        if (
            p.name === undefined &&
            p.color === undefined &&
            p.surface === undefined &&
            p.locked === undefined &&
            p.outline === undefined
        )
            return invalid(
                "props",
                "at least one of name, color, surface, locked or outline besides props",
            );
        const planned = await planOf(p, ctx.db);
        if ("refusal" in planned) return planned.refusal;
        const target = "target" in planned ? planned.target : undefined;
        if (ctx.dryRun) {
            // The props the write would change, as the write tells (a value already there doesn't)
            const ids = new Set(planned.items.map((i) => i.itemId));
            for (const write of planned.outlines)
                if (await outlineChanges(ctx.db, write)) ids.add(write.itemId);
            const props = (await getItems({ db: ctx.db }))
                .filter((i) => ids.has(i.id))
                .map((i) => i.marcher_id);
            return succeed(
                props.length === 0
                    ? tolgee.t("commands.results.unchanged")
                    : tolgee.t("commands.editProps.summaryDryRun", {
                          count: props.length,
                      }),
                {
                    ...(target ? { target } : {}),
                    changed: { props },
                    dryRun: true,
                },
            );
        }
        const written = await writeStep(ctx, "editProps", async (tx) => {
            // Again inside the write, from the props as they are now
            const now = await planOf(p, tx);
            if ("refusal" in now) throw new RefusedInWrite(now.refusal);
            const outlines: typeof now.outlines = [];
            for (const write of now.outlines)
                if (await outlineChanges(tx, write)) outlines.push(write);
            if (now.items.length === 0 && outlines.length === 0)
                throw new NothingChanged(null);
            if (now.items.length > 0)
                await updateItemsInTransaction({
                    tx,
                    modifiedItems: now.items,
                });
            for (const write of outlines)
                await setItemGeometryInTransaction({ ...write, tx });
            return new Set([
                ...now.items.map((i) => i.itemId),
                ...outlines.map((o) => o.itemId),
            ]);
        });
        if ("refusal" in written) return written.refusal;
        if (!written.committed)
            return succeed(tolgee.t("commands.results.unchanged"), {
                ...(target ? { target } : {}),
                changed: { props: [] },
            });
        // The panels, the field and the 3D View see the write (ADR 0022 §4.6)
        await queryClient.invalidateQueries({ queryKey: itemKeys.all() });
        await queryClient.invalidateQueries({
            queryKey: itemGeometryKeys.all(),
        });
        await queryClient.invalidateQueries({ queryKey: marcherKeys.all() });
        const items = await getItems({ db: ctx.db });
        const changedProps = items
            .filter((i) => written.result?.has(i.id))
            .map((i) => i.marcher_id);
        return succeed(
            tolgee.t("commands.editProps.summary", {
                count: changedProps.length,
            }),
            {
                ...(target ? { target } : {}),
                changed: { props: changedProps },
            },
        );
    },
};
