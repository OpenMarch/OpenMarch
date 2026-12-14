import { db } from "@/global/database/db";
import {
    queryOptions,
    mutationOptions,
    QueryClient,
} from "@tanstack/react-query";
import { queryClient } from "@/global/queryClient";
import { conToastError } from "@/utilities/utils";
import tolgee from "@/global/singletons/Tolgee";
import {
    DbConnection,
    DatabaseBeat,
    createBeats,
    getBeats,
    deleteBeats,
    updateBeats,
    shiftBeats,
    flattenOrder,
    ModifiedBeatArgs,
    NewBeatArgs,
} from "@/db-functions";
import { DEFAULT_STALE_TIME } from "./constants";
import { itemGeometryKeys } from "./useItems";
import { cueKeys } from "./useCues";
import { cameraCutKeys } from "@/hooks/queries/useCameraCuts";

/**
 * Arguments for shifting beats
 */
export interface ShiftBeatsArgs {
    startingPosition: number;
    shiftAmount: number;
}

const KEY_BASE = "beats";

// Query key factory
export const beatKeys = {
    /** This should almost never be used unless you absolutely need every beat in the show at one time */
    all: () => [KEY_BASE] as const,
    byId: (beatId: number) => [KEY_BASE, "id", beatId] as const,
    byPosition: (position: number) => [KEY_BASE, "position", position] as const,
    single: (beatId: number) => [KEY_BASE, "single", beatId] as const,
};

const beatQueries = {
    getAll: async (db: DbConnection): Promise<DatabaseBeat[]> => {
        return await getBeats({ db });
    },
};

/**
 * Query options for the beats query
 *
 * @param enabled - whether the query should run
 * @returns
 */
export const allDatabaseBeatsQueryOptions = (enabled = true) => {
    return queryOptions<DatabaseBeat[]>({
        queryKey: beatKeys.all(),
        queryFn: async () => {
            return await beatQueries.getAll(db);
        },
        staleTime: DEFAULT_STALE_TIME,
        enabled,
    });
};

export const fetchBeats = () => {
    void queryClient.invalidateQueries({ queryKey: [KEY_BASE] });
};

export const createBeatsMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationFn: (args: {
            newBeats: NewBeatArgs[];
            startingPosition?: number;
        }) => createBeats({ db, ...args }),
        onSuccess: () => {
            // Invalidate all beat queries
            void qc.invalidateQueries({
                queryKey: [KEY_BASE],
            });
        },
        onError: (e, variables) => {
            conToastError(tolgee.t("audio.beats.create.error"), e, variables);
        },
    });
};

export const updateBeatsMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationFn: (modifiedBeats: ModifiedBeatArgs[]) =>
            updateBeats({ db, modifiedBeats }),
        onSuccess: (_, variables) => {
            // Invalidate all beat queries
            const beatIds = new Set<number>();
            for (const modifiedArgs of variables) beatIds.add(modifiedArgs.id);

            void qc.invalidateQueries({
                queryKey: [KEY_BASE],
            });
        },
        onError: (e, variables) => {
            conToastError(tolgee.t("audio.beats.update.error"), e, variables);
        },
    });
};

export const deleteBeatsMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationFn: (beatIds: Set<number>) => deleteBeats({ db, beatIds }),
        onSuccess: () => {
            // Invalidate all beat queries
            void qc.invalidateQueries({
                queryKey: [KEY_BASE],
            });
            // Item Outline changes and cues on the deleted beats were carried to other beats
            void qc.invalidateQueries({ queryKey: itemGeometryKeys.all() });
            void qc.invalidateQueries({ queryKey: cueKeys.all() });
            void qc.invalidateQueries({ queryKey: cameraCutKeys.all() });
        },
        onError: (e, variables) => {
            conToastError(tolgee.t("audio.beats.delete.error"), e, variables);
        },
    });
};

export const shiftBeatsMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationFn: (args: ShiftBeatsArgs) => shiftBeats({ db, ...args }),
        onSuccess: () => {
            // Invalidate all beat queries since positions may have changed
            void qc.invalidateQueries({
                queryKey: [KEY_BASE],
            });
        },
        onError: (e, variables) => {
            conToastError(tolgee.t("audio.beats.shift.error"), e, variables);
        },
    });
};

export const flattenOrderMutationOptions = (qc: QueryClient) => {
    return mutationOptions({
        mutationFn: () => flattenOrder({ db }),
        onSuccess: () => {
            // Invalidate all beat queries since positions may have changed
            void qc.invalidateQueries({
                queryKey: [KEY_BASE],
            });
        },
        onError: (e) => {
            conToastError(tolgee.t("audio.beats.update.error"), e);
        },
    });
};
