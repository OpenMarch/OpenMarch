import { describe, expect, it } from "vitest";
import {
    HIGHLIGHT_SELECTED_STORAGE_KEY,
    loadHighlightSelected,
    saveHighlightSelected,
} from "../selectionHighlight";

function memoryStorage(): Storage {
    const data = new Map<string, string>();
    return {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
    } as Storage;
}

describe("highlight selected marchers preference", () => {
    it("is on until turned off", () => {
        const storage = memoryStorage();
        expect(loadHighlightSelected(storage)).toBe(true);
        saveHighlightSelected(false, storage);
        expect(storage.getItem(HIGHLIGHT_SELECTED_STORAGE_KEY)).toBe("0");
        expect(loadHighlightSelected(storage)).toBe(false);
        saveHighlightSelected(true, storage);
        expect(loadHighlightSelected(storage)).toBe(true);
    });

    it("stays on when storage throws", () => {
        const broken = {
            getItem: () => {
                throw new Error("blocked");
            },
        } as unknown as Storage;
        expect(loadHighlightSelected(broken)).toBe(true);
    });
});
