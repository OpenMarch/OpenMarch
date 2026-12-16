import { afterEach, describe, expect, it, vi } from "vitest";
import { findConflicts, getEffectiveBindings } from "@/shortcuts/keymap";

const STORAGE_KEY = "openmarch:shortcutOverrides";

/** The store as the app loads it with `saved` in localStorage from an earlier version */
async function loadStoreWith(saved: Record<string, string[]>) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    vi.resetModules();
    const { useShortcutOverridesStore } =
        await import("../ShortcutOverridesStore");
    return useShortcutOverridesStore;
}

const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!) as unknown;

describe("saved shortcut overrides across a change of defaults (fork #1491)", () => {
    afterEach(() => {
        localStorage.removeItem(STORAGE_KEY);
        vi.resetModules();
    });

    it("keeps Cmd/Ctrl+S on Swap for someone who saved it there, and adds nothing", async () => {
        const store = await loadStoreWith({ swapMarchers: ["$mod+S", "J"] });
        const { overrides } = store.getState();
        expect(overrides).toEqual({ swapMarchers: ["$mod+S", "J"] });
        // Save now's new default gives the key up instead of fighting for it
        expect(getEffectiveBindings("saveNow", overrides)).toEqual([]);
        expect(findConflicts(overrides)).toEqual([]);
    });

    it("never writes Save now's yielded key, even after an unrelated edit", async () => {
        const store = await loadStoreWith({ swapMarchers: ["$mod+S"] });
        store.getState().addBinding("nextPage", "J");
        store.getState().removeBinding("nextPage", "J");
        store.getState().addBinding("previousPage", "J");
        expect(stored()).toEqual({
            swapMarchers: ["$mod+S"],
            previousPage: ["Q", "J"],
        });
        expect(store.getState().overrides).not.toHaveProperty("saveNow");
    });

    it("leaves saved keys the new defaults don't touch as they were", async () => {
        const saved = { nextPage: ["E", "J"], toggleMetronome: ["F9"] };
        const store = await loadStoreWith(saved);
        expect(store.getState().overrides).toEqual(saved);
    });

    it("gives Save now its key back when only Swap is reset, after a restart too", async () => {
        const store = await loadStoreWith({ swapMarchers: ["$mod+S"] });
        store.getState().resetAction("swapMarchers");
        expect(store.getState().overrides).toEqual({});
        expect(stored()).toEqual({});
        expect(
            getEffectiveBindings("saveNow", store.getState().overrides),
        ).toEqual(["$mod+S"]);

        vi.resetModules();
        const { useShortcutOverridesStore: relaunched } =
            await import("../ShortcutOverridesStore");
        expect(
            getEffectiveBindings("saveNow", relaunched.getState().overrides),
        ).toEqual(["$mod+S"]);
    });
});
