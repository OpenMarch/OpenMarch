import { QueryCache, QueryClient } from "@tanstack/react-query";
import { marcherAppearancesKeys } from "./marcherAppearancesKeys";

/** The tables the marcher appearances are built from (`marcherAppearancesQueryOptions`) */
const MARCHER_APPEARANCE_TABLES = [
    "marchers",
    "section_appearances",
    "tags",
    "tag_appearances",
    "marcher_tags",
    "field_properties",
];

export const tableNamesToQueryKeys = (tableNames: Set<string>): string[][] => {
    const queryKeys: string[][] = Array.from(tableNames)
        .map(singleTableNameToQueryKey)
        .flat();
    // Last, since building the appearances reads the other queries' caches
    if (MARCHER_APPEARANCE_TABLES.some((table) => tableNames.has(table)))
        queryKeys.push([...marcherAppearancesKeys.all()]);
    return queryKeys;
};

export const safelyInvalidateQueries = async (
    queryKeys: string[][],
    queryClient: QueryClient,
) => {
    const validQueryKeys = queryKeys.filter((queryKey) =>
        validateQueryKey(queryKey, queryClient.getQueryCache()),
    );
    for (const queryKey of validQueryKeys) {
        await queryClient.invalidateQueries({ queryKey });
    }
};

export const validateQueryKey = (
    queryKey: string[],
    currentCache: QueryCache,
) => {
    const matches = currentCache.findAll({ queryKey });

    // Only the 3D View reads the marcher appearances, and it may not be open
    if (
        matches.length === 0 &&
        queryKey[0] !== marcherAppearancesKeys.all()[0]
    ) {
        console.warn(
            `Query key '${queryKey}' not found in cache. No data will be fetched for this table.

            This likely means that you're using the wrong query key. Check if this table needs to be defined in "singleTableNameToQueryKey.`,
        );
        return true;
    }
    return true;
};

const singleTableNameToQueryKey = (tableName: string): string[][] => {
    switch (tableName) {
        // Timeline data tables (ADR 0012 §3). No React Query reads them: the resolver store, and
        // every view that follows its version, picks up their changes from each edit's change
        // batch (P7.13). Mapping them to no keys keeps undo and redo from invalidating keys that
        // never exist. A query added over these tables must add its keys here. The Held marks
        // aren't in the change log: their views follow the display version (`timelineDisplay.ts`).
        case "timelines":
        case "timeline_shapes":
        case "timeline_transitions":
        case "timeline_assignments":
        case "timeline_slot_destinations":
        case "timeline_held_marks":
            return [];
        // Shape recipes: placed shapes read them again after every edit, undo and redo
        // (`followPlacedBoxChanges`), not through React Query
        case "timeline_shape_recipes":
        case "timeline_shape_recipe_marchers":
            return [];
        // A cue is read with its performers (`allCuesQueryOptions`)
        case "cue_marchers":
            return [["cues"]];
        // The camera lane's cuts are read with their sequence (`cameraCutsQueryOptions`)
        case "cinema_sequences":
            return [["cinema_shots"]];
        default:
            return [[tableName]];
    }
};
