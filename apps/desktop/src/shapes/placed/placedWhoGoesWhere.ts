import {
    choicesOn,
    orderRefusal,
    type AssignMarcher,
    type OrderChoice,
    type OrderRefusal,
} from "../assign";
import type { ShapeContext, XY } from "../types";
import { liveTargets, recalculatedTargets } from "./liveBox";
import type { PlacedBox } from "./placedBox";

/**
 * Who goes where on a placed shape (09-who-goes-where.md), shared by the floating editor
 * (`editTargets.ts`, `placedPick.ts`) and the agents' `edit_shape`. Pure: the caller reads where
 * the members come from, from the field or from the show.
 */

/** Where a placed shape's members come from in the move into it */
export interface PlacedComing {
    /** Each member's position at the move's start (the start flag); empty at Home */
    readonly origins: ReadonlyMap<number, XY>;
    /** The members as who goes where reads them (`placedSources`, `assignMarchersOf`) */
    readonly sources: readonly AssignMarcher[];
}

/**
 * Why `choice` can't be picked on `box`, or null when it can: a choice its kind doesn't list
 * (`notOnKind`), or one that doesn't fit where the members come from. Keep order and Reverse
 * always fit a placed Line: they fall back to the order it keeps.
 */
export function placedOrderRefusal(
    box: PlacedBox,
    choice: OrderChoice,
    sources: readonly AssignMarcher[] | null,
): OrderRefusal | "notOnKind" | null {
    if (choice !== "hand" && !choicesOn(box.kind).includes(choice))
        return "notOnKind";
    if (choice === "keep" || choice === "reverse") return null;
    return sources ? orderRefusal(sources, choice) : null;
}

/** An order picked on a placed shape: its members laid out again by it, on its own spots */
export const reorderPlaced = (
    box: PlacedBox,
    choice: OrderChoice,
    ctx: ShapeContext,
    coming: PlacedComing,
) =>
    liveTargets(
        box,
        box.params,
        ctx,
        true,
        coming.origins,
        choice,
        coming.sources,
    );

/**
 * Recalculate (#429): the members on the shape's own spots worked out again from where they come
 * from, in the order the shape keeps. Null when that changes nothing, the shape has empty spots
 * (Close up lays those out), or its kind keeps who stands where (a group, #603).
 */
export const recalculatePlaced = (
    box: PlacedBox,
    ctx: ShapeContext,
    coming: PlacedComing,
) =>
    box.kind.asIs
        ? null
        : recalculatedTargets(box, ctx, coming.origins, coming.sources);

/**
 * Members' spots after picking by hand (By hand): each pair's marcher takes its spot, and whoever
 * stood there takes the marcher's old one, so the shape stays full and holes stay holes. `slots`
 * is each member's spot now, by marcher id.
 */
export function pairedSlots(
    slots: ReadonlyMap<number, number>,
    pairs: Iterable<readonly [marcherId: number, slot: number]>,
): Map<number, number> {
    const next = new Map(slots);
    for (const [id, slot] of pairs) {
        const was = next.get(id);
        const there = [...next].find(([, s]) => s === slot)?.[0];
        if (there !== undefined && there !== id && was !== undefined)
            next.set(there, was);
        next.set(id, slot);
    }
    return next;
}
