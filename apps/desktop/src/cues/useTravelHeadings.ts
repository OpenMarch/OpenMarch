import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
    travelHeadings,
    type CompileInput,
    type CueInput,
    type Resolver,
    type TravelPath,
} from "@openmarch/core";
import { PIXELS_PER_METER } from "@/items/itemOutlines";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { view3dResolverQueryOptions } from "@/view3d/positions";

type Beats = readonly { duration: number }[];
type Headings = NonNullable<CompileInput["travelHeadings"]>;

/** The field, cue commands and lanes share samples until the drill or timing changes. */
const samples = new WeakMap<
    Resolver,
    { beats: Beats; version: number; headings: Headings }
>();
function headingsFor(
    resolver: Resolver,
    beats: Beats,
    version: number,
): Headings {
    const cached = samples.get(resolver);
    if (cached?.beats === beats && cached.version === version)
        return cached.headings;
    const known = new Set(resolver.marcherIds());
    const boundaries = beats.flatMap((b, i) => (b.duration > 0 ? [i] : []));
    boundaries.push(beats.length);
    const byMarcher = new Map<number, TravelPath>();
    /** The spec beat at a count clock: within a count, only through its own beat */
    const beatAt = (count: number) => {
        const c = Math.floor(count);
        return boundaries[c]! + (count - c);
    };
    const headings: Headings = (id) => {
        if (!known.has(id)) return undefined;
        const existing = byMarcher.get(id);
        if (existing) return existing;
        const path = travelHeadings(
            boundaries.length - 1,
            (count) => resolver.positionAt(id, beatAt(count)),
            0.01 * PIXELS_PER_METER,
        );
        byMarcher.set(id, path);
        return path;
    };
    samples.set(resolver, { beats, version, headings });
    return headings;
}

/** Sample the edited drill, or the separate 3D window's resolver, only for travel cues. */
export function useTravelHeadings(
    beats: readonly { duration: number }[] | undefined,
    cues: readonly CueInput[] | undefined,
): CompileInput["travelHeadings"] {
    const enabled = cues?.some((c) => c.value === "builtin:facing.travel");
    const editor = useTimelineResolverStore((s) =>
        enabled ? s.resolver : null,
    );
    const version = useTimelineResolverStore((s) => (enabled ? s.version : 0));
    const { data: other } = useQuery({
        ...view3dResolverQueryOptions(),
        enabled: !!enabled && !editor,
    });
    return useMemo(() => {
        const resolver = editor ?? other;
        return enabled && resolver && beats
            ? headingsFor(resolver, beats, version)
            : undefined;
    }, [editor, other, version, beats, enabled]);
}
