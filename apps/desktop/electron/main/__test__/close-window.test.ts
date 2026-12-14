import { describe, expect, it } from "vitest";
import { closeActionFor } from "../close-window";

describe("closeActionFor", () => {
    it("closes any window but the editor", () => {
        for (const showOpen of [true, false])
            expect(
                closeActionFor({
                    isEditor: false,
                    showOpen,
                    newShowDraft: false,
                }),
            ).toBe("closeWindow");
    });

    it("closes the show in the editor instead of quitting", () => {
        expect(
            closeActionFor({
                isEditor: true,
                showOpen: true,
                newShowDraft: false,
            }),
        ).toBe("closeShow");
    });

    it("does nothing on the launch page or in the new show steps", () => {
        expect(
            closeActionFor({
                isEditor: true,
                showOpen: false,
                newShowDraft: false,
            }),
        ).toBe("nothing");
        expect(
            closeActionFor({
                isEditor: true,
                showOpen: true,
                newShowDraft: true,
            }),
        ).toBe("nothing");
    });
});
