import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { appendPageOfCountsInTransaction } from "@/db-functions/appendPages";
import { transactionWithHistory } from "@/db-functions/history";
import { addPageFlagInTransaction } from "@/db-functions/pageFlags";
import { measureKeys } from "@/hooks/queries/useMeasures";
import { invalidatePageQueries } from "@/hooks/queries/usePages";
import { isBasicMode } from "@/stores/EditorModeStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { idSchema } from "@/agents/agentIds";
import { refuse, succeed } from "./runCommand";
import { timelineRefusal } from "./timelineRefusals";
import type { CommandRefusal, CommandResult } from "./result";
import type { DbTransaction } from "@/db-functions/types";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * Page commands for agents (fork #1600): **Add pages** after the last one, and **Split page** at a
 * count, each one undo step. They run the timeline's own page writes (+ N counts, and + at a
 * beat), so a page an agent adds is the page the person's + would add.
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
    run: async ({ counts }, ctx): Promise<CommandResult> => {
        if (ctx.dryRun)
            return succeed(
                tolgee.t("commands.addPages.summaryDryRun", {
                    count: counts.length,
                }),
                { dryRun: true },
            );
        let added: number[];
        try {
            added = await transactionWithHistory(
                ctx.db,
                "addPages",
                async (tx) => {
                    const ids: number[] = [];
                    for (const count of counts)
                        ids.push(
                            (
                                await appendPageOfCountsInTransaction({
                                    tx,
                                    counts: count,
                                })
                            ).page.id,
                        );
                    return ids;
                },
            );
        } catch (error) {
            if (ctx.committed()) throw error;
            return timelineRefusal(error);
        }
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
                "The count to split at, from 1 to the page's counts minus 1. Counts 1 to at_count become a new page before it; the rest stay in this page, which keeps its id. Later pages are numbered one higher.",
            ),
    })
    .strict();

export type SplitPageParams = z.infer<typeof splitParams>;

/** A refusal found inside the write, which rolls it back */
class RefusedInWrite extends Error {
    constructor(readonly refusal: CommandRefusal) {
        super("Refused inside the write");
        this.name = "RefusedInWrite";
    }
}

/** The beat to split `page` at, or why it can't be split there */
async function splitBeat(
    db: CommandContext["db"] | DbTransaction,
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
    run: async ({ page, at_count }, ctx): Promise<CommandResult> => {
        const checked = await splitBeat(ctx.db, page, at_count);
        if ("refusal" in checked) return checked.refusal;
        if (ctx.dryRun)
            return succeed(tolgee.t("commands.splitPage.summaryDryRun"), {
                dryRun: true,
            });
        let added: number;
        try {
            added = await transactionWithHistory(
                ctx.db,
                "splitPage",
                async (tx) => {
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
                        })
                    ).page.id;
                },
            );
        } catch (error) {
            if (error instanceof RefusedInWrite) return error.refusal;
            if (ctx.committed()) throw error;
            return timelineRefusal(error);
        }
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
