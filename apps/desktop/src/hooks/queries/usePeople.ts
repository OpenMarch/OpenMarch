import {
    mutationOptions,
    queryOptions,
    type QueryClient,
} from "@tanstack/react-query";
import { db } from "@/global/database/db";
import { getPeople, updatePeople } from "@/db-functions/view3dPeople";
import type { PeopleChange } from "@/view3d/core/marchers/person";
import { conToastError } from "@/utilities/utils";
import tolgee from "@/global/singletons/Tolgee";
import { DEFAULT_STALE_TIME } from "./constants";

/**
 * The key base matches the table name, so undo and redo (which invalidate by
 * table name) refresh this query too.
 */
const KEY_BASE = "view3d_people";

export const peopleKeys = { all: () => [KEY_BASE] as const };

/** The looks picked by hand, by marcher ID. */
export const peopleQueryOptions = () =>
    queryOptions({
        queryKey: peopleKeys.all(),
        queryFn: () => getPeople({ db }),
        staleTime: DEFAULT_STALE_TIME,
    });

/** Stores picks as one undo step, then refreshes them. */
export const updatePeopleMutationOptions = (qc: QueryClient) =>
    mutationOptions({
        mutationFn: (change: PeopleChange) => updatePeople({ db, change }),
        onSuccess: () => qc.invalidateQueries({ queryKey: peopleKeys.all() }),
        onError: (error) => {
            conToastError(tolgee.t("view3d.people.saveFailed"), error);
        },
    });
