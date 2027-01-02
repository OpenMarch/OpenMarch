// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

/** The web build (`isWebBuild`) changes some default bindings; load them as it does. */
async function loadWebKeymap() {
    vi.stubEnv("VITE_PUBLIC_WEB_BUILD", "true");
    vi.resetModules();
    const keymap = await import("../keymap");
    const definitions = await import("../definitions");
    return { ...keymap, ...definitions };
}

describe("web build shortcuts", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.resetModules();
    });

    it("leaves Open where the web had it (fork #1494)", async () => {
        const { ACTIONS } = await loadWebKeymap();
        expect(ACTIONS.launchLoadFileDialogue).toEqual({
            labelKey: "actions.file.loadDialogue",
            category: "file",
            scope: "global",
            defaultBindings: ["$mod+O"],
            // As on desktop, a held key opens once
            ignoreRepeat: true,
        });
    });

    it("shipped defaults have no conflicts", async () => {
        const { findConflicts } = await loadWebKeymap();
        expect(findConflicts()).toEqual([]);
    });

    it("binds Cmd/Ctrl+S to saving and moves swap off it", async () => {
        const { getEffectiveBindings } = await loadWebKeymap();
        expect(getEffectiveBindings("launchSaveFileDialogue")).toEqual([
            "$mod+S",
        ]);
        expect(getEffectiveBindings("launchLoadFileDialogue")).toEqual([
            "$mod+O",
        ]);
        expect(getEffectiveBindings("swapMarchers")).toEqual(["$mod+Shift+S"]);
        // No working copies on the web: Save now has no key to fight the download's
        expect(getEffectiveBindings("saveNow")).toEqual([]);
        // A browser keeps Cmd/Ctrl+N for a new window (fork #1494)
        expect(getEffectiveBindings("launchNewFileDialogue")).toEqual([]);
    });
});
