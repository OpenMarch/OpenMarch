import { eq } from "drizzle-orm";
import { readPageGrid } from "@/db-functions/timelineRipple";
import {
    transactionWithHistory,
    updatePagesInTransaction,
    type DbConnection,
} from "@/db-functions";
import { addPageFlagInTransaction } from "@/db-functions/pageFlags";
import { isBasicMode } from "@/stores/EditorModeStore";
import { db, schema } from "@/global/database/db";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { allDatabaseMeasuresQueryOptions } from "@/hooks/queries";
import { invalidatePageQueries } from "@/hooks/queries/usePages";
import { conToastError } from "@/utilities/utils";
import tolgee from "@/global/singletons/Tolgee";
import { splitPageBeat } from "@/global/classes/Page";
import Page from "@/global/classes/Page";
import { showDroppedAtFlagToast } from "@/shapes/placed/leftOutToast";

// Types
export type SplitPageArgs = {
    page: Pick<Page, "id" | "beats">;
    /**
     * Basic (README "Basic's panel"): also split each marcher's move at the new flag, so no simple
     * move crosses it (`addPageFlagInTransaction`)
     */
    splitMoves?: boolean;
};

/**
 * Split page: the timeline's **+** at the page's middle count, so the page keeps its flag and all
 * that is on it (notes, tag looks, moves). The number stays with the first half: the new page takes
 * it, and this page, now the second half, becomes a subset.
 */
// Database operation function (private, prefixed with _)
export const _splitPage = async ({
    page,
    splitMoves = false,
    database = db,
}: SplitPageArgs & { database?: DbConnection }) => {
    const middle = splitPageBeat(page);
    if (!middle) {
        throw new Error("Failed to split page");
    }

    const added = await transactionWithHistory(
        database,
        "splitPage",
        async (tx) => {
            const { beatIds, pages } = await readPageGrid(tx);
            const beat = beatIds.indexOf(middle.id);
            // The pages on screen can be behind the database: cut only the page asked for
            const box = pages.find((p) => p.id === page.id);
            if (!box || beat <= box.start || beat >= box.end)
                throw new Error(
                    "The page no longer holds the count to split at",
                );
            const row = await tx
                .select({ isSubset: schema.pages.is_subset })
                .from(schema.pages)
                .where(eq(schema.pages.id, page.id))
                .get();
            const added = await addPageFlagInTransaction({
                tx,
                beat,
                splitMoves,
                subset: row?.isSubset === 1,
            });
            await updatePagesInTransaction({
                modifiedPages: [{ id: page.id, is_subset: true }],
                tx,
            });
            return added;
        },
    );
    // Members of a shape the split's re-cut left in other moves (`droppedFromShapes`)
    if (added.splitMoves?.droppedFromShapes)
        showDroppedAtFlagToast(added.splitMoves.droppedFromShapes);
};

// React Query mutation hook
const useSplitPageMutation = <TArgs>(
    mutationFn: (args: TArgs) => Promise<void>,
    errorKey: string,
) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn,
        onSuccess: async () => {
            // The last page's counts too, which splitting it changes
            await invalidatePageQueries(queryClient);
            void queryClient.invalidateQueries({
                queryKey: allDatabaseMeasuresQueryOptions().queryKey,
            });
        },
        onError: (error) => {
            conToastError(tolgee.t(errorKey), error);
            // A refusal can mean the page list is behind the show: read it again
            void invalidatePageQueries(queryClient);
        },
    });
};

// Public mutation hook
export const useSplitPage = () => {
    return useSplitPageMutation(
        (args: SplitPageArgs) =>
            _splitPage({
                ...args,
                splitMoves: isBasicMode(),
            }),
        "inspector.page.split.error",
    );
};
