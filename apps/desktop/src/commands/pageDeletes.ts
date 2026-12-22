import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { deletePageFlagsInTransaction } from "@/db-functions/pageFlags";
import { deletePagesWithMovesInTransaction } from "@/db-functions/pageDelete";
import { FIRST_PAGE_ID } from "@/db-functions/page";
import { pageMovesOf, readRippleRows } from "@/db-functions/timelineRipple";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { measureKeys } from "@/hooks/queries/useMeasures";
import { invalidatePageQueries } from "@/hooks/queries/usePages";
import { invalidateTagQueries } from "@/hooks/queries/tags/queries";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { idSchema } from "@/agents/agentIds";
import {
    listChangedRefusal,
    marcherSnapshotSchema,
    readListedPerformers,
    refuseIfListChanged,
    sameListedPerformers,
    verifyListedSnapshots,
} from "./marchers";
import { refuse, succeed } from "./runCommand";
import { RefusedInWrite, writeStep } from "./writeStep";
import type { CommandRefusal, CommandResult } from "./result";
import type { CommandDefinition } from "./types";

/**
 * **Delete page** and **Delete page and its moves** for agents (council plan 2026-12-11, Structure
 * and checks): the page box menu's two deletes, each one undo step, running the same writes the
 * person's menu runs (`deletePageFlagsInTransaction`, `deletePagesWithMovesInTransaction`). An
 * agent reaches them only through `delete_pages`' request card (#357), which lists each page and
 * who loses the motion its own moves or a hold on it held; the write deletes only what it listed.
 *
 * The app has no separate "merge pages": deleting a page's flag is how a page joins the next one
 * (the next page takes its counts, and motion is unchanged), so `delete_pages` with `moves: "keep"`
 * is the merge.
 */

export const pageSnapshotSchema = z
    .object({
        id: z.number().int().positive(),
        name: z.string(),
        counts: z.number().int(),
        /** Who loses the motion the page's own moves held (`pageMovesOf`), with moves "delete" */
        performers: z.array(marcherSnapshotSchema),
        /** And who loses a hold over some of its counts */
        held: z.array(marcherSnapshotSchema),
    })
    .strict();

export type PageSnapshot = z.infer<typeof pageSnapshotSchema>;

/** What `delete_pages` takes, its card and the command alike */
export const deletePagesInput = z
    .object({
        pages: z
            .array(
                idSchema(
                    "pg",
                    "A page's id like pg_31 (not its number). The first page (Home) can't be deleted.",
                ),
            )
            .min(1)
            .max(100)
            .refine((list) => new Set(list).size === list.length, {
                message: "each page once",
            })
            .describe("The pages to delete, by id."),
        moves: z
            .enum(["keep", "delete"])
            .describe(
                '"keep" is the person\'s Delete page: only the page goes, the page after it takes its counts, and motion doesn\'t change (this is how to merge a page into the next one). "delete" is Delete page and its moves: the page\'s own moves go with it, the page before takes its counts, and later pages can look different (the result lists them).',
            ),
    })
    .strict();

const params = deletePagesInput
    .extend({ expected: z.array(pageSnapshotSchema).optional() })
    .strict()
    // The card lists `expected`; deleting a page it didn't list would skip the person's check
    .refine(
        ({ pages, expected }) =>
            expected === undefined ||
            (expected.length === pages.length &&
                expected.every((s) => pages.includes(s.id))),
        { message: "pages must be exactly the listed ids", path: ["pages"] },
    );

export type DeletePagesParams = z.infer<typeof params>;

/** `pageIds` as `delete_pages`' card lists them: each page, and what goes with it */
export async function pageDeleteSnapshots(
    db: DbConnection | DbTransaction,
    pageIds: readonly number[],
    moves: DeletePagesParams["moves"],
): Promise<PageSnapshot[]> {
    const flags = pageFlags((await readShowTiming(db)).pages).filter(
        (f) => f.range && pageIds.includes(f.page.id),
    );
    const rows =
        moves === "delete"
            ? await readRippleRows(db as DbTransaction)
            : { transitions: [], assignments: [], marks: [] };
    const going = flags.map((f) => {
        const gone = new Set(
            pageMovesOf([{ id: f.page.id, ...f.range! }], rows).map(
                (t) => t.id,
            ),
        );
        return rows.assignments
            .filter((a) => gone.has(a.transition_id))
            .map((a) => a.marcher_id);
    });
    // A hold over the page's counts goes or gets shorter: the page before stretches over them
    const held = flags.map((f) =>
        (rows.marks ?? [])
            .filter((m) => m.start < f.range!.end && f.range!.start < m.end)
            .map((m) => m.marcherId),
    );
    const listed = await readListedPerformers(db, [
        ...going.flat(),
        ...held.flat(),
    ]);
    return flags.map((f, i) => ({
        id: f.page.id,
        name: f.page.name,
        counts: f.page.counts,
        performers: listed.filter((p) => going[i]!.includes(p.id)),
        held: listed.filter((p) => held[i]!.includes(p.id)),
    }));
}

/** Whether the pages the card listed still are, and lose the same performers' motion and holds */
export async function verifyListedPages(
    db: DbConnection | DbTransaction,
    expected: readonly PageSnapshot[],
    moves: DeletePagesParams["moves"],
) {
    return verifyListedSnapshots(
        await pageDeleteSnapshots(
            db,
            expected.map((p) => p.id),
            moves,
        ),
        expected,
        (now, listed) =>
            now.name === listed.name &&
            now.counts === listed.counts &&
            sameListedPerformers(now.performers, listed.performers) &&
            sameListedPerformers(now.held, listed.held),
    );
}

/** The card's list for deleting `pages`, or why they can't go */
export async function pageDeletePlan(
    db: DbConnection | DbTransaction,
    pages: readonly number[],
    moves: DeletePagesParams["moves"],
): Promise<{ snapshots: PageSnapshot[] } | { refusal: CommandRefusal }> {
    const refusal = pagesRefusal(pages, await pageCounts(db));
    if (refusal) return { refusal };
    return { snapshots: await pageDeleteSnapshots(db, pages, moves) };
}

/** Each page's counts, in show order */
async function pageCounts(
    db: DbConnection | DbTransaction,
): Promise<{ id: number; counts: number }[]> {
    const { pages } = await readShowTiming(db);
    return pages.map((page) => ({ id: page.id, counts: page.counts }));
}

/** Why these pages can't be deleted, or undefined when they can */
function pagesRefusal(
    pages: readonly number[],
    known: readonly { id: number }[],
): CommandRefusal | undefined {
    const ids = new Set(known.map((p) => p.id));
    const missing = pages.filter((id) => !ids.has(id));
    if (missing.length > 0)
        return refuse(
            "not_found",
            tolgee.t("commands.refusals.notFound", { param: "pages" }),
            { param: "pages", ids: missing },
        );
    if (pages.includes(FIRST_PAGE_ID))
        return refuse(
            "edit_refused",
            tolgee.t("commands.deletePages.refusedHome"),
            { param: "pages", ids: [FIRST_PAGE_ID] },
        );
    return undefined;
}

/** What the delete did, for the result */
interface Deleted {
    deleted: number[];
    /** Pages left whose counts or positions changed, in show order */
    changed: number[];
    /** Of those, the pages whose flag shows anyone somewhere else (with moves only) */
    lookDifferent: number;
    /**
     * Deleted pages at the show's end, after every page left: no page after them takes their
     * counts (with moves kept)
     */
    atEnd: number;
}

/** How many of the last pages in `order` are among `deleted`, counting back from the end */
function deletedAtEnd(
    order: readonly { id: number }[],
    deleted: readonly number[],
): number {
    let n = 0;
    for (
        let i = order.length - 1;
        i >= 0 && deleted.includes(order[i]!.id);
        i--
    )
        n++;
    return n;
}

export const deletePagesCommand: CommandDefinition<DeletePagesParams> = {
    id: "deletePages",
    params,
    writes: true,
    stepLabel: ({ pages, moves }) =>
        tolgee.t(
            moves === "delete"
                ? "commands.deletePages.stepWithMoves"
                : "commands.deletePages.step",
            { count: new Set(pages).size },
        ),
    run: async ({ pages, moves, expected }, ctx): Promise<CommandResult> => {
        const wanted = [...new Set(pages)];
        const refused = pagesRefusal(wanted, await pageCounts(ctx.db));
        if (refused) return refused;
        if (ctx.dryRun) {
            const stale = expected
                ? listChangedRefusal(
                      await verifyListedPages(ctx.db, expected, moves),
                      "agents.tools.deletePages.listChanged",
                      "pages",
                  )
                : null;
            if (stale) return stale;
            return succeed(
                tolgee.t("commands.deletePages.summaryDryRun", {
                    count: wanted.length,
                }),
                { target: { pages: wanted }, dryRun: true },
            );
        }
        const written = await writeStep(
            ctx,
            "deletePages",
            async (tx): Promise<Deleted> => {
                const before = await pageCounts(tx);
                // Again inside the write: the pages may have changed while it waited for the lock
                const now = pagesRefusal(wanted, before);
                if (now) throw new RefusedInWrite(now);
                if (expected)
                    refuseIfListChanged(
                        await verifyListedPages(tx, expected, moves),
                        "agents.tools.deletePages.listChanged",
                        "pages",
                    );
                const pageIds = new Set(wanted);
                let lookDifferent: number[] = [];
                if (moves === "delete")
                    lookDifferent = (
                        await deletePagesWithMovesInTransaction({ tx, pageIds })
                    ).changedPages.map((p) => p.id);
                else await deletePageFlagsInTransaction({ tx, pageIds });
                const countsBefore = new Map(
                    before.map((p) => [p.id, p.counts]),
                );
                const after = await pageCounts(tx);
                const changed = after
                    .filter(
                        (p) =>
                            p.counts !== countsBefore.get(p.id) ||
                            lookDifferent.includes(p.id),
                    )
                    .map((p) => p.id);
                return {
                    deleted: wanted,
                    changed,
                    lookDifferent: lookDifferent.length,
                    atEnd: deletedAtEnd(before, wanted),
                };
            },
        );
        if ("refusal" in written) return written.refusal;
        // The page and tag queries see the write (ADR 0022 §4.6), as the person's delete does
        await invalidatePageQueries(queryClient);
        await queryClient.invalidateQueries({ queryKey: measureKeys.all() });
        invalidateTagQueries(queryClient);
        const { deleted, changed, lookDifferent, atEnd } = written.result;
        const summary =
            moves === "delete"
                ? tolgee.t("commands.deletePages.summaryWithMoves", {
                      count: deleted.length,
                      changed: lookDifferent,
                  })
                : atEnd > 0
                  ? // The last page's counts join no page: the page before it keeps its own
                    tolgee.t("commands.deletePages.summaryAtEnd", {
                        count: deleted.length,
                        atEnd,
                        others: deleted.length - atEnd,
                    })
                  : tolgee.t("commands.deletePages.summary", {
                        count: deleted.length,
                    });
        return succeed(summary, {
            target: { pages: deleted },
            changed: { removed_pages: deleted, pages: changed },
        });
    },
};
