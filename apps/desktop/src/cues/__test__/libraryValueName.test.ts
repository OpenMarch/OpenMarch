// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cueLibraryValue } from "@openmarch/core";
import {
    libraryGroupName,
    libraryValueName,
    libraryValueWords,
    settingName,
    settingOptionName,
    type Say,
} from "../libraryValueName";

/** Translations that know some keys; a missing one gives the fallback, as the app's does */
const sayWith =
    (known: Record<string, string>): Say =>
    (key, fallback) =>
        known[key] ?? fallback;
const none = sayWith({});
const value = (id: string) => cueLibraryValue(`builtin:${id}`)!;

describe("a library value's name (UI-36)", () => {
    it("is the translations' by the value's key", () => {
        const say = sayWith({ "cues.pose.hornUp": "Bells to the box" });
        expect(libraryValueName("builtin:horn.up", say)).toBe(
            "Bells to the box",
        );
    });

    it("falls back to the library's own name, so a new value has one", () => {
        expect(libraryValueName("builtin:horn.up", none)).toBe("Horns up");
        expect(libraryValueName("builtin:posture.kneel", none)).toBe("Kneel");
        // A translator that hands back the key for a missing one
        expect(libraryValueName("builtin:horn.trail", (key) => key)).toBe(
            "Trail",
        );
        // Not in the library at all: its id, and nothing for no value
        expect(libraryValueName("library:made.up", none)).toBe(
            "library:made.up",
        );
        expect(libraryValueName(null, none)).toBe("");
    });
});

describe("what a value can be typed as", () => {
    it("is its name, then the translations' short forms", () => {
        const say = sayWith({
            "cues.pose.hornDown": "Horns down",
            "cues.poseWords.hornDown": "down, hd",
        });
        expect(libraryValueWords(value("horn.down"), say)).toEqual([
            "Horns down",
            "down",
            "hd",
        ]);
    });

    it("is its name and the library's short label without them", () => {
        expect(libraryValueWords(value("horn.up"), none)).toEqual([
            "Horns up",
            "HU",
        ]);
        // Neutral's label is a dash: only its name
        expect(libraryValueWords(value("posture.neutral"), none)).toEqual([
            "Neutral",
        ]);
    });

    it("lists a word once", () => {
        const say = sayWith({
            "cues.poseWords.hornTrail": "trail, Trail, , t",
        });
        expect(libraryValueWords(value("horn.trail"), say)).toEqual([
            "Trail",
            "trail",
            "t",
        ]);
    });
});

describe("groups and settings", () => {
    it("are named by the translations, or by their own key", () => {
        const say = sayWith({
            "cues.poseGroup.winds": "Horns",
            "cues.poseSetting.angle": "Angle",
            "cues.poseOption.angle.plus10": "+10°",
        });
        expect(libraryGroupName("winds", say)).toBe("Horns");
        expect(libraryGroupName("flag", none)).toBe("flag");
        expect(settingName("angle", say)).toBe("Angle");
        expect(settingName("height", none)).toBe("height");
        expect(settingOptionName("angle", "plus10", say)).toBe("+10°");
        expect(settingOptionName("angle", "box", none)).toBe("box");
    });
});
