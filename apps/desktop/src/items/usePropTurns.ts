import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTravelHeadings } from "@/cues/useTravelHeadings";
import { allCuesQueryOptions } from "@/hooks/queries/useCues";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import type { DatabaseItem } from "@/db-functions/items";
import {
    propShown,
    propTurns,
    type PropShown,
    type PropTurns,
} from "./propTurns";

const NO_TURNS: PropTurns = new Map();
const NO_SHOWN: PropShown = new Map();

/**
 * Whether each prop is on the field (its Visible cues, `propShown`) for `items`, in the 3D View:
 * by marcher id, at a beat position. A prop left out is always on the field.
 */
export function usePropShown(
    items: readonly Pick<DatabaseItem, "kind" | "marcher_id">[] | undefined,
): PropShown {
    const cuesQuery = useQuery(allCuesQueryOptions());
    const cues = cuesQuery.isError ? undefined : cuesQuery.data;
    const beats = useTimingObjects()?.beats;
    return useMemo(() => {
        if (!items || !beats || !cues) return NO_SHOWN;
        return propShown(
            beats,
            cues,
            items
                .filter((item) => item.kind === "prop")
                .map((item) => item.marcher_id),
        );
    }, [items, beats, cues]);
}

/**
 * Each prop's turn (its Facing, `propTurns`) for `items`, the same in the editor and the 3D View
 * window: by marcher id, the Outline rotation at a beat position. A file without the cue tables
 * has no Facing cues, so its props face front.
 */
export function usePropTurns(
    items: readonly Pick<DatabaseItem, "kind" | "marcher_id">[] | undefined,
): PropTurns {
    const cuesQuery = useQuery(allCuesQueryOptions());
    const cues = cuesQuery.isError ? undefined : cuesQuery.data;
    const beats = useTimingObjects()?.beats;
    const travel = useTravelHeadings(beats, cues);
    return useMemo(() => {
        if (!items || !beats) return NO_TURNS;
        return propTurns(
            beats,
            cues ?? [],
            items
                .filter((item) => item.kind === "prop")
                .map((item) => item.marcher_id),
            travel,
        );
    }, [items, beats, cues, travel]);
}
