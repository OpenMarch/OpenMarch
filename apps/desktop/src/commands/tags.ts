import { z } from "zod";
import { inArray } from "drizzle-orm";
import tolgee from "@/global/singletons/Tolgee";
import { schema } from "@/global/database/db";
import { queryClient } from "@/global/queryClient";
import { idSchema } from "@/agents/agentIds";
import { setStepLabel } from "@/db-functions/history";
import {
    _createMarcherTagsInTransaction,
    _createTagsInTransaction,
    _deleteMarcherTagsInTransaction,
    deleteTagsInTransaction,
    marcherTagIdsOf,
    updateTagsInTransaction,
} from "@/db-functions/tag";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { refreshTagQueries } from "@/hooks/queries/tags/queries";
import { refuse, succeed } from "./runCommand";
import { writeStep } from "./writeStep";
import type { CommandRefusal } from "./result";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * **Tags** for agents (fork #357), the Inspector's tag row (`TagEditor`) as two tools:
 * - `tag_marchers`: make a tag from marchers ("New tag with selected"), or give a tag to marchers
 *   and take it off them ("Add selected to tag", "Remove selected from tag");
 * - `edit_tags`: rename and delete tags.
 * A tag is a label on marchers and props. Deleting one also deletes its looks (`tag_appearances`,
 * by the file's cascade, as the person's Delete does); marchers, positions and cues stay. Both
 * are one undo step, read the show once and write it unchanged since the call arrived (the
 * revision check inside `writeStep`).
 */

const tagId = (what = "") =>
    idSchema(
        "tg",
        `The tag's id like tg_3, from list_marchers. ${what}`.trim(),
    );
const tagName = z.string().trim().min(1).max(100);
const marcherIds = (what: string) =>
    z.array(idSchema("m")).min(1).max(1000).optional().describe(what);

const tagMarchersParams = z
    .object({
        tag: tagId("Give tag or new_tag.").optional(),
        new_tag: tagName
            .optional()
            .describe(
                "The name of a new tag for the marchers in `add`. Give tag or new_tag.",
            ),
        add: marcherIds(
            "Marchers or props to give the tag; ones that have it already are left as they are.",
        ),
        remove: marcherIds(
            "Marchers or props to take the tag off; ones without it are left as they are. Not with new_tag.",
        ),
    })
    .strict()
    .refine((p) => (p.tag === undefined) !== (p.new_tag === undefined), {
        message: "give tag or new_tag",
        path: ["tag"],
    })
    .refine(
        (p) =>
            p.new_tag === undefined
                ? p.add !== undefined || p.remove !== undefined
                : p.add !== undefined && p.remove === undefined,
        {
            message: "new_tag takes add; tag takes add or remove",
            path: ["add"],
        },
    )
    .refine((p) => !p.add?.some((id) => p.remove?.includes(id)), {
        message: "a marcher in both add and remove",
        path: ["remove"],
    });

const editTagsParams = z
    .object({
        rename: z
            .array(z.object({ tag: tagId(), name: tagName }).strict())
            .min(1)
            .max(200)
            .optional()
            .describe("Tags to rename, each with its new name."),
        delete: z
            .array(tagId())
            .min(1)
            .max(200)
            .optional()
            .describe(
                "Tags to delete. Their marchers stay; the tag's looks on every page go with it.",
            ),
    })
    .strict()
    .refine((p) => p.rename !== undefined || p.delete !== undefined, {
        message: "give rename or delete",
        path: ["rename"],
    })
    .refine(
        (p) => {
            const ids = [
                ...(p.rename ?? []).map((r) => r.tag),
                ...(p.delete ?? []),
            ];
            return new Set(ids).size === ids.length;
        },
        { message: "each tag once", path: ["delete"] },
    );

export type TagMarchersParams = z.infer<typeof tagMarchersParams>;
export type EditTagsParams = z.infer<typeof editTagsParams>;

/** The show's tags, marchers rows and tag links, as the commands read them */
async function readTags(db: DbConnection) {
    const [tags, marchers, links] = await Promise.all([
        db.select().from(schema.tags).all(),
        db.select({ id: schema.marchers.id }).from(schema.marchers).all(),
        db.select().from(schema.marcher_tags).all(),
    ]);
    return {
        tags,
        tagIds: new Set(tags.map((tag) => tag.id)),
        marcherIds: new Set(marchers.map((m) => m.id)),
        links,
    };
}

/** The ids in `ids` the show doesn't have, as a refusal naming `param` */
function missing(
    have: ReadonlySet<number>,
    ids: readonly number[] | undefined,
    param: string,
    idsKind: "m" | "tg",
): CommandRefusal | undefined {
    const gone = (ids ?? []).filter((id) => !have.has(id));
    if (gone.length === 0) return undefined;
    const reason =
        idsKind === "tg"
            ? tolgee.t("commands.tags.tagNotFound")
            : tolgee.t("commands.tags.marchersNotFound");
    return refuse("not_found", reason, { param, ids: gone, idsKind });
}

/** Runs `write` as the step, then refreshes the tag queries so the next read sees it */
async function writeTags<R>(
    ctx: CommandContext,
    name: string,
    write: (tx: DbTransaction) => Promise<R>,
) {
    const written = await writeStep(ctx, name, write);
    if (!("refusal" in written)) await refreshTagQueries(queryClient);
    return written;
}

export const tagMarchersCommand: CommandDefinition<TagMarchersParams> = {
    id: "tagMarchers",
    params: tagMarchersParams,
    writes: true,
    forAgents: {
        name: "tag_marchers",
        titleKey: "commands.tags.tagMarchers.title",
        descriptionKey: "commands.tags.tagMarchers.description",
        // `remove` deletes tag links, and with them the tag's looks on those marchers
        destructive: true,
        idempotent: false,
    },
    stepLabel: (p) =>
        tolgee.t(
            p.new_tag === undefined
                ? "commands.tags.tagMarchers.step"
                : "commands.tags.tagMarchers.stepNew",
        ),
    run: async (p, ctx) => {
        const { tagIds, marcherIds, links } = await readTags(ctx.db);
        const refusal =
            missing(tagIds, p.tag === undefined ? [] : [p.tag], "tag", "tg") ??
            missing(marcherIds, p.add, "add", "m") ??
            missing(marcherIds, p.remove, "remove", "m");
        if (refusal) return refusal;

        const members = new Set(
            links.filter((l) => l.tag_id === p.tag).map((l) => l.marcher_id),
        );
        const toAdd = [...new Set(p.add)].filter((id) => !members.has(id));
        const toRemove =
            p.tag === undefined
                ? []
                : marcherTagIdsOf(links, p.tag, new Set(p.remove));
        const removed = links
            .filter((l) => toRemove.includes(l.id))
            .map((l) => l.marcher_id);
        const counts = { added: toAdd.length, removed: removed.length };
        if (p.tag !== undefined && toAdd.length + toRemove.length === 0)
            return succeed(tolgee.t("commands.tags.tagMarchers.nothing"));
        if (ctx.dryRun)
            return succeed(
                tolgee.t("commands.tags.tagMarchers.summaryDryRun", counts),
                {
                    dryRun: true,
                },
            );

        const written = await writeTags(ctx, "tagMarchers", async (tx) => {
            // As the person's "New tag with selected" (`createNewTagFromMarcherIds`)
            const id =
                p.tag ??
                (
                    await _createTagsInTransaction({
                        tx,
                        newTags: [{ name: p.new_tag }],
                    })
                )[0]!.id;
            if (toAdd.length > 0)
                await _createMarcherTagsInTransaction({
                    tx,
                    newMarcherTags: toAdd.map((marcher_id) => ({
                        marcher_id,
                        tag_id: id,
                    })),
                });
            if (toRemove.length > 0)
                await _deleteMarcherTagsInTransaction({
                    tx,
                    marcherTagIds: new Set(toRemove),
                });
            return id;
        });
        if ("refusal" in written) return written.refusal;
        return succeed(
            tolgee.t(
                p.tag === undefined
                    ? "commands.tags.tagMarchers.summaryNew"
                    : "commands.tags.tagMarchers.summary",
                counts,
            ),
            {
                changed: {
                    tags: [written.result],
                    marchers: [...toAdd, ...removed],
                },
            },
        );
    },
};

export const editTagsCommand: CommandDefinition<EditTagsParams> = {
    id: "editTags",
    params: editTagsParams,
    writes: true,
    forAgents: {
        name: "edit_tags",
        titleKey: "commands.tags.editTags.title",
        descriptionKey: "commands.tags.editTags.description",
        destructive: true,
        idempotent: false,
    },
    // Named again in `run` once the renames that change something are known
    stepLabel: (p) =>
        tolgee.t("commands.tags.editTags.step", {
            renamed: p.rename?.length ?? 0,
            deleted: p.delete?.length ?? 0,
        }),
    run: async (p, ctx) => {
        const { tags, tagIds } = await readTags(ctx.db);
        const refusal =
            missing(
                tagIds,
                p.rename?.map((r) => r.tag),
                "rename",
                "tg",
            ) ?? missing(tagIds, p.delete, "delete", "tg");
        if (refusal) return refusal;

        // As the person's Rename: a name it already has is no change
        const renames = (p.rename ?? []).filter(
            (r) => tags.find((tag) => tag.id === r.tag)!.name !== r.name,
        );
        const deletes = p.delete ?? [];
        if (renames.length + deletes.length === 0)
            return succeed(tolgee.t("commands.tags.editTags.nothing"));
        // Their looks go by the cascade; counted first, so a dry run says what a delete takes
        const looks =
            deletes.length === 0
                ? 0
                : (
                      await ctx.db
                          .select({ id: schema.tag_appearances.id })
                          .from(schema.tag_appearances)
                          .where(
                              inArray(schema.tag_appearances.tag_id, deletes),
                          )
                          .all()
                  ).length;
        const counts = {
            renamed: renames.length,
            deleted: deletes.length,
            looks,
        };
        setStepLabel(ctx.db, tolgee.t("commands.tags.editTags.step", counts));
        if (ctx.dryRun)
            return succeed(
                tolgee.t("commands.tags.editTags.summaryDryRun", counts),
                {
                    dryRun: true,
                },
            );

        const written = await writeTags(ctx, "editTags", async (tx) => {
            if (renames.length > 0)
                await updateTagsInTransaction({
                    tx,
                    modifiedTags: renames.map((r) => ({
                        id: r.tag,
                        name: r.name,
                    })),
                });
            if (deletes.length > 0)
                await deleteTagsInTransaction({
                    tx,
                    tagIds: new Set(deletes),
                });
        });
        if ("refusal" in written) return written.refusal;
        return succeed(tolgee.t("commands.tags.editTags.summary", counts), {
            changed: {
                ...(renames.length > 0
                    ? { tags: renames.map((r) => r.tag) }
                    : {}),
                ...(deletes.length > 0 ? { removed_tags: deletes } : {}),
            },
        });
    },
};
