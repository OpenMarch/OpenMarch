import {
    travelHeadings,
    type CompileInput,
    type CueInput,
    type Resolver,
    type TravelPath,
} from "@openmarch/core";
import { PIXELS_PER_METER } from "@/items/itemOutlines";

type Beats = readonly { duration: number }[];
type Headings = NonNullable<CompileInput["travelHeadings"]>;

/** What a path is read from: the editor's resolver, a window's own or an export's */
export type PathResolver = Pick<Resolver, "marcherIds" | "positionAt">;

/** Whether any of `cues` needs `headingsFor`. */
export const followsTravel = (
    cues: readonly Pick<CueInput, "value">[] | undefined,
): boolean => !!cues?.some((c) => c.value === "builtin:facing.travel");

/** The field, cue commands and lanes share samples until the drill or timing changes. */
const samples = new WeakMap<
    PathResolver,
    { beats: Beats; version: number; headings: Headings }
>();
/**
 * Each performer's and prop's path as `compileCues` reads it for Direction of travel, from
 * `resolver` over the show's spec beats, beat 0 included. Every compile of a show with a travel
 * cue needs it: without it they keep the facing they had. `version` is the resolver's, when it
 * changes in place.
 */
export function headingsFor(
    resolver: PathResolver,
    beats: Beats,
    version = 0,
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
