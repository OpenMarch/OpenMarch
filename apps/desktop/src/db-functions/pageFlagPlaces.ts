/**
 * Where a page flag may stand among the pages, and the pages with one moved. The write
 * (`movePageFlagInTransaction`) and the timeline drawing moves that are still being saved both ask
 * here, so what is drawn is what gets saved. What timelines allow is the write's alone.
 */

/** A page's counts: it starts at `start`, and its flag is at `end` */
export interface PageCounts {
    readonly start: number;
    readonly end: number;
}

/** Whether page `index`'s flag at `beat` leaves its page and the one after it a count each */
export const flagFitsAt = (
    pages: readonly PageCounts[],
    index: number,
    beat: number,
): boolean => {
    const next = pages[index + 1];
    return beat > pages[index]!.start && (!next || beat < next.end);
};

/** `pages`, in show order, with page `index`'s flag at `beat`: it and the one after it change */
export const pagesWithFlagAt = <T extends PageCounts>(
    pages: readonly T[],
    index: number,
    beat: number,
): T[] =>
    pages.map((page, i) =>
        i === index
            ? { ...page, end: beat }
            : i === index + 1
              ? { ...page, start: beat }
              : page,
    );
