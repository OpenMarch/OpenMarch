import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { appendPageOfCountsInTransaction } from "@/db-functions/appendPages";
import {
    FIRST_PAGE_ID,
    updatePagesInTransaction,
    type ModifiedPageArgs,
} from "@/db-functions/page";
import {
    addPageFlagInTransaction,
    movePageFlagInTransaction,
    pageFlagMoveBlockAt,
    pageFlagMoveLimitsInTransaction,
} from "@/db-functions/pageFlags";
import { readPageGrid } from "@/db-functions/timelineRipple";
import { measureKeys } from "@/hooks/queries/useMeasures";
import { invalidatePageQueries } from "@/hooks/queries/usePages";
import { isBasicMode } from "@/stores/EditorModeStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { idSchema } from "@/agents/agentIds";
import { notFound, refuse, refused, succeed } from "./runCommand";
import { isolationRefusal } from "./when";
import {
    NothingChanged,
    planAndWrite,
    RefusedInWrite,
    summaryOf,
    writeStep,
} from "./writeStep";
import type { CommandRefusal, CommandResult } from "./result";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * Page commands for agents (fork #1600, #357): **Add pages** after the last one, **Split page** at
 * a count, the Inspector's Subset and notes (**Edit pages**), and a page flag's drag (**Move page
 * flag**), each one undo step. They run the timeline's own page writes, so a page an agent adds is
 * the page the person's + would add.
 */

/** The pages as `new_pages` lists them: id, name and counts, in show order */
async function pagesNow(ctx: CommandContext) {
    const { pages } = await readShowTiming(ctx.db);
    return pages.map((page) => ({
        id: page.id,
        name: page.name,
        counts: page.counts,
    }));
}

/** The page queries see the write (ADR 0022 §4.6) */
async function refreshPages(): Promise<void> {
    await invalidatePageQueries(queryClient);
    await queryClient.invalidateQueries({ queryKey: measureKeys.all() });
}

// ---------------------------------------------------------------------------------------------
// add_pages

const addParams = z
    .object({
        counts: z
            .array(z.number().int().min(1).max(256))
            .min(1)
            .max(100)
            .describe(
                "One entry per new page, in order: how many counts each has. [16, 16, 8] adds three pages after the last one.",
            ),
        subset: z
            .boolean()
            .optional()
            .describe(
                "When true, each added page is a subset page (numbered with a letter after the previous page, like 6A, 6B).",
            ),
    })
    .strict();

export type AddPagesParams = z.infer<typeof addParams>;

export const addPagesCommand: CommandDefinition<AddPagesParams> = {
    id: "addPages",
    params: addParams,
    writes: true,
    forAgents: {
        name: "add_pages",
        titleKey: "commands.addPages.title",
        descriptionKey: "commands.addPages.description",
        destructive: false,
        idempotent: false,
    },
    stepLabel: ({ counts }) =>
        tolgee.t("commands.addPages.step", { count: counts.length }),
    run: async ({ counts, subset }, ctx): Promise<CommandResult> => {
        if (ctx.dryRun)
            return succeed(
                tolgee.t("commands.addPages.summaryDryRun", {
                    count: counts.length,
                }),
                { dryRun: true },
            );
        const written = await writeStep(ctx, "addPages", async (tx) => {
            const ids: number[] = [];
            for (const count of counts)
                ids.push(
                    (
                        await appendPageOfCountsInTransaction({
                            tx,
                            counts: count,
                            subset: subset ?? false,
                        })
                    ).page.id,
                );
            return ids;
        });
        if ("refusal" in written) return written.refusal;
        const added = written.result;
        await refreshPages();
        const made = (await pagesNow(ctx)).filter((page) =>
            added.includes(page.id),
        );
        return succeed(
            tolgee.t("commands.addPages.summary", {
                count: added.length,
                first: made[0]?.name ?? "",
                last: made[made.length - 1]?.name ?? "",
            }),
            { changed: { pages: added }, new_pages: made },
        );
    },
};

// ---------------------------------------------------------------------------------------------
// split_page

const splitParams = z
    .object({
        page: idSchema(
            "pg",
            "The id of the page to split, like pg_31 (not its number, and not the first page, Home).",
        ),
        at_count: z
            .number()
            .int()
            .min(1)
            .describe(
                "The count to split at, from 1 to the page's counts minus 1. Counts 1 to at_count become a new page before it; the rest stay in this page, which keeps its id. Later pages are numbered one higher unless subset is true.",
            ),
        subset: z
            .boolean()
            .optional()
            .describe(
                "When true, the new page is a subset page (like 2A), so later pages keep their numbers.",
            ),
    })
    .strict();

export type SplitPageParams = z.infer<typeof splitParams>;

/** The beat to split `page` at, or why it can't be split there */
async function splitBeat(
    db: DbConnection | DbTransaction,
    page: number,
    atCount: number,
): Promise<{ beat: number } | { refusal: CommandRefusal }> {
    const { pages } = await readShowTiming(db);
    const flag = pageFlags(pages).find((f) => f.page.id === page);
    if (!flag)
        return {
            refusal: refuse(
                "not_found",
                tolgee.t("commands.refusals.notFound", { param: "page" }),
                { param: "page", ids: [page] },
            ),
        };
    const { range } = flag;
    if (!range || atCount >= range.end - range.start)
        return {
            refusal: refuse(
                "invalid_params",
                tolgee.t("commands.splitPage.refusedCount"),
                { param: "at_count" },
            ),
        };
    return { beat: range.start + atCount };
}

export const splitPageCommand: CommandDefinition<SplitPageParams> = {
    id: "splitPage",
    params: splitParams,
    writes: true,
    forAgents: {
        name: "split_page",
        titleKey: "commands.splitPage.title",
        descriptionKey: "commands.splitPage.description",
        destructive: false,
        idempotent: false,
    },
    stepLabel: ({ at_count }) =>
        tolgee.t("commands.splitPage.step", { count: at_count }),
    stepPage: ({ page }) => page,
    run: async ({ page, at_count, subset }, ctx): Promise<CommandResult> => {
        const checked = await splitBeat(ctx.db, page, at_count);
        if ("refusal" in checked) return checked.refusal;
        if (ctx.dryRun)
            return succeed(tolgee.t("commands.splitPage.summaryDryRun"), {
                dryRun: true,
            });
        const written = await writeStep(ctx, "splitPage", async (tx) => {
            // Again inside the write: a page edit that landed while this call waited
            // for the history lock could have moved or deleted the page
            const now = await splitBeat(tx, page, at_count);
            if ("refusal" in now) throw new RefusedInWrite(now.refusal);
            return (
                await addPageFlagInTransaction({
                    tx,
                    beat: now.beat,
                    // Basic splits each move at the new flag, as its + does
                    splitMoves: isBasicMode(),
                    subset: subset ?? false,
                })
            ).page.id;
        });
        if ("refusal" in written) return written.refusal;
        const added = written.result;
        await refreshPages();
        const pages = await pagesNow(ctx);
        const made = pages.filter((p) => p.id === added);
        return succeed(
            tolgee.t("commands.splitPage.summary", {
                made: made[0]?.name ?? "",
                kept: pages.find((p) => p.id === page)?.name ?? "",
            }),
            {
                target: { page },
                changed: { pages: [added, page] },
                new_pages: made,
            },
        );
    },
};

// ---------------------------------------------------------------------------------------------
// edit_pages

const editPagesParams = z
    .object({
        pages: z
            .array(idSchema("pg", "A page's id like pg_31 (not its number)."))
            .min(1)
            .max(100)
            .refine((ids) => new Set(ids).size === ids.length, {
                message: "each page once",
            })
            .describe("The pages to edit, by id."),
        subset: z
            .boolean()
            .optional()
            .describe(
                "Whether each is a subset page (3A instead of 4). Not the first page (Home).",
            ),
        notes: z
            .string()
            .max(10_000)
            .nullable()
            .optional()
            .describe(
                'Page notes, as the Inspector keeps them (HTML or plain text). "" or null clears them.',
            ),
    })
    .strict()
    .refine((p) => p.subset !== undefined || p.notes !== undefined, {
        message: "give subset or notes",
        path: ["subset"],
    });

export type EditPagesParams = z.infer<typeof editPagesParams>;

/** The page rows that change, or why `edit_pages` can't run */
async function editPagesPlan(
    db: DbConnection | DbTransaction,
    { pages: pageIds, subset, notes }: EditPagesParams,
): Promise<{ modified: ModifiedPageArgs[] } | { refusal: CommandRefusal }> {
    const byId = new Map(
        (await readShowTiming(db)).pages.map((p) => [p.id, p]),
    );
    const missing = pageIds.filter((id) => !byId.has(id));
    if (missing.length > 0) return notFound("pages", missing);
    if (subset !== undefined && pageIds.includes(FIRST_PAGE_ID))
        return refused("edit_refused", "commands.editPages.refusedHomeSubset", {
            param: "pages",
            ids: [FIRST_PAGE_ID],
        });
    const nextNotes = notes === "" ? null : notes;
    const modified = pageIds.flatMap((id): ModifiedPageArgs[] => {
        const page = byId.get(id)!;
        const change: ModifiedPageArgs = {
            id,
            ...(subset !== undefined && page.isSubset !== subset
                ? { is_subset: subset }
                : {}),
            ...(nextNotes !== undefined && (page.notes ?? null) !== nextNotes
                ? { notes: nextNotes }
                : {}),
        };
        return Object.keys(change).length > 1 ? [change] : [];
    });
    return { modified };
}

export const editPagesCommand: CommandDefinition<EditPagesParams> = {
    id: "editPages",
    params: editPagesParams,
    writes: true,
    forAgents: {
        name: "edit_pages",
        titleKey: "commands.editPages.title",
        descriptionKey: "commands.editPages.description",
        destructive: false,
        idempotent: true,
    },
    stepLabel: ({ pages }) =>
        tolgee.t("commands.editPages.step", { count: pages.length }),
    stepPage: ({ pages }) => (pages.length === 1 ? pages[0]! : null),
    run: async (params, ctx): Promise<CommandResult> => {
        const out = await planAndWrite(
            ctx,
            "editPages",
            (db) => editPagesPlan(db, params),
            async (tx, { modified }) => {
                if (modified.length === 0) throw new NothingChanged([]);
                await updatePagesInTransaction({ tx, modifiedPages: modified });
                return modified.map((m) => m.id);
            },
        );
        if ("refusal" in out) return out.refusal;
        if (out.committed) await refreshPages();
        const changed = out.written ?? out.planned.modified.map((m) => m.id);
        return succeed(
            summaryOf(
                ctx,
                changed.length > 0,
                [
                    "commands.editPages.summary",
                    "commands.editPages.summaryDryRun",
                ],
                { count: changed.length },
            ),
            { changed: { pages: changed }, dryRun: ctx.dryRun || undefined },
        );
    },
};

// ---------------------------------------------------------------------------------------------
// move_page_flag

const movePageFlagParams = z
    .object({
        page: idSchema(
            "pg",
            "The page whose flag (its last count) moves, by id like pg_31. Not the first page (Home).",
        ),
        by_counts: z
            .number()
            .int()
            .min(-1000)
            .max(1000)
            .optional()
            .describe(
                "Drag the flag this many counts: positive makes the page longer and the next one shorter, negative the other way. Or give `counts`.",
            ),
        counts: z
            .number()
            .int()
            .min(1)
            .max(2000)
            .optional()
            .describe("The page's new number of counts. Or give `by_counts`."),
    })
    .strict()
    .refine((p) => (p.by_counts === undefined) !== (p.counts === undefined), {
        message: "give by_counts or counts",
        path: ["by_counts"],
    });

export type MovePageFlagParams = z.infer<typeof movePageFlagParams>;

/** What stops a flag, in words that name no move (ADR 0022 §6) */
const FLAG_BLOCK_KEYS = {
    flag: "commands.movePageFlag.refusedNeighborFlag",
    leftBehind: "commands.movePageFlag.refusedLeftBehind",
    sharesRange: "commands.movePageFlag.refusedSharesRange",
    inTheWay: "commands.movePageFlag.refusedMoveInWay",
} as const;

/** Where the flag goes and the pages that change, or why not: the drag's own limits */
async function movePageFlagPlan(
    db: DbConnection | DbTransaction,
    { page, by_counts, counts }: MovePageFlagParams,
) {
    const isolated = isolationRefusal();
    if (isolated) return { refusal: { ...isolated, param: "page" } };
    const grid = await readPageGrid(db as DbTransaction);
    const index = grid.pages.findIndex((p) => p.id === page);
    if (index < 0) return notFound("page", [page]);
    if (page === FIRST_PAGE_ID)
        return refused("edit_refused", "commands.movePageFlag.refusedHome", {
            param: "page",
            ids: [page],
        });
    const { start, end: from } = grid.pages[index]!;
    const beat = by_counts === undefined ? start + counts! : from + by_counts;
    const param = by_counts === undefined ? "counts" : "by_counts";
    const pages = [
        page,
        ...grid.pages.slice(index + 1, index + 2).map((p) => p.id),
    ];
    if (beat === from) return { from, beat, pages };
    const limits = await pageFlagMoveLimitsInTransaction({
        tx: db as DbTransaction,
        pageId: page,
    });
    const block =
        beat <= start
            ? ({ kind: "flag" } as const)
            : limits && pageFlagMoveBlockAt(limits, beat);
    if (!block) return { from, beat, pages };
    return refused(
        "edit_refused",
        FLAG_BLOCK_KEYS[block.kind === "move" ? block.reason : "flag"],
        block.kind === "move" && block.timelineId !== undefined
            ? { param, ids: [block.timelineId], idsKind: "mv" }
            : { param },
    );
}

export const movePageFlagCommand: CommandDefinition<MovePageFlagParams> = {
    id: "movePageFlag",
    params: movePageFlagParams,
    writes: true,
    forAgents: {
        name: "move_page_flag",
        titleKey: "commands.movePageFlag.title",
        descriptionKey: "commands.movePageFlag.description",
        destructive: false,
        idempotent: false,
    },
    stepLabel: () => tolgee.t("commands.movePageFlag.step"),
    stepPage: ({ page }) => page,
    run: async (params, ctx): Promise<CommandResult> => {
        const out = await planAndWrite(
            ctx,
            "movePageFlag",
            (db) => movePageFlagPlan(db, params),
            async (tx, { from, beat }) => {
                if (beat === from) throw new NothingChanged(null);
                await movePageFlagInTransaction({
                    tx,
                    pageId: params.page,
                    beat,
                });
            },
        );
        if ("refusal" in out) return out.refusal;
        if (out.committed) await refreshPages();
        const { from, beat, pages } = out.planned;
        const by = beat - from;
        const moved = {
            counts: Math.abs(by),
            direction: by > 0 ? "later" : "earlier",
        };
        return succeed(
            summaryOf(
                ctx,
                by !== 0,
                [
                    "commands.movePageFlag.summary",
                    "commands.movePageFlag.summaryDryRun",
                ],
                moved,
            ),
            {
                target: { page: params.page, beat },
                changed: { pages: by === 0 ? [] : pages },
                dryRun: ctx.dryRun || undefined,
            },
        );
    },
};
