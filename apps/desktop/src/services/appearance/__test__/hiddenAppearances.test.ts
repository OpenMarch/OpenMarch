// @vitest-environment node
import { describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type Marcher from "@/global/classes/Marcher";
import type { SectionAppearance, TagAppearance } from "@/db-functions";
import { _calculateMapAllTagAppearanceIdsByPageId } from "../tagAppearancePages";
import {
    buildAppearanceSteps,
    hiddenMarcherIdsAtBeat,
} from "../appearanceSteps";
import {
    planVisibleFromAppearances,
    type HiddenTagAppearance,
} from "../hiddenAppearances";

/**
 * 17 beats (index 0 is the fixed beat at 0). Pages 1 (home), 2, 3 and 4 start on beat indexes 0,
 * 1, 5 and 9, and the last page has 4 counts: their flags are beat 0 (home), 5, 9 and 13.
 */
const BASE = {
    beatCount: 17,
    lastPageCounts: 4,
    pages: [
        { id: 1, startIndex: 0 },
        { id: 2, startIndex: 1 },
        { id: 3, startIndex: 5 },
        { id: 4, startIndex: 9 },
    ],
    marchers: [
        { id: 1, section: "Trumpet" },
        { id: 2, section: "Trumpet" },
        { id: 3, section: "Snare" },
    ],
    sections: [] as { section: string; visible: boolean }[],
    marcherIdsByTagId: new Map<number, number[]>(),
    tagAppearances: [] as HiddenTagAppearance[],
};

const tagAppearance = (
    id: number,
    startPageId: number,
    visible: boolean,
    priority = 0,
    tagId = 10,
): HiddenTagAppearance => ({
    id,
    tag_id: tagId,
    start_page_id: startPageId,
    priority,
    visible,
});

describe("hidden appearances as Visible cues (fork #1245)", () => {
    it("plans nothing when no appearance hides", () => {
        expect(
            planVisibleFromAppearances({
                ...BASE,
                sections: [{ section: "Trumpet", visible: true }],
            }),
        ).toEqual([]);
    });

    it("turns a hidden section into one Visible off from the first count", () => {
        expect(
            planVisibleFromAppearances({
                ...BASE,
                sections: [{ section: "Trumpet", visible: false }],
            }),
        ).toEqual([{ beatIndex: 1, hidden: true, marcherIds: [1, 2] }]);
    });

    it("hides a tag's marchers from its page's flag and shows them again at the next one's", () => {
        expect(
            planVisibleFromAppearances({
                ...BASE,
                marcherIdsByTagId: new Map([[10, [1, 3]]]),
                // Hidden from page 2 on; page 3's appearance shows them again
                tagAppearances: [
                    tagAppearance(100, 2, false),
                    tagAppearance(101, 3, true),
                ],
            }),
        ).toEqual([
            { beatIndex: 5, hidden: true, marcherIds: [1, 3] },
            { beatIndex: 9, hidden: false, marcherIds: [1, 3] },
        ]);
    });

    it("puts the last page's change at its end, its last page counts after its start", () => {
        expect(
            planVisibleFromAppearances({
                ...BASE,
                marcherIdsByTagId: new Map([[10, [2]]]),
                tagAppearances: [tagAppearance(100, 4, false)],
            }),
        ).toEqual([{ beatIndex: 13, hidden: true, marcherIds: [2] }]);
    });

    it("puts it on the last beat when the last page runs past the show's end, which has none", () => {
        expect(
            planVisibleFromAppearances({
                ...BASE,
                lastPageCounts: 12,
                marcherIdsByTagId: new Map([[10, [2]]]),
                tagAppearances: [tagAppearance(100, 4, false)],
            }),
        ).toEqual([{ beatIndex: 16, hidden: true, marcherIds: [2] }]);
    });

    it("reads a stack as the field did: a shown tag over a hidden section still hides", () => {
        // appearanceIsHidden looks past a shown top layer to the next one
        expect(
            planVisibleFromAppearances({
                ...BASE,
                sections: [{ section: "Trumpet", visible: false }],
                marcherIdsByTagId: new Map([[10, [1]]]),
                tagAppearances: [tagAppearance(100, 1, true)],
            }),
        ).toEqual([{ beatIndex: 1, hidden: true, marcherIds: [1, 2] }]);
    });

    it("hides by the higher-priority tag over a shown one", () => {
        expect(
            planVisibleFromAppearances({
                ...BASE,
                marcherIdsByTagId: new Map([
                    [10, [1]],
                    [11, [1]],
                ]),
                tagAppearances: [
                    tagAppearance(100, 1, true, 0, 10),
                    tagAppearance(101, 3, false, 5, 11),
                ],
            }),
        ).toEqual([{ beatIndex: 9, hidden: true, marcherIds: [1] }]);
    });

    it("leaves out performers whose section has no style and no tag", () => {
        const cues = planVisibleFromAppearances({
            ...BASE,
            sections: [{ section: "Snare", visible: false }],
        });
        expect(cues.flatMap((c) => c.marcherIds)).toEqual([3]);
    });
});

/** A small seeded random, so a failure repeats */
function random(seed: number) {
    let x = seed;
    return () => {
        x = (x * 1103515245 + 12345) % 2 ** 31;
        return x / 2 ** 31;
    };
}

describe("parity with the field's own reading of the eye", () => {
    it.each([1, 2, 3, 4, 5, 6, 7, 8])(
        "hides the same marchers at every page flag (seed %i)",
        (seed) => {
            const next = random(seed);
            const pick = <T>(list: readonly T[]) =>
                list[Math.floor(next() * list.length)]!;
            const marchers = [1, 2, 3, 4, 5, 6].map((id) => ({
                id,
                section: pick(["Trumpet", "Snare", "Flute"]),
            }));
            const sections = ["Trumpet", "Snare"].map((section) => ({
                section,
                visible: next() > 0.5,
            }));
            const marcherIdsByTagId = new Map<number, number[]>([
                [10, marchers.filter(() => next() > 0.5).map((m) => m.id)],
                [11, marchers.filter(() => next() > 0.5).map((m) => m.id)],
            ]);
            const tagAppearances: HiddenTagAppearance[] = [];
            let id = 100;
            for (const tagId of [10, 11])
                for (const page of BASE.pages)
                    if (next() > 0.5)
                        tagAppearances.push({
                            id: id++,
                            tag_id: tagId,
                            start_page_id: page.id,
                            priority: Math.floor(next() * 3),
                            visible: next() > 0.5,
                        });

            const cues = planVisibleFromAppearances({
                ...BASE,
                marchers,
                sections,
                marcherIdsByTagId,
                tagAppearances,
            });
            // Who the cues hide from each beat on
            const hiddenAt = (beat: number) => {
                const hidden = new Set<number>();
                for (const cue of cues)
                    if (cue.beatIndex <= beat)
                        for (const m of cue.marcherIds)
                            if (cue.hidden) hidden.add(m);
                            else hidden.delete(m);
                return hidden;
            };

            // The field's reading
            const flags = BASE.pages.map((page, i) => ({
                pageId: page.id,
                flag:
                    i === 0
                        ? 0
                        : (BASE.pages[i + 1]?.startIndex ??
                          page.startIndex + BASE.lastPageCounts),
            }));
            const steps = buildAppearanceSteps({
                flags,
                marchers: marchers as unknown as Marcher[],
                sectionAppearances: sections.map((s, i) => ({
                    id: i + 1,
                    section: s.section,
                    visible: s.visible,
                    label_visible: true,
                    fill_color: null,
                    outline_color: null,
                    shape_type: null,
                })) as unknown as SectionAppearance[],
                marcherIdsByTagId,
                tagAppearances: tagAppearances.map((a) => ({
                    ...a,
                    label_visible: true,
                    fill_color: null,
                    outline_color: null,
                    shape_type: null,
                })) as unknown as TagAppearance[],
                tagAppearanceIdsByPageId:
                    _calculateMapAllTagAppearanceIdsByPageId({
                        tagAppearances,
                        pagesInOrder: BASE.pages,
                    }),
                fieldProperties:
                    FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_WITH_END_ZONES,
            });
            for (const { flag } of flags) {
                // The cue for the end of the show sits on the last beat
                const beat = Math.min(Math.max(flag, 1), BASE.beatCount - 1);
                expect([...hiddenAt(beat)].sort()).toEqual(
                    [...hiddenMarcherIdsAtBeat(steps, flag)].sort(),
                );
            }
        },
    );
});
