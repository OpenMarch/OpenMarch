import { withTimelinePageRipple } from "@/db-functions/timelineRipple";
import Beat, {
    assertValidTempoBpm,
    fromDatabaseBeat,
} from "@/global/classes/Beat";
import Measure from "@/global/classes/Measure";
import Page from "@/global/classes/Page";
import type { DbTransaction } from "@/db-functions/types";
import { db } from "@/global/database/db";
import { transactionWithHistory } from "@/db-functions";
import {
    createBeatsInTransaction,
    deleteBeatsInTransaction,
    FIRST_BEAT_ID,
} from "@/db-functions/beat";
import {
    createMeasuresInTransaction,
    deleteMeasuresInTransaction,
} from "@/db-functions/measures";
import { updatePagesInTransaction } from "@/db-functions/page";
import { remapItemChangesOntoReplacementBeatsInTransaction } from "@/db-functions/itemBeatRemap";
import {
    DatabaseBeat,
    ModifiedBeatArgs,
    ModifiedPageArgs,
    NewBeatArgs,
    NewMeasureArgs,
} from "@/db-functions";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { measureKeys } from "@/hooks/queries/useMeasures";
import { beatKeys } from "@/hooks/queries/useBeats";
import { pageKeys } from "@/hooks/queries/usePages";
import { itemGeometryKeys } from "@/hooks/queries/useItems";
import { cueKeys } from "@/hooks/queries/useCues";
import { cameraCutKeys } from "@/hooks/queries/useCameraCuts";
import { remapCuesOntoReplacementBeatsInTransaction } from "@/db-functions/cues";
import { remapCameraCutsOntoReplacementBeatsInTransaction } from "@/db-functions/cameraCuts";
import { toastTimelineError } from "@/timeline/timelineErrorMessages";
import tolgee from "@/global/singletons/Tolgee";

/**
 * Creates new temporary beats by subdividing the time between the last existing beat and the current time.
 *
 * @param currentTime The current timestamp where a new beat will be created
 * @param totalDuration The total duration of the audio
 * @param existingTemporaryBeats Array of existing temporary beats
 * @param numNewBeats Number of beats to create between the last beat and current time
 * @returns An object containing updated beats and a flag indicating whether the display should be updated
 */
export const createNewTemporaryBeats = ({
    currentTime,
    totalDuration,
    existingTemporaryBeats,
    numNewBeats,
}: {
    currentTime: number;
    totalDuration: number;
    existingTemporaryBeats: Beat[];
    numNewBeats: number;
}): Beat[] => {
    // If no existing beats, we can't update anything
    if (existingTemporaryBeats.length === 0) {
        return [];
    }

    if (numNewBeats <= 0) {
        console.warn(
            "createNewTemporaryBeats: numNewBeats must be greater than 0",
        );
        return [];
    }

    // Create an array of new beats with the last beat as the first beat
    const lastBeat = existingTemporaryBeats[existingTemporaryBeats.length - 1];
    const newDuration = currentTime - lastBeat.timestamp;

    // If the new duration is less than or equal to 0.05 seconds, don't create any new beats
    // This is to prevent overload
    const durationToUse = newDuration / numNewBeats;
    if (durationToUse <= 0.05) {
        return [];
    }

    const newBeats: Beat[] = existingTemporaryBeats.slice(0, -1);

    let curId = lastBeat.id;
    for (let i = 0; i < numNewBeats; i++) {
        // Update the previous beat's duration
        newBeats.push({
            ...lastBeat,
            duration: durationToUse,
            // This is not always unique
            id: curId--,
            timestamp: lastBeat.timestamp + durationToUse * i,
        });
    }

    // Calculate remaining duration for the new beat
    const tempDuration = totalDuration - currentTime;

    // Create a new temporary beat at the current timestamp
    newBeats.push({
        id: curId--, // xwNegative ID to indicate temporary
        position: existingTemporaryBeats.length,
        duration: tempDuration,
        includeInMeasure: true,
        notes: null,
        index: existingTemporaryBeats.length,
        timestamp: currentTime,
    });

    return newBeats;
};

/**
 * Creates new temporary measures based on the current beats and measures.
 *
 * @param currentBeats - The existing beats in the timeline
 * @param currentMeasures - The existing measures in the timeline
 * @param newCounts - The number of counts for the new measure
 * @returns An array of measures with the new temporary measure appended
 */
export const createNewTemporaryMeasures = ({
    currentBeats,
    currentMeasures,
    newCounts,
    currentTime,
}: {
    currentBeats: Beat[];
    currentMeasures: Measure[];
    newCounts: number;
    currentTime: number;
}): Measure[] => {
    const lastMeasure = currentMeasures.length
        ? currentMeasures[currentMeasures.length - 1]
        : undefined;
    const newMeasure = {
        id: lastMeasure ? lastMeasure.id - 1 : -1,
        startBeat: currentBeats[currentBeats.length - newCounts],
        number: lastMeasure ? lastMeasure.number + 1 : 1,
        rehearsalMark: null,
        notes: null,
        duration: lastMeasure
            ? currentTime - lastMeasure.timestamp
            : currentTime, // We don't really need to know the duration
        counts: newCounts,
        beats: [], // Don't need to know the beats
        timestamp: currentTime, // Don't need to know the timestamp
    } satisfies Measure;

    return [...currentMeasures, newMeasure];
};

/**
 * Finds the closest unused beat to a given timestamp from a list of beats.
 *
 * @param timestamp - The reference timestamp to find the closest beat
 * @param beats - The array of beats to search through
 * @param usedBeatIds - A set of beat IDs that have already been used
 * @returns The closest unused beat, or null if no beats are available
 */
export const findClosestUnusedBeatByTimestamp = (
    timestamp: number,
    beats: Beat[],
    usedBeatIds: Set<number>,
): Beat | null => {
    if (beats.length === 0) return null;

    const availableBeats = beats.filter((beat) => !usedBeatIds.has(beat.id));
    if (availableBeats.length === 0) return null;

    return availableBeats.reduce((closest, current) => {
        const currentDiff = Math.abs(current.timestamp - timestamp);
        const closestDiff = Math.abs(closest.timestamp - timestamp);
        return currentDiff < closestDiff ? current : closest;
    });
};

/**
 * Generates updated beat objects by matching existing beats with the closest new beats.
 *
 * @param oldBeats - The original set of beats
 * @param newBeats - The new set of beats to match against
 * @param beatIdsWithPages - Set of beat IDs associated with pages
 * @returns An object containing an array of modified beat arguments and a set of new beat IDs used
 */
export const getUpdatedBeatObjects = (
    oldBeats: Beat[],
    newBeats: Beat[],
    beatIdsWithPages: Set<number>,
): { beatsToUpdate: ModifiedBeatArgs[]; newBeatIdsUsed: Set<number> } => {
    const usedBeatIds = new Set<number>();
    const oldBeatsMap = new Map(oldBeats.map((beat) => [beat.id, beat]));
    const output: ModifiedBeatArgs[] = [];
    const newBeatIdsUsed = new Set<number>();
    for (const oldBeatId of beatIdsWithPages) {
        const oldBeat = oldBeatsMap.get(oldBeatId);
        if (!oldBeat) {
            console.error(
                "getUpdatedBeatObjects: Old beat not found",
                oldBeatId,
            );
            return { beatsToUpdate: [], newBeatIdsUsed: new Set() };
        }
        const closestNewBeat = findClosestUnusedBeatByTimestamp(
            oldBeat.timestamp,
            newBeats,
            usedBeatIds,
        );
        // If we can't find a closest beat, we can't update anything
        // All pages must have a beat that can be assigned to them
        if (!closestNewBeat) {
            console.error(
                "getUpdatedBeatObjects: No closest beat found for beat",
                oldBeatId,
            );
            return { beatsToUpdate: [], newBeatIdsUsed: new Set() };
        }
        usedBeatIds.add(closestNewBeat.id);
        newBeatIdsUsed.add(closestNewBeat.id);
        output.push({ duration: closestNewBeat.duration, id: oldBeatId });
    }
    return { beatsToUpdate: output, newBeatIdsUsed };
};

/**
 * Prepares beat objects for database creation
 *
 * @param beats - The beats to prepare for creation
 * @returns An array of objects with the necessary properties for creating beats in the database
 */
export const prepareBeatsForCreation = (beats: Beat[]): NewBeatArgs[] => {
    const output: NewBeatArgs[] = [];
    for (const beat of beats) {
        if (beat.duration > 0)
            output.push({
                duration: beat.duration,
                include_in_measure: true,
            });
    }
    return output;
};

/**
 * Converts database beats to Beat objects with calculated timestamps
 *
 * @param databaseBeats - The database beats to convert
 * @returns An array of Beat objects with calculated timestamps
 */
export const convertDatabaseBeatsToBeats = (
    databaseBeats: DatabaseBeat[],
): Beat[] => {
    let timeStamp = 0;
    return databaseBeats.map((dbBeat: DatabaseBeat, i: number) => {
        const newBeat = fromDatabaseBeat(dbBeat, i, timeStamp);
        timeStamp += dbBeat.duration;
        return newBeat;
    });
};

/**
 * Prepares page updates based on old beats and newly created beats
 *
 * @param pages - The pages to update
 * @param oldBeats - The existing beats being replaced
 * @param createdBeats - The newly created beats
 * @returns An object containing the pages to update and the set of used beat IDs
 */
export const preparePageUpdates = (
    pages: Page[],
    oldBeats: Beat[],
    createdBeats: Beat[],
): { pagesToUpdate: ModifiedPageArgs[]; usedBeatIds: Set<number> } => {
    const oldBeatsMap = new Map(oldBeats.map((beat) => [beat.id, beat]));
    const pagesToUpdate: ModifiedPageArgs[] = [];
    const usedBeatIds = new Set<number>();

    for (const page of pages) {
        if (page.beats.length === 0) continue;

        const oldBeat = oldBeatsMap.get(page.beats[0].id);
        if (!oldBeat) {
            throw new Error(
                `Could not find beat with id ${page.beats[0].id} in old beats`,
            );
        }

        const closestNewBeat = findClosestUnusedBeatByTimestamp(
            page.timestamp,
            createdBeats,
            usedBeatIds,
        );

        if (!closestNewBeat) {
            throw new Error("No unused beat found");
        }

        pagesToUpdate.push({
            id: page.id,
            start_beat: closestNewBeat.id,
        });

        usedBeatIds.add(closestNewBeat.id);
    }

    return { pagesToUpdate, usedBeatIds };
};

/**
 * Prepares measure updates based on old and new measures and beats
 *
 * @param newMeasures - The new measures to create
 * @param newBeats - The temporary beats used to create the measures
 * @param createdBeats - The newly created beats in the database
 * @returns An array of new measure arguments for database creation
 */
export const prepareMeasuresForCreation = (
    newMeasures: Measure[],
    newBeats: Beat[],
    createdBeats: Beat[],
): NewMeasureArgs[] => {
    const measuresToCreate: NewMeasureArgs[] = [];

    for (const measure of newMeasures) {
        // Get the index of the beat in the new beats array
        const beatIndex =
            newBeats.findIndex((b) => b.id === measure.startBeat.id) - 2; // Not sure why -2 is needed but it is

        if (beatIndex === -1) {
            throw new Error(
                `Could not find beat with id ${measure.startBeat.id} in new beats`,
            );
        }

        // Using the index of beat from the newBeats array, find the actual created beat in the createdBeats array
        measuresToCreate.push({
            start_beat: createdBeats[beatIndex].id,
        });
    }

    return measuresToCreate;
};

/**
 * Performs database operations to update pages, create measures, and delete old data
 *
 * @param pagesToUpdate - The pages to update
 * @param measuresToCreate - The measures to create
 * @param oldMeasures - The old measures to delete
 * @param oldBeats - The old beats to delete
 * @returns A promise resolving to the result of the database operations
 */
interface DatabaseOperationsArgs {
    pagesToUpdate: ModifiedPageArgs[];
    measuresToCreate: NewMeasureArgs[];
    oldMeasures: Measure[];
    oldBeats: Beat[];
}

/** The statements of `_performDatabaseOperations`, inside a transaction the caller owns. */
export const _performDatabaseOperationsInTransaction = async ({
    tx,
    pagesToUpdate,
    measuresToCreate,
    oldMeasures,
    oldBeats,
}: DatabaseOperationsArgs & { tx: DbTransaction }): Promise<void> => {
    const measureIdsToDelete = new Set(
        oldMeasures.map((measure) => measure.id),
    );
    const beatIdsToDelete = new Set(
        oldBeats
            .filter((beat) => beat.id !== FIRST_BEAT_ID)
            .map((beat) => beat.id),
    );

    // Update pages
    if (pagesToUpdate.length > 0) {
        await updatePagesInTransaction({
            tx,
            modifiedPages: pagesToUpdate,
        });
    }

    // Create new measures
    if (measuresToCreate.length > 0) {
        await createMeasuresInTransaction({
            tx,
            newItems: measuresToCreate,
        });
    }

    // Delete old measures
    if (measureIdsToDelete.size > 0) {
        await deleteMeasuresInTransaction({
            tx,
            itemIds: measureIdsToDelete,
        });
    }

    // Delete old beats; item changes and cues move to the new beat at their time first
    if (beatIdsToDelete.size > 0) {
        await remapItemChangesOntoReplacementBeatsInTransaction({
            tx,
            beatIds: beatIdsToDelete,
        });
        await remapCuesOntoReplacementBeatsInTransaction({
            tx,
            beatIds: beatIdsToDelete,
        });
        await remapCameraCutsOntoReplacementBeatsInTransaction({
            tx,
            beatIds: beatIdsToDelete,
        });
        await deleteBeatsInTransaction({
            tx,
            beatIds: beatIdsToDelete,
        });
    }
};

export const _performDatabaseOperations = async (
    args: DatabaseOperationsArgs,
): Promise<void> => {
    await transactionWithHistory(
        db,
        "replaceAllBeatObjects",
        async (tx) =>
            await withTimelinePageRipple(tx, () =>
                _performDatabaseOperationsInTransaction({ tx, ...args }),
            ),
    );
};

/**
 * Generic mutation hook for audio player operations
 */
const useAudioPlayerMutation = <TArgs>(
    mutationFn: (args: TArgs) => Promise<void>,
    errorKey: string,
) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn,
        onSuccess: () => {
            // Invalidate all relevant queries
            void queryClient.invalidateQueries({
                queryKey: measureKeys.all(),
            });
            void queryClient.invalidateQueries({
                queryKey: beatKeys.all(),
            });
            void queryClient.invalidateQueries({
                queryKey: pageKeys.all(),
            });
            // Item Outline changes and cues moved to the new beats
            void queryClient.invalidateQueries({
                queryKey: itemGeometryKeys.all(),
            });
            void queryClient.invalidateQueries({ queryKey: cueKeys.all() });
            void queryClient.invalidateQueries({
                queryKey: cameraCutKeys.all(),
            });
        },
        onError: (error) => {
            // Timeline refusals get their own message (P8.6); anything else the generic one
            toastTimelineError(error, tolgee.t(errorKey));
        },
    });
};

/**
 * Creates beats in the database and returns them
 */
export const _createBeatsWithResult = async ({
    newBeats,
}: {
    newBeats: NewBeatArgs[];
}): Promise<DatabaseBeat[]> => {
    return await transactionWithHistory(
        db,
        "createBeats",
        async (tx) =>
            await withTimelinePageRipple(tx, async () => {
                return await createBeatsInTransaction({
                    tx,
                    newBeats,
                });
            }),
    );
};

/**
 * Creates beats in the database (for mutation hook)
 */
export const _createBeats = async ({
    newBeats,
}: {
    newBeats: NewBeatArgs[];
}): Promise<void> => {
    await _createBeatsWithResult({ newBeats });
};

/**
 * Mutation hook for creating beats
 */
export const useCreateBeats = () => {
    return useAudioPlayerMutation(_createBeats, "audio.beats.create.error");
};

/**
 * Mutation hook for replacing all beat objects
 */
export const useReplaceAllBeatObjects = () => {
    return useAudioPlayerMutation(
        _replaceAllBeatObjects,
        "audio.beats.replace.error",
    );
};

/**
 * Creates new beats for a tempo change
 *
 * @param beats - The beats to update
 * @param timestamp - The timestamp to start the new beats
 * @param tempo - The tempo to set the new beats to
 * @param audioDuration - The duration of the audio
 * @returns An object containing the new beats and the beats to delete
 */
export const createNewBeatsForTempoChange = ({
    beats,
    timestamp = 0,
    tempo,
    audioDuration,
}: {
    beats: Beat[];
    measures: Measure[];
    pages: Page[];
    timestamp?: number;
    tempo: number;
    audioDuration: number;
}): { newBeats: Beat[]; beatsToDelete: Beat[] } => {
    assertValidTempoBpm(tempo);

    const beatsToDelete = beats.filter((beat) => beat.timestamp > timestamp);

    const newBeats: Beat[] = [];
    const duration = 60 / tempo;
    let curTimestamp = timestamp;
    let curId = -1;

    while (curTimestamp < audioDuration) {
        newBeats.push({
            duration,
            includeInMeasure: true,
            notes: null,
            index: 0,
            timestamp: curTimestamp,
            id: curId--,
            position: 0,
        });
        curTimestamp += duration;
    }

    return { newBeats, beatsToDelete };
};

/**
 * Creates new beat objects and updates associated pages
 *
 * @param newBeats - The new beats to be created
 * @param oldBeats - The existing beats to be replaced
 * @param newMeasures - The new measures to be created
 * @param oldMeasures - The existing measures to be replaced
 * @param pages - Pages associated with the old beats
 * @returns An object indicating whether the beat creation and update was successful
 */
export const _replaceAllBeatObjects = async ({
    newBeats,
    oldBeats,
    newMeasures,
    oldMeasures,
    pages,
}: {
    newBeats: Beat[];
    oldBeats: Beat[];
    newMeasures: Measure[];
    oldMeasures: Measure[];
    pages: Page[];
}): Promise<void> => {
    // Step 1: Prepare beats for creation
    const beatsToCreate = prepareBeatsForCreation(newBeats);

    // One edit, so a refusal (a timeline-mode ripple that can't be done) writes nothing
    await transactionWithHistory(
        db,
        "replaceAllBeatObjects",
        async (tx) =>
            await withTimelinePageRipple(tx, async () => {
                // Step 2: Create beats in the database
                const createdBeats = await createBeatsInTransaction({
                    tx,
                    newBeats: beatsToCreate,
                });

                // Step 3: Convert database beats to Beat objects
                const convertedBeats =
                    convertDatabaseBeatsToBeats(createdBeats);

                // Step 4: Prepare page updates
                const { pagesToUpdate } = preparePageUpdates(
                    pages,
                    oldBeats,
                    convertedBeats,
                );

                // Step 5: Prepare measure updates
                const measuresToCreate = prepareMeasuresForCreation(
                    newMeasures,
                    newBeats,
                    convertedBeats,
                );

                // Step 6: Perform database operations
                await _performDatabaseOperationsInTransaction({
                    tx,
                    pagesToUpdate,
                    measuresToCreate,
                    oldMeasures,
                    oldBeats,
                });
            }),
    );
};
