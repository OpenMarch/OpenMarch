import {
    replaceEqualDeep,
    useQueries,
    UseQueryResult,
} from "@tanstack/react-query";
import {
    allDatabaseBeatsQueryOptions,
    allDatabaseMeasuresQueryOptions,
    allDatabasePagesQueryOptions,
    getUtilityQueryOptions,
} from "./queries";
import Beat, {
    calculateTimestamps,
    fromDatabaseBeat,
} from "@/global/classes/Beat";
import Measure, { fromDatabaseMeasures } from "@/global/classes/Measure";
import Page, { fromDatabasePages } from "@/global/classes/Page";
import { DatabaseUtility } from "@/db-functions/utility";
import { DatabaseBeat, DatabaseMeasure, DatabasePage } from "@/db-functions";
import { queryClient } from "@/global/queryClient";
import { WorkspaceSettings } from "@/settings/workspaceSettings";
import { workspaceSettingsQueryOptions } from "./queries/useWorkspaceSettings";
import { useDatabaseReady } from "./useDatabaseReady";
import { createCountGrid, type CountGrid } from "@/timeline/countGrid";

export type TimingObjects = {
    beats: Beat[];
    measures: Measure[];
    pages: Page[];
    utility: DatabaseUtility | undefined;
    /** The counts as they go on forever past the last stored one (docs/timeline/endless-counts.md) */
    countGrid: CountGrid;
    fetchTimingObjects: () => Promise<void>;
    isLoading: boolean;
    hasError: boolean;
};

const NO_COUNT_GRID = createCountGrid({ beats: [], measureStarts: [] });

const fetchTimingObjects = async () => {
    await queryClient.invalidateQueries({
        queryKey: allDatabaseBeatsQueryOptions().queryKey,
    });
    await queryClient.invalidateQueries({
        queryKey: getUtilityQueryOptions().queryKey,
    });
    await queryClient.invalidateQueries({
        queryKey: workspaceSettingsQueryOptions().queryKey,
    });
    await queryClient.invalidateQueries({
        queryKey: allDatabasePagesQueryOptions().queryKey,
    });
    await queryClient.invalidateQueries({
        queryKey: allDatabaseMeasuresQueryOptions().queryKey,
    });
};

/** What a build reads. */
interface BuildInputs {
    readonly pages: DatabasePage[];
    readonly measures: DatabaseMeasure[];
    readonly beats: DatabaseBeat[];
    readonly utility: DatabaseUtility;
    readonly pageNumberOffset: number;
    readonly measurementNumberOffset: number;
}

const sameInputs = (a: BuildInputs, b: BuildInputs): boolean =>
    (Object.keys(a) as (keyof BuildInputs)[]).every((key) =>
        Object.is(a[key], b[key]),
    );

/**
 * The last timing objects built, with what they were built from. Every `useTimingObjects` caller
 * owns its own query observer, and each runs the combine, so without this every mounted caller
 * (about 15 in timeline mode) rebuilt the same beats, measures and pages after each change. The
 * inputs are TanStack's cached data, so equal identities mean equal answers.
 *
 * A build also starts from the last one: a stage whose inputs are the same is not run again, and
 * what comes out equal keeps its identity. TanStack shares equal parts between two results anyway,
 * but once per observer, comparing every beat inside every measure inside every page each time;
 * here it is done once, and the observers find the parts already identical. The parts that didn't
 * change also keep their identity for an observer mounted later, so an effect that depends on the
 * beats doesn't run again for a page flag.
 */
let lastBuilt: {
    readonly inputs: BuildInputs;
    readonly result: TimingObjects;
} | null = null;

// eslint-disable-next-line max-lines-per-function
export const _combineTimingObjects = (
    results: [
        UseQueryResult<DatabasePage[]>,
        UseQueryResult<DatabaseMeasure[]>,
        UseQueryResult<DatabaseBeat[]>,
        UseQueryResult<DatabaseUtility | undefined>,
        UseQueryResult<WorkspaceSettings | undefined>,
    ],
): TimingObjects => {
    const {
        data: pages,
        isLoading: pagesLoading,
        isError: pagesError,
    } = results[0];
    const {
        data: measures,
        isLoading: measuresLoading,
        isError: measuresError,
    } = results[1];
    const {
        data: beats,
        isLoading: beatsLoading,
        isError: beatsError,
    } = results[2];
    const {
        data: utility,
        isLoading: utilityLoading,
        isError: utilityError,
    } = results[3];
    const {
        data: workspaceSettings,
        isLoading: workspaceSettingsLoading,
        isError: workspaceSettingsError,
    } = results[4];

    const shouldSuppressQueryError = (error: Error | undefined): boolean => {
        const suppressedMessages = [
            "Database path is empty",
            "database is locked",
        ];
        return suppressedMessages.some((msg) => error?.message?.includes(msg));
    };

    // Log any errors that occurred during data fetching
    if (pagesError) {
        const error = results[0].error as Error | undefined;
        if (!shouldSuppressQueryError(error)) {
            console.error("Pages query error:", results[0]);
        }
    }
    if (measuresError) {
        const error = results[1].error as Error | undefined;
        if (!shouldSuppressQueryError(error)) {
            console.error("Measures query error:", results[1]);
        }
    }
    if (beatsError) {
        const error = results[2].error as Error | undefined;
        if (!shouldSuppressQueryError(error)) {
            console.error("Beats query error:", results[2]);
        }
    }
    if (utilityError) {
        const error = results[3].error as Error | undefined;
        if (!shouldSuppressQueryError(error)) {
            console.error("Utility query error:", results[3]);
        }
    }
    const pageNumberOffset =
        workspaceSettingsLoading || workspaceSettingsError
            ? 0
            : (workspaceSettings?.pageNumberOffset ?? 0);
    const measurementNumberOffset =
        workspaceSettingsLoading || workspaceSettingsError
            ? 1
            : (workspaceSettings?.measurementOffset ?? 1);

    // Check if any query is still loading
    const isLoading =
        pagesLoading || measuresLoading || beatsLoading || utilityLoading;

    // Check if any query has an error
    const hasError = pagesError || measuresError || beatsError || utilityError;

    // Check if all data is available
    const isDataReady =
        !isLoading && !hasError && beats && measures && pages && utility;
    // Return loading state
    if (isLoading) {
        return {
            pages: [],
            measures: [],
            beats: [],
            utility: undefined,
            countGrid: NO_COUNT_GRID,
            fetchTimingObjects,
            isLoading: true,
            hasError: false,
        };
    }

    // Return error state
    if (hasError) {
        return {
            pages: [],
            measures: [],
            beats: [],
            utility: undefined,
            countGrid: NO_COUNT_GRID,
            fetchTimingObjects,
            isLoading: false,
            hasError: true,
        };
    }

    // Return early if data is not ready (shouldn't happen after loading/error checks, but good for type safety)
    if (!isDataReady) {
        return {
            pages: [],
            measures: [],
            beats: [],
            utility: undefined,
            countGrid: NO_COUNT_GRID,
            fetchTimingObjects,
            isLoading: false,
            hasError: false,
        };
    }

    const inputs: BuildInputs = {
        pages,
        measures,
        beats,
        utility,
        pageNumberOffset,
        measurementNumberOffset,
    };
    if (lastBuilt && sameInputs(lastBuilt.inputs, inputs))
        return lastBuilt.result;

    const last = lastBuilt;
    const sameBeats = last !== null && last.inputs.beats === beats;
    const sameMeasures =
        sameBeats &&
        last.inputs.measures === measures &&
        last.inputs.measurementNumberOffset === measurementNumberOffset;

    // The query data is TanStack's cache: sort copies, never the cached arrays
    // First create beats with default timestamps, then calculate the actual timestamps based on
    // durations
    const createdBeats = sameBeats
        ? last.result.beats
        : replaceEqualDeep(
              last?.result.beats,
              calculateTimestamps(
                  [...beats]
                      .sort((a, b) => a.position - b.position)
                      .map((beat, index) => fromDatabaseBeat(beat, index)),
              ),
          );
    const createdMeasures = sameMeasures
        ? last.result.measures
        : replaceEqualDeep(
              last?.result.measures,
              fromDatabaseMeasures({
                  databaseMeasures: [...measures],
                  allBeats: createdBeats,
                  measurementNumberOffset: measurementNumberOffset,
              }),
          );
    const createdPages = replaceEqualDeep(
        last?.result.pages,
        fromDatabasePages({
            databasePages: [...pages],
            allMeasures: createdMeasures,
            allBeats: createdBeats,
            lastPageCounts: utility.last_page_counts,
            pageNumberOffset: pageNumberOffset,
        }),
    );

    const processedData = {
        pages: createdPages,
        measures: createdMeasures,
        beats: createdBeats,
        utility,
        countGrid:
            last !== null &&
            last.result.beats === createdBeats &&
            last.result.measures === createdMeasures
                ? last.result.countGrid
                : createCountGrid({
                      beats: createdBeats,
                      measureStarts: createdMeasures.map(
                          (m) => m.startBeat.index,
                      ),
                  }),
        fetchTimingObjects,
        isLoading: false,
        hasError: false,
    };
    lastBuilt = { inputs, result: processedData };
    return processedData;
};

export const useTimingObjects = () => {
    const databaseReady = useDatabaseReady();
    return useQueries({
        queries: [
            allDatabasePagesQueryOptions(databaseReady),
            allDatabaseMeasuresQueryOptions(databaseReady),
            allDatabaseBeatsQueryOptions(databaseReady),
            getUtilityQueryOptions(databaseReady),
            workspaceSettingsQueryOptions(databaseReady),
        ],
        // This must not be a stable function, not an inline function, otherwise it will be called every time the component re-renders
        // https://tanstack.com/query/latest/docs/framework/react/reference/useQueries#memoization
        combine: _combineTimingObjects,
    });
};
