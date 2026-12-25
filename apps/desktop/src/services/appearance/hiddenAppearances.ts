/**
 * Visible replaces the appearance eye (fork #1245, owner 2026-12-06): a section style or tag
 * appearance that hid its marchers becomes Visible cues, so they leave and come back on the same
 * counts as before. This plans those cues from the stored appearances. Pure (no database or
 * renderer imports): the main process runs it as a file opens (`hiddenAppearancesToVisible.ts`).
 *
 * Who was hidden where is read as the field read it (`appearanceSteps.ts`):
 *
 * - Each page's appearance takes effect at the page's flag: home at the start of the show, every
 *   other page at its end, where marchers arrive. It holds until the next page whose appearance
 *   differs.
 * - A marcher's stack on a page is the tag appearances in effect there (`tagAppearancePages.ts`),
 *   highest priority first (then the newest), then their section's style, then shown. Whether it
 *   hides is `appearanceIsHidden`'s answer for that stack.
 *
 * A cue sits on the beat at the flag: the first count for home, the next page's first beat for
 * any other page, and for the last page the beat `lastPageCounts` after its start
 * (`fromDatabasePages`), or the last beat when that runs past the show's end, which has no beat of
 * its own.
 * Two flags on one beat: the later page wins. Each marcher's cues are only the changes, starting
 * from shown, and marchers whose changes fall on the same counts share a cue.
 */
import { appearanceIsHidden } from "@/entity-components/appearance";
import {
    _calculateMapAllTagAppearanceIdsByPageId,
    type TagAppearanceStart,
    byTagAppearancePriority,
} from "./tagAppearancePages";

/** A tag appearance as this reads it */
export interface HiddenTagAppearance extends TagAppearanceStart {
    readonly priority: number;
    readonly visible: boolean;
}

/** A Visible cue the move writes: off (`hidden`) or back on, from beat `beatIndex` */
export interface PlannedVisibleCue {
    /** Index of the beat in show order (beats by position; index 0 is the fixed beat at 0) */
    readonly beatIndex: number;
    readonly hidden: boolean;
    /** Ascending */
    readonly marcherIds: readonly number[];
}

/**
 * The Visible cues that keep hidden appearances hidden (see the file comment). Empty when nobody
 * was ever hidden.
 *
 * @param beatCount how many beats the show has, the fixed beat at 0 included
 * @param pages every page in show order, by the index of its start beat
 * @param lastPageCounts how many counts the last page has (the show's `last_page_counts`)
 * @param marchers the performers (props and equipment had no eye)
 * @param sections the section styles in stored order: a marcher takes the first for its section
 */
export function planVisibleFromAppearances({
    beatCount,
    pages,
    lastPageCounts,
    marchers,
    sections,
    marcherIdsByTagId,
    tagAppearances,
}: {
    beatCount: number;
    pages: readonly { readonly id: number; readonly startIndex: number }[];
    lastPageCounts: number;
    marchers: readonly { readonly id: number; readonly section: string }[];
    sections: readonly {
        readonly section: string;
        readonly visible: boolean;
    }[];
    marcherIdsByTagId: ReadonlyMap<number, readonly number[]>;
    tagAppearances: readonly HiddenTagAppearance[];
}): PlannedVisibleCue[] {
    if (beatCount === 0 || pages.length === 0 || marchers.length === 0)
        return [];
    const anyHidden =
        sections.some((s) => !s.visible) ||
        tagAppearances.some((a) => !a.visible);
    if (!anyHidden) return [];

    const idsByPage = _calculateMapAllTagAppearanceIdsByPageId({
        tagAppearances,
        pagesInOrder: pages,
    });
    // Each marcher's tags' appearances, highest priority first (then the newest), as the canvas
    // stacks them
    const tagsOfMarcher = new Map<number, HiddenTagAppearance[]>();
    for (const appearance of tagAppearances)
        for (const id of marcherIdsByTagId.get(appearance.tag_id) ?? []) {
            const list = tagsOfMarcher.get(id) ?? [];
            list.push(appearance);
            tagsOfMarcher.set(id, list);
        }
    for (const list of tagsOfMarcher.values())
        list.sort(byTagAppearancePriority);

    const lastBeat = beatCount - 1;
    // The page's flag (`pageFlags`): its end, past its last beat, as `fromDatabasePages` cuts it
    const beatAtFlag = (pageIndex: number): number => {
        const start = pages[pageIndex]!.startIndex;
        const end =
            pageIndex + 1 < pages.length
                ? pages[pageIndex + 1]!.startIndex
                : Math.min(start + lastPageCounts, beatCount);
        const flag = pageIndex === 0 ? 0 : Math.max(end, start + 1);
        return Math.min(Math.max(flag, 1), lastBeat);
    };

    // By marcher, whether it's hidden from each beat, later pages winning on one beat
    const hiddenFrom = new Map<number, Map<number, boolean>>();
    let previousIds: ReadonlySet<number> = new Set();
    pages.forEach((page, pageIndex) => {
        const ids = idsByPage.get(page.id) ?? previousIds;
        previousIds = ids;
        const beat = beatAtFlag(pageIndex);
        for (const marcher of marchers) {
            const stack: { visible: boolean }[] = (
                tagsOfMarcher.get(marcher.id) ?? []
            ).filter((a) => ids.has(a.id));
            const section = sections.find((s) => s.section === marcher.section);
            if (section) stack.push(section);
            stack.push({ visible: true });
            const byBeat = hiddenFrom.get(marcher.id) ?? new Map();
            byBeat.set(beat, appearanceIsHidden(stack));
            hiddenFrom.set(marcher.id, byBeat);
        }
    });

    // Only the changes, from shown; one cue per beat and value
    const grouped = new Map<
        string,
        PlannedVisibleCue & { marcherIds: number[] }
    >();
    for (const marcher of [...marchers].sort((a, b) => a.id - b.id)) {
        let hidden = false;
        const byBeat = hiddenFrom.get(marcher.id);
        if (!byBeat) continue;
        for (const beatIndex of [...byBeat.keys()].sort((a, b) => a - b)) {
            const now = byBeat.get(beatIndex)!;
            if (now === hidden) continue;
            hidden = now;
            const key = `${beatIndex}:${now}`;
            const cue = grouped.get(key) ?? {
                beatIndex,
                hidden: now,
                marcherIds: [],
            };
            cue.marcherIds.push(marcher.id);
            grouped.set(key, cue);
        }
    }
    return [...grouped.values()].sort(
        (a, b) =>
            a.beatIndex - b.beatIndex ||
            Number(b.hidden) - Number(a.hidden) ||
            a.marcherIds[0]! - b.marcherIds[0]!,
    );
}
