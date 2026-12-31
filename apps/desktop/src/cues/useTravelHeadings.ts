import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CompileInput, CueInput } from "@openmarch/core";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { view3dResolverQueryOptions } from "@/view3d/positions";
import { followsTravel, headingsFor } from "./travelPaths";

/** Sample the edited drill, or the separate 3D window's resolver, only for travel cues. */
export function useTravelHeadings(
    beats: readonly { duration: number }[] | undefined,
    cues: readonly CueInput[] | undefined,
): CompileInput["travelHeadings"] {
    return useShowPaths(beats, followsTravel(cues));
}

/** Each marcher's path through the show as it is now, while `enabled`; undefined until it's read. */
export function useShowPaths(
    beats: readonly { duration: number }[] | undefined,
    enabled: boolean,
): CompileInput["travelHeadings"] {
    const editor = useTimelineResolverStore((s) =>
        enabled ? s.resolver : null,
    );
    const version = useTimelineResolverStore((s) => (enabled ? s.version : 0));
    const { data: other } = useQuery({
        ...view3dResolverQueryOptions(),
        enabled: enabled && !editor,
    });
    return useMemo(() => {
        const resolver = editor ?? other;
        return enabled && resolver && beats
            ? headingsFor(resolver, beats, version)
            : undefined;
    }, [editor, other, version, beats, enabled]);
}
