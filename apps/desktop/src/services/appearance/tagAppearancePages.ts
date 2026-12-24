/**
 * Which tag appearances are in effect on each page: one starts on its page and holds until the
 * same tag's next one. Pure (no database or renderer imports), so the main process's move of
 * hidden appearances into Visible cues (`hiddenAppearancesToVisible.ts`) reads it as the canvas does.
 */

/** The fields of a tag appearance this reads */
export interface TagAppearanceStart {
    readonly id: number;
    readonly tag_id: number;
    readonly start_page_id: number;
}

/** The order tag styles are drawn in, the winning one first: by priority, then the newest */
export const byTagAppearancePriority = (
    a: { readonly id: number; readonly priority: number },
    b: { readonly id: number; readonly priority: number },
): number => b.priority - a.priority || b.id - a.id;

export type TagAppearanceIdsByPageId = Map<number, Set<number>>;
/**
 * Calculate the tag_appearance ID for every page.
 */
export const _calculateMapAllTagAppearanceIdsByPageId = ({
    tagAppearances,
    pagesInOrder,
}: {
    tagAppearances: readonly TagAppearanceStart[];
    pagesInOrder: readonly { readonly id: number }[];
}): TagAppearanceIdsByPageId => {
    const output: TagAppearanceIdsByPageId = new Map();

    const pageIdToOrder: Record<number, number> = {};
    pagesInOrder.forEach((page, index) => {
        pageIdToOrder[page.id] = index;
    });

    // Initialize the map with empty sets for each page
    for (const page of pagesInOrder) output.set(page.id, new Set<number>());

    // Group tag appearances by tag_id
    const appearancesByTagId: Record<number, TagAppearanceStart[]> = {};
    for (const appearance of tagAppearances) {
        if (!appearancesByTagId[appearance.tag_id])
            appearancesByTagId[appearance.tag_id] = [];
        appearancesByTagId[appearance.tag_id].push(appearance);
    }

    // Track the earliest start page order for each unique appearance ID
    // This handles the case where the same appearance ID appears with different start_page_ids
    const earliestStartOrderByAppearanceId: Record<number, number> = {};
    for (const appearance of tagAppearances) {
        const startPageOrder = pageIdToOrder[appearance.start_page_id];
        if (startPageOrder === undefined) continue;

        if (
            earliestStartOrderByAppearanceId[appearance.id] === undefined ||
            startPageOrder < earliestStartOrderByAppearanceId[appearance.id]
        ) {
            earliestStartOrderByAppearanceId[appearance.id] = startPageOrder;
        }
    }

    // For each tag, sort its appearances by page order and determine which pages they apply to
    for (const appearances of Object.values(appearancesByTagId)) {
        // Sort appearances by the order of their start_page_id
        const sortedAppearances = [...appearances].sort((a, b) => {
            const orderA = pageIdToOrder[a.start_page_id] ?? -1;
            const orderB = pageIdToOrder[b.start_page_id] ?? -1;
            return orderA - orderB;
        });

        // For each appearance, determine which pages it applies to
        for (let i = 0; i < sortedAppearances.length; i++) {
            const currentAppearance = sortedAppearances[i];
            const nextAppearance = sortedAppearances[i + 1];

            // Use the earliest start page order for this appearance ID
            // This ensures an appearance ID never appears before any of its start_page_ids
            const effectiveStartPageOrder =
                earliestStartOrderByAppearanceId[currentAppearance.id];
            if (effectiveStartPageOrder === undefined) continue;

            // Determine the end page order (exclusive)
            // Find the next appearance of the same tag that starts later
            let endPageOrder = pagesInOrder.length;
            if (nextAppearance) {
                const nextStartOrder =
                    pageIdToOrder[nextAppearance.start_page_id];
                if (nextStartOrder !== undefined) {
                    endPageOrder = nextStartOrder;
                }
            }

            // Add this appearance to all pages from the effective start to end (exclusive)
            for (
                let pageOrder = effectiveStartPageOrder;
                pageOrder < endPageOrder;
                pageOrder++
            ) {
                const page = pagesInOrder[pageOrder];
                const pageAppearances = output.get(page.id);
                if (pageAppearances) {
                    pageAppearances.add(currentAppearance.id);
                }
            }
        }
    }

    return output;
};
