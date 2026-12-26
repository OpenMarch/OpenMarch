import { usePendingMarcherDeletionsStore } from "@/stores/PendingMarcherDeletionsStore";
import { db, schema } from "@/global/database/db";
import { reportMilestone } from "@/analytics/usageEvents";
import { eq } from "drizzle-orm";
import {
    queryOptions,
    mutationOptions,
    QueryClient,
} from "@tanstack/react-query";
import { queryClient } from "@/global/queryClient";
import { conToastError } from "@/utilities/utils";
import tolgee from "@/global/singletons/Tolgee";
import { toastTimelineError } from "@/timeline/timelineErrorMessages";
import {
    DbConnection,
    createMarchers,
    getMarchers,
    getMarcherRowsIncludingItems,
    deleteMarchers,
    updateMarchers,
    NewMarcherArgs,
    ModifiedMarcherArgs,
} from "@/db-functions";
import Marcher, { dbMarcherToMarcher } from "@/global/classes/Marcher";
import { DEFAULT_STALE_TIME } from "./constants";
import { cueKeys } from "./useCues";
import { marcherAppearancesKeys } from "./marcherAppearancesKeys";
import { setLocked } from "@/db-functions/lockedItems";
import { tagKeys } from "./tags/queries";

const { marchers } = schema;

const KEY_BASE = "marchers";

// Query key factory
export const marcherKeys = {
    /** This should almost never be used unless you absolutely need every marcher in the show at one time */
    all: () => [KEY_BASE] as const,
    byId: (marcherId: number) => [KEY_BASE, "id", marcherId] as const,
    byStartBeat: (startBeat: number) =>
        [KEY_BASE, "startBeat", startBeat] as const,
    single: (marcherId: number) => [KEY_BASE, "single", marcherId] as const,
    /** Every marchers row, items included (`allMarcherRowsQueryOptions`) */
    rowsIncludingItems: () => [KEY_BASE, "rowsIncludingItems"] as const,
};

const marcherQueries = {
    getAll: async (db: DbConnection): Promise<Marcher[]> => {
        return (await getMarchers({ db })).map(dbMarcherToMarcher);
    },
    getAllRows: async (db: DbConnection): Promise<Marcher[]> => {
        return (await getMarcherRowsIncludingItems({ db })).map(
            dbMarcherToMarcher,
        );
    },
    getById: async (
        db: DbConnection,
        marcherId: number,
    ): Promise<Marcher | undefined> => {
        const dbMarcher = await db.query.marchers.findFirst({
            where: eq(marchers.id, marcherId),
        });
        return dbMarcher ? dbMarcherToMarcher(dbMarcher) : undefined;
    },
};

/**
 * The performers in the show (`getMarchers`): every marcher except items, the props and
 * equipment rows. Use it wherever "every marcher" means performers, which is nearly everywhere.
 */
export const allMarchersQueryOptions = () => {
    return queryOptions<Marcher[]>({
        queryKey: marcherKeys.all(),
        queryFn: async () => {
            return await marcherQueries.getAll(db);
        },
        staleTime: DEFAULT_STALE_TIME,
    });
};

/**
 * Every marchers row, items (props and equipment) included (`getMarcherRowsIncludingItems`):
 * only for code that draws, selects or writes items too, such as the field and the selection.
 * Check rows with `isPerformer` where they need telling apart.
 */
export const allMarcherRowsQueryOptions = () => {
    return queryOptions<Marcher[]>({
        queryKey: marcherKeys.rowsIncludingItems(),
        queryFn: async () => {
            return await marcherQueries.getAllRows(db);
        },
        staleTime: DEFAULT_STALE_TIME,
    });
};

export const marcherQueryByIdOptions = (id: number) => {
    return queryOptions<Marcher | undefined>({
        queryKey: marcherKeys.byId(id),
        queryFn: async () => {
            return await marcherQueries.getById(db, id);
        },
        staleTime: DEFAULT_STALE_TIME,
    });
};

export const fetchMarchers = () => {
    void queryClient.invalidateQueries({ queryKey: [KEY_BASE] });
};

/** Refreshes the marchers, then their looks, which are built from the marchers' cache */
const refreshMarchers = async (qc: QueryClient) => {
    await qc.invalidateQueries({ queryKey: marcherKeys.all() });
    await qc.invalidateQueries({ queryKey: marcherAppearancesKeys.all() });
};

/**
 * The new marchers also get a home and a holding slot in each page move (P7.3).
 */
export const createMarchersMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationFn: (newMarchers: NewMarcherArgs[]) =>
            createMarchers({ db, newMarchers }),
        onSuccess: async (_, variables) => {
            reportMilestone("marchers added", {
                count: variables.length,
                source: "editor",
            });
            await refreshMarchers(qc);
        },
        onError: (e, variables) => {
            toastTimelineError(
                e,
                tolgee.t("marchers.errors.create"),
                variables,
            );
        },
    });
};

export const updateMarchersMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationFn: (modifiedMarchers: ModifiedMarcherArgs[]) =>
            updateMarchers({ db, modifiedMarchers }),
        onSuccess: () => {
            void refreshMarchers(qc);
        },
        onError: (e, variables) => {
            conToastError(tolgee.t("marchers.errors.update"), e, variables);
        },
    });
};

/** Locks or unlocks marchers, props and equipment (`setLocked`), whichever `marcherIds` name */
export const setLockedMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationFn: ({
            marcherIds,
            locked,
        }: {
            marcherIds: readonly number[];
            locked: boolean;
        }) => setLocked({ db, marcherIds, locked }),
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: marcherKeys.all() });
            // The items' table name, as `itemKeys.all()`, which this file can't import
            void qc.invalidateQueries({ queryKey: ["items"] });
        },
        onError: (e, variables) => {
            conToastError(tolgee.t("marchers.errors.update"), e, variables);
        },
    });
};

/** Every deletion of marchers, to ask whether one is still being written */
export const deleteMarchersMutationKey = [KEY_BASE, "delete"] as const;

/**
 * The deleted marchers' slots are also compacted where that moves no one (P7.3).
 */
export const deleteMarchersMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationKey: deleteMarchersMutationKey,
        mutationFn: (marcherIds: Set<number>) =>
            deleteMarchers({ db, marcherIds }),
        onSuccess: (_, variables) => {
            // Out of the list too, so they don't show again, unmarked, until it reloads
            qc.setQueryData(allMarchersQueryOptions().queryKey, (existing) =>
                existing?.filter((marcher) => !variables.has(marcher.id)),
            );
            // Here, not in the list, which may be gone by now: an undo must not bring them back
            // still marked for deletion
            usePendingMarcherDeletionsStore.getState().forget(variables);
            // Their tags first: a new marcher can take a deleted one's id, and would get its colors
            void qc
                .invalidateQueries({ queryKey: tagKeys.allMarcherTags() })
                .then(() => refreshMarchers(qc));
            // The deleted marchers left their cues, and a cue left with nobody went too
            void qc.invalidateQueries({ queryKey: cueKeys.all() });
        },
        onError: (e, variables) => {
            toastTimelineError(
                e,
                tolgee.t("marchers.errors.delete"),
                variables,
            );
        },
    });
};
