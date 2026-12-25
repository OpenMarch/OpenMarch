import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTravelHeadings } from "./useTravelHeadings";
import { allCuesQueryOptions } from "@/hooks/queries/useCues";
import { allMarchersQueryOptions } from "@/hooks/queries/useMarchers";
import { allItemsQueryOptions } from "@/hooks/queries/useItems";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useDatabaseReady } from "@/hooks/useDatabaseReady";
import type { DatabaseCue } from "@/db-functions/cues";
import type Marcher from "@/global/classes/Marcher";
import { isPerformer } from "@/global/classes/Marcher";
import type { CueValue } from "@openmarch/core";
import { useShowFlags } from "@/hooks/queries/useShowFlags";
import { flagCueValues, type ShowFlag } from "@/showAssets/flags";
import { compileShowCues, type ShowCues } from "./showCues";

export interface EditorCues extends ShowCues {
    /** The stored cues, in id order. */
    readonly cues: readonly DatabaseCue[];
    /** The show's performers. */
    readonly marchers: readonly Marcher[];
    /** The props' marcher ids: they take Facing cues as performers do (`takesFacing`) */
    readonly propIds: ReadonlySet<number>;
    /** The show's flags (fork #985), which Equipment cues hand out like catalog items */
    readonly flags: readonly ShowFlag[];
    /** The values the show adds to the cue library (its flags'), for compiles of a changed show */
    readonly values: readonly CueValue[];
}

const NO_CUES: readonly DatabaseCue[] = [];

/**
 * Whether `marcher` (a marchers row, items included) takes Facing cues in `show`: a performer, or
 * a prop (ADR 0015, 2026-12-05 amendment). Equipment items take none.
 */
export const takesFacing = (
    show: Pick<EditorCues, "propIds">,
    marcher: Pick<Marcher, "id" | "type">,
): boolean => isPerformer(marcher) || show.propIds.has(marcher.id);

/** Everyone who takes Facing cues in `show`: its performers, then its props. */
export const facingMarcherIds = (
    show: Pick<EditorCues, "marchers" | "propIds">,
): number[] => [...show.marchers.map((m) => m.id), ...show.propIds];

/**
 * The show's cues compiled in the editor (`compileShowCues`), or null until the cues, performers
 * and beats have loaded. A file without the cue tables reads as no cues. Compiled again only when
 * one of those changes.
 */
export function useShowCues(): EditorCues | null {
    const ready = useDatabaseReady();
    const cuesQuery = useQuery({ ...allCuesQueryOptions(), enabled: ready });
    const { data: marchers } = useQuery({
        ...allMarchersQueryOptions(),
        enabled: ready,
    });
    const { data: items } = useQuery({
        ...allItemsQueryOptions(),
        enabled: ready,
    });
    const beats = useTimingObjects()?.beats;
    const flags = useShowFlags(ready);
    const cues = cuesQuery.isError ? NO_CUES : cuesQuery.data;
    const travel = useTravelHeadings(beats, cues);
    // Kept the same while the props are, so an item's move doesn't compile the cues again
    const propKey = (items ?? [])
        .filter((item) => item.kind === "prop")
        .map((item) => item.marcher_id)
        .sort((a, b) => a - b)
        .join(",");
    const propIds = useMemo(
        (): ReadonlySet<number> =>
            new Set(propKey === "" ? [] : propKey.split(",").map(Number)),
        [propKey],
    );
    return useMemo(() => {
        if (!cues || !marchers || !beats) return null;
        const values = flagCueValues(flags);
        return {
            ...compileShowCues(marchers, beats, cues, values, propIds, travel),
            cues,
            marchers,
            propIds,
            flags,
            values,
        };
    }, [cues, marchers, beats, flags, propIds, travel]);
}
