import { arrayMove } from "@dnd-kit/sortable";
import type { NewTagAppearanceArgs, TagAppearance } from "@/db-functions";
import { byTagAppearancePriority } from "@/services/appearance/tagAppearancePages";

/**
 * The style to add for `tagId` on `pageId` so nothing looks different until it's edited: the one
 * the tag already has there, carried on from an earlier page. `inEffect` is every tag's style in
 * effect on the page. A blank style when the tag has none.
 */
export function carriedTagAppearance(
    inEffect: readonly TagAppearance[],
    tagId: number,
    pageId: number,
): NewTagAppearanceArgs {
    const carried = inEffect.find((a) => a.tag_id === tagId);
    if (!carried) return { tag_id: tagId, start_page_id: pageId };
    // Of two equal priorities the newer style is drawn, which this one is about to be: a style
    // drawn over it now has to stay over it
    const under = inEffect.some(
        (a) =>
            a.priority === carried.priority &&
            byTagAppearancePriority(a, carried) < 0,
    );
    const {
        id: _id,
        created_at: _created,
        updated_at: _updated,
        ...look
    } = carried;
    return {
        ...look,
        start_page_id: pageId,
        priority: carried.priority - (under ? 1 : 0),
    };
}

/**
 * Moves one tag appearance in a page's list (shown highest priority first)
 * and returns the new order with priorities renumbered to match it.
 * Returns null when the move does nothing or an index is out of range.
 */
export function reorderTagAppearances<T extends { priority: number }>(
    order: readonly T[],
    fromIndex: number,
    toIndex: number,
): T[] | null {
    if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= order.length ||
        toIndex >= order.length
    )
        return null;
    return arrayMove([...order], fromIndex, toIndex).map((item, index) => ({
        ...item,
        priority: order.length - 1 - index,
    }));
}
