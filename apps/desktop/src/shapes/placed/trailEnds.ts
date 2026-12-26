/**
 * The placed shapes that stand at a follow-the-leader trail's end (fork #1101). A trail dragged
 * out saves its end spots as a shape (spec Appendix L, DL-11), and a marcher there is still a
 * marcher in a line: a plain click picks that marcher, not the whole shape. The shape is reached
 * through Select shape in the inspector (`SelectWholeShape`). Pure.
 */

/** A recipe's move and members, as read back */
interface RecipeLike {
    readonly id: number;
    readonly timelineId: number | null;
    readonly members: readonly { readonly marcherId: number }[];
}

/** A trail's move and its line */
interface TrailLike {
    readonly timelineId: number;
    readonly marcherIds: readonly number[];
}

/**
 * The ids of the recipes whose every member is in a trail of the recipe's own move: the shape
 * the trail's line stands in at its end. A recipe with members off every trail (a box around
 * other marchers in the same move) isn't one.
 */
export function trailEndRecipeIds(
    recipes: readonly RecipeLike[],
    trails: readonly TrailLike[],
): ReadonlySet<number> {
    const inTrail = new Map<number, Set<number>>();
    for (const trail of trails) {
        let line = inTrail.get(trail.timelineId);
        if (!line) inTrail.set(trail.timelineId, (line = new Set()));
        for (const id of trail.marcherIds) line.add(id);
    }
    const out = new Set<number>();
    for (const recipe of recipes) {
        if (recipe.timelineId === null || recipe.members.length === 0) continue;
        const line = inTrail.get(recipe.timelineId);
        if (line && recipe.members.every((m) => line.has(m.marcherId)))
            out.add(recipe.id);
    }
    return out;
}
