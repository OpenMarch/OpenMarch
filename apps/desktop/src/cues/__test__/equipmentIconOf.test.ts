import { describe, expect, it } from "vitest";
import { SECTION_ICONS } from "@/components/marcher/sectionIcons/SectionIcon";
import { EQUIPMENT_ICONS, ownIconOfValue } from "../equipmentIconOf";
import { iconOfValue } from "../equipmentIcons";

describe("an Equipment value's own icon", () => {
    it("is the icon the field draws for that item", () => {
        for (const item of [
            "rifle",
            "sabre",
            "flag",
            "trumpet",
            "tuba",
            "snare",
        ]) {
            const value = `builtin:equipment.${item}`;
            expect(ownIconOfValue(value)).toBe(
                EQUIPMENT_ICONS.get(iconOfValue(value)),
            );
            expect(ownIconOfValue(value)).toBeDefined();
        }
        expect(ownIconOfValue("builtin:equipment.rifle")).toBe(
            SECTION_ICONS.Rifle,
        );
    });

    it("is none for a value the field would draw as Other: it would say nothing", () => {
        expect(ownIconOfValue(null)).toBeUndefined();
        expect(ownIconOfValue("builtin:equipment.none")).toBeUndefined();
        expect(ownIconOfValue("builtin:equipment.winds")).toBeUndefined();
        // One of the show's flags has its picture instead
        expect(ownIconOfValue("library:7@abc")).toBeUndefined();
    });
});
