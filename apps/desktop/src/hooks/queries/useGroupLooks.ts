import {
    mutationOptions,
    queryOptions,
    type QueryClient,
} from "@tanstack/react-query";
import { db } from "@/global/database/db";
import { getGroupLooks, updateGroupLooks } from "@/db-functions/view3dLooks";
import type { GroupLooksChange } from "@/view3d/core/marchers/groupLooks";
import { conToastError } from "@/utilities/utils";
import tolgee from "@/global/singletons/Tolgee";
import { DEFAULT_STALE_TIME } from "./constants";

/**
 * The key base matches the table name, so undo and redo (which invalidate by
 * table name) refresh this query too.
 */
const KEY_BASE = "view3d_looks";

export const groupLooksKeys = { all: () => [KEY_BASE] as const };

/** How the show's groups look, apart from its venue. */
export const groupLooksQueryOptions = () =>
    queryOptions({
        queryKey: groupLooksKeys.all(),
        queryFn: () => getGroupLooks({ db }),
        staleTime: DEFAULT_STALE_TIME,
    });

/** Stores a change as one undo step, then refreshes the looks. */
export const updateGroupLooksMutationOptions = (qc: QueryClient) =>
    mutationOptions({
        mutationFn: (change: GroupLooksChange) =>
            updateGroupLooks({ db, change }),
        onSuccess: () =>
            qc.invalidateQueries({ queryKey: groupLooksKeys.all() }),
        onError: (error) => {
            conToastError(tolgee.t("view3d.hair.saveFailed"), error);
        },
    });
