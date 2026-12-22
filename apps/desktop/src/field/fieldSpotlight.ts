/**
 * The field's spotlight: while a task that is only about a few marchers is on, they and what the
 * task draws for them stay at full strength, and everything else drawn on the field steps back
 * to {@link OUTSIDE_SPOTLIGHT_OPACITY} and takes no presses or hovers. The field itself (yard
 * lines, hashes, numbers, the grid, a field image, the venue) never steps back: it's how a spot
 * is read.
 *
 * The one task today is picking who goes where by hand (09-who-goes-where.md; owner,
 * 2026-12-04: "grey out other things so the user can focus on just the remapping").
 *
 * The spotlight is worked out from the task's own state each time it's asked for, never switched
 * on and off, so it can't be left on: when the pick session ends, however it ends, there is no
 * spotlight. A layer asks `useFieldSpotlight` (or `fieldSpotlightNow` outside React, both in
 * `useFieldSpotlight.ts`, which reads the stores) and fades with {@link spotlightOpacity}; a new
 * layer gets the same by asking the same. Another focused task joins by adding its marchers to
 * {@link spotlightOf}. This file is the rule alone, with no store behind it.
 */
export interface FieldSpotlight {
    /** The marchers the task is about: the only ones not stepped back */
    readonly marchers: ReadonlySet<number>;
}

/**
 * How opaque everything outside a spotlight is drawn: there, but not for now. As faint as a
 * marcher outside an isolated move, and fainter than the marchers outside an open shape (0.4),
 * which are still context for drawing it; here they're only in the way.
 */
export const OUTSIDE_SPOTLIGHT_OPACITY = 0.25;

/**
 * The marchers in the spotlight, or null with none on. `picking`: the marchers of the pick
 * session that's on, if one is; `inSight`: its shape is on the field to be seen (an open shape
 * waiting away from its moment, during playback or in Preview draws nothing, so nothing steps
 * back for it).
 */
export function spotlightOf({
    picking,
    inSight,
}: {
    picking: readonly number[] | null;
    inSight: boolean;
}): readonly number[] | null {
    return picking !== null && inSight ? picking : null;
}

/** Whether a spotlight is on and `marcherId` is outside it */
export const outsideSpotlight = (
    spotlight: FieldSpotlight | null,
    marcherId: number,
): boolean => spotlight !== null && !spotlight.marchers.has(marcherId);

/**
 * How opaque a layer draws under `spotlight`. With no `marcherId` it's for something that
 * belongs to no marcher in particular (another shape's outline, a collision mark), which steps
 * back whenever a spotlight is on.
 */
export const spotlightOpacity = (
    spotlight: FieldSpotlight | null,
    marcherId?: number,
): number =>
    spotlight === null ||
    (marcherId !== undefined && spotlight.marchers.has(marcherId))
        ? 1
        : OUTSIDE_SPOTLIGHT_OPACITY;

/**
 * Turns the marchers {@link spotlightOf} gives into a spotlight, handing back the same object
 * while they stay the same, so nothing downstream redraws for a new one
 */
export function spotlightKeeper(): (
    ids: readonly number[] | null,
) => FieldSpotlight | null {
    let last: FieldSpotlight | null = null;
    return (ids) => {
        if (ids === null) last = null;
        else if (
            last === null ||
            last.marchers.size !== ids.length ||
            !ids.every((id) => last!.marchers.has(id))
        )
            last = { marchers: new Set(ids) };
        return last;
    };
}
