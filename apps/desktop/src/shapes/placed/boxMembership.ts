import {
    moveHoldsAllOf,
    readShapeRecipe,
    readShapeRecipesOf,
    saveShapeRecipeInTransaction,
    type ShapeRecipeMember,
} from "@/db-functions/shapeRecipes";
import { readTimelineEndBeats } from "@/db-functions/timelines";
import type { DbTransaction } from "@/db-functions/types";
import type { XY } from "../types";
import {
    boxesAt,
    membershipAfter,
    movedBox,
    withoutMembers,
    type PlacedBox,
    type StoredParams,
} from "./placedBox";

/** Marchers that left a box in an edit, and the box as it was saved without them */
export interface BoxLeave {
    readonly recipeId: number;
    readonly timelineId: number | null;
    readonly left: readonly number[];
    readonly box: PlacedBox;
    /** Who is still in the box, on their spots */
    readonly members: readonly ShapeRecipeMember[];
}

/**
 * Keeps placed boxes true to the field through a coordinate edit
 * (docs/timeline/research/shapes/07-placed-boxes.md): `afterWrite` runs inside the edit, after its
 * positions are written, and saves what the edit did to the boxes it touched, in the same undo
 * step.
 *
 * - Every member of a box moved the same way: the box moves.
 * - Some members moved off their spots: they leave, and their spots stay as holes. `leaves` lists
 *   them after the edit, for the toast that offers to fill the holes.
 * - A marcher that takes another's place (`trades`, a swap, #1699) takes that marcher's spot when it
 *   lands on it: membership follows the spot, so a swap inside a box keeps it whole.
 *   A box held from an earlier move is copied with its trade only when this move has all of who
 *   would be in it: the save leaves out the others, and writing holds for them would stop later
 *   edits from flowing through. Otherwise the swap acts on it as any edit does.
 *
 * A box placed in an earlier move and held to this moment is saved as a copy on this edit's move;
 * the earlier one stays as it was.
 *
 * @param beat the moment the edit writes at
 * @param positionOf where a marcher stands at `beat` before the edit (the resolver, which doesn't
 *   have the edit yet while it is inside its transaction)
 * @param trades marchers that take another's place, as taker → the marcher whose place it takes
 */
export function boxMembershipEdit({
    moves,
    beat,
    positionOf,
    trades,
}: {
    moves: readonly { marcherId: number; x: number; y: number }[];
    beat: number;
    positionOf: (marcherId: number) => XY | undefined;
    trades?: ReadonlyMap<number, number>;
}): {
    afterWrite: (
        tx: DbTransaction,
        timelineId: number | null,
        written: readonly number[],
    ) => Promise<boolean>;
    readonly leaves: readonly BoxLeave[];
} {
    const leaves: BoxLeave[] = [];
    const movedAll = new Map(
        moves.map((m) => [m.marcherId, { x: m.x, y: m.y }] as const),
    );
    return {
        leaves,
        async afterWrite(tx, timelineId, written) {
            // Only the marchers whose positions went to this move: a drag inside a hold writes
            // the Held ones to the move arriving at it, and is called again for the rest
            const here = new Set(written);
            const moved = new Map([...movedAll].filter(([id]) => here.has(id)));
            if (moved.size === 0) return false;
            const recipes = await readShapeRecipesOf({
                db: tx,
                marcherIds: [...moved.keys()],
            });
            if (recipes.length === 0) return false;
            const ends = await readTimelineEndBeats(
                tx,
                recipes.flatMap((r) =>
                    r.timelineId === null ? [] : [r.timelineId],
                ),
            );
            const boxes = boxesAt({
                recipes,
                endBeatOf: (id) => (id === null ? 0 : ends.get(id)),
                beat,
                positionOf,
            });
            let wrote = false;
            // A member dragged by hand keeps an order set by hand (pathways step 4g)
            const into = { tx, timelineId, keepOrderMarks: true };
            for (const box of boxes) {
                const own = box.recipe.timelineId === timelineId;
                let change = membershipAfter(box, moved, trades);
                if (
                    change.type === "trade" &&
                    !own &&
                    !(await moveHoldsAllOf(
                        tx,
                        timelineId,
                        change.members.map((m) => m.marcherId),
                    ))
                )
                    change = membershipAfter(box, moved);
                if (change.type === "none") continue;
                const save = async (
                    params: StoredParams,
                    members: readonly ShapeRecipeMember[],
                ) =>
                    saveShapeRecipeInTransaction({
                        ...into,
                        recipe: { ...box.recipe, params },
                        members,
                        // A trade saved into another box first takes its marcher out of this
                        // one, which deletes a box that had only them: this saves it again
                        replaces:
                            own && (await readShapeRecipe(tx, box.recipe.id))
                                ? box.recipe.id
                                : undefined,
                    });
                if (change.type === "move") {
                    const out = movedBox(box, change.delta);
                    await save(out.params, out.members);
                } else {
                    // The spots keep their count; a trade puts its takers on the spots they took
                    const kept = withoutMembers(box.recipe, change.left);
                    const recipeId = await save(
                        kept.params as StoredParams,
                        change.type === "trade" ? change.members : kept.members,
                    );
                    // Who is in it as saved: the save leaves out marchers not in this move,
                    // and deletes a recipe it left with no one
                    const saved = await readShapeRecipe(tx, recipeId);
                    if (
                        change.left.length > 0 &&
                        saved &&
                        saved.members.length > 0
                    )
                        leaves.push({
                            recipeId,
                            timelineId,
                            left: change.left,
                            box,
                            members: saved.members,
                        });
                }
                wrote = true;
            }
            return wrote;
        },
    };
}
