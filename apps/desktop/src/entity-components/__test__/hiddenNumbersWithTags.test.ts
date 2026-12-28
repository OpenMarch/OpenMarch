// @vitest-environment node
import { describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type { SectionAppearance, TagAppearance } from "@/db-functions";
import type Marcher from "@/global/classes/Marcher";
import { resolveMarcherLook } from "@/entity-components/appearance";
import { _combineMarcherAppearances } from "@/hooks/queries/useMarcherAppearances";

/**
 * Drill numbers (a style's T) under tag appearances. A style's T is only on or off, and a tag
 * appearance is made with it on, so "on" says nothing about numbers: a tag that shows them on
 * purpose and one that only sets a color are stored alike.
 */
const fieldProperties =
    FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_WITH_END_ZONES;
const RED = { r: 255, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 255, a: 1 };

const section = {
    id: 1,
    section: "Flute",
    fill_color: null,
    outline_color: null,
    shape_type: "square",
    visible: true,
    label_visible: false,
} as SectionAppearance;

/** As Add tag appearance makes it, with one color picked */
const tagLook = (id: number, look: Partial<TagAppearance>) =>
    ({
        id,
        tag_id: id,
        start_page_id: 0,
        priority: 0,
        fill_color: null,
        outline_color: null,
        shape_type: null,
        visible: true,
        label_visible: true,
        ...look,
    }) as TagAppearance;

const lookWith = (
    tagAppearances: TagAppearance[],
    sectionAppearances: SectionAppearance[] = [section],
) =>
    resolveMarcherLook(
        _combineMarcherAppearances({
            marchers: [{ id: 1, section: "Flute" } as Marcher],
            sectionAppearances,
            marcherIdsByTagId: new Map(
                tagAppearances.map((a) => [a.tag_id, [1]]),
            ),
            tagAppearances,
            fieldProperties,
        })[1]!,
        fieldProperties.theme,
    );

const showingSection = { ...section, label_visible: true };
const colorOnly = tagLook(1, { fill_color: RED });
const hiding = tagLook(2, { label_visible: false });

describe("drill numbers with one tag appearance", () => {
    it.each([
        ["hidden", "hides them", "only sets a color", [section], colorOnly],
        ["hidden", "hides them", "hides them", [section], hiding],
        [
            "shown",
            "shows them",
            "only sets a color",
            [showingSection],
            colorOnly,
        ],
        ["hidden", "shows them", "hides them", [showingSection], hiding],
        ["shown", "is not set", "only sets a color", [], colorOnly],
        ["hidden", "is not set", "hides them", [], hiding],
    ])(
        "are %s when the section style %s and the tag %s",
        (numbers, _section, _tag, sections, tag) => {
            expect(lookWith([tag], sections).labelVisible).toBe(
                numbers === "shown",
            );
        },
    );
});

describe("drill numbers a section style hides", () => {
    it("stay hidden with two tag appearances that set colors", () => {
        const look = lookWith([colorOnly, tagLook(2, { outline_color: BLUE })]);
        expect(look.shape).toBe("square");
        expect(look.labelVisible).toBe(false);
    });
});

describe("drill numbers with several tag appearances", () => {
    // Listed highest priority first
    const ranked = (...tags: TagAppearance[]) =>
        tags.map((tag, i) => ({
            ...tag,
            id: i + 1,
            tag_id: i + 1,
            priority: tags.length - i,
        }));

    it.each([
        [
            "hidden",
            "hides them",
            "only color",
            [section],
            [colorOnly, colorOnly, colorOnly],
        ],
        [
            "shown",
            "shows them",
            "only color",
            [showingSection],
            [colorOnly, colorOnly],
        ],
        ["shown", "is not set", "only color", [], [colorOnly, colorOnly]],
        [
            "hidden",
            "shows them",
            "hide them on top",
            [showingSection],
            [hiding, colorOnly],
        ],
        [
            "hidden",
            "shows them",
            "hide them underneath",
            [showingSection],
            [colorOnly, hiding],
        ],
        [
            "hidden",
            "shows them",
            "hide them third",
            [showingSection],
            [colorOnly, colorOnly, hiding],
        ],
        [
            "hidden",
            "is not set",
            "hide them third",
            [],
            [colorOnly, colorOnly, hiding],
        ],
    ])(
        "are %s when the section style %s and the tags %s",
        (numbers, _section, _tags, sections, tags) => {
            expect(lookWith(ranked(...tags), sections).labelVisible).toBe(
                numbers === "shown",
            );
        },
    );
});
