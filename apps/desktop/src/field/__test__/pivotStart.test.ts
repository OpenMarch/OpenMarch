import { beforeEach, describe, expect, it } from "vitest";
import {
    defaultSettings,
    parseSettings,
    useUiSettingsStore,
} from "@/stores/UiSettingsStore";
import { rotateFieldView, setFieldViewTurns } from "../fieldViewTurns";
import { pivotStart } from "../pivotStart";

describe("the pivot grid spot a new selection starts on (#1314)", () => {
    beforeEach(() =>
        useUiSettingsStore.setState({ uiSettings: defaultSettings }),
    );

    it("is the middle until a spot is picked, then the spot picked", () => {
        expect(pivotStart.get()).toBe("c");
        pivotStart.set("w");
        expect(pivotStart.get()).toBe("w");
        pivotStart.set("c");
        expect(pivotStart.get()).toBe("c");
    });

    it("stays on the same side of the screen when the field view is turned", () => {
        pivotStart.set("w");
        // From the performers' side, the field's right is on the left of the screen
        setFieldViewTurns(2);
        expect(pivotStart.get()).toBe("e");
        // A quarter turn clockwise puts the field's front on the left
        setFieldViewTurns(1);
        expect(pivotStart.get()).toBe("s");
        setFieldViewTurns(3);
        expect(pivotStart.get()).toBe("n");
        setFieldViewTurns(0);
        expect(pivotStart.get()).toBe("w");
    });

    it("keeps the spot picked with the view turned as long as it stays turned", () => {
        for (const turns of [0, 1, 2, 3]) {
            setFieldViewTurns(turns);
            for (const key of ["nw", "n", "e", "se", "c"] as const) {
                pivotStart.set(key);
                expect(pivotStart.get()).toBe(key);
            }
        }
        setFieldViewTurns(2);
        pivotStart.set("nw");
        rotateFieldView(1);
        rotateFieldView(1);
        expect(pivotStart.get()).toBe("se");
    });

    it("is kept across restarts, the middle for anything unreadable", () => {
        expect(parseSettings('{"pivotStart":"sw"}').pivotStart).toBe("sw");
        expect(parseSettings('{"pivotStart":"up"}').pivotStart).toBe("c");
        expect(parseSettings("{}").pivotStart).toBe("c");
    });
});
