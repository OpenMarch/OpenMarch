// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    AGENT_MAIN_SETTING_KEYS,
    PROTECTED_MAIN_SETTINGS,
} from "../../../src/settings/settingsChannels";
import { createSettingsGate, type SettingsStoreLike } from "../settingsGate";

/**
 * Main-process settings gate:
 * - Protected keys are refused on plain `settings:set` from the editor window, and allowed from
 *   the Settings window.
 * - `settings:setFromAgent` enforces its closed allowlist and strict value checks, refuses all
 *   protected keys and `editorMode`, and broadcasts changes to all windows.
 * - `agents:turnOff` and `analytics:setConsent` narrow the two editor-window writes.
 */

function memoryStore(
    initial: Record<string, unknown> = {},
): SettingsStoreLike & {
    readonly data: Map<string, unknown>;
} {
    const data = new Map<string, unknown>(Object.entries(initial));
    return {
        data,
        get: (key) => data.get(key),
        set: (key, value) => {
            data.set(key, value);
        },
    };
}

function setup(initial: Record<string, unknown> = {}) {
    const store = memoryStore(initial);
    const broadcastToOthers = vi.fn();
    const broadcastToAll = vi.fn();
    const onLanguageChanged = vi.fn();
    const onEditorModeChanged = vi.fn();
    const onWorkingCopyDisabled = vi.fn();
    const onAutomaticUpdatesChanged = vi.fn();
    const onDiscordSettingsChanged = vi.fn();
    const onAgentsSettingsChanged = vi.fn();
    const onRefused = vi.fn();

    const gate = createSettingsGate<"editor" | "settings" | "other">({
        store,
        isSettingsWindow: (sender) => sender === "settings",
        isEditorWindow: (sender) => sender === "editor",
        broadcastToOthers,
        broadcastToAll,
        onLanguageChanged,
        onEditorModeChanged,
        onWorkingCopyDisabled,
        onAutomaticUpdatesChanged,
        onDiscordSettingsChanged,
        onAgentsSettingsChanged,
        onRefused,
    });

    return {
        store,
        gate,
        broadcastToOthers,
        broadcastToAll,
        onLanguageChanged,
        onEditorModeChanged,
        onWorkingCopyDisabled,
        onAutomaticUpdatesChanged,
        onDiscordSettingsChanged,
        onAgentsSettingsChanged,
        onRefused,
    };
}

describe("settingsGate: plain settings:set", () => {
    it("refuses every protected key from the editor window without writing anything", () => {
        for (const key of PROTECTED_MAIN_SETTINGS) {
            const { store, gate, broadcastToOthers, onAgentsSettingsChanged } =
                setup({ [key]: "original" });

            const result = gate.setFromRenderer("editor", {
                [key]: "tampered",
            });
            expect(result).toEqual({ ok: false, rejectedKeys: [key] });
            expect(store.get(key)).toBe("original");
            expect(broadcastToOthers).not.toHaveBeenCalled();
            expect(onAgentsSettingsChanged).not.toHaveBeenCalled();
        }
    });

    it("rejects a mixed payload atomically when any key is protected from the editor window", () => {
        const { store, gate, broadcastToOthers } = setup({
            theme: "light",
            optOutAnalytics: true,
        });

        const result = gate.setFromRenderer("editor", {
            theme: "dark",
            optOutAnalytics: false,
        });
        expect(result).toEqual({
            ok: false,
            rejectedKeys: ["optOutAnalytics"],
        });
        expect(store.get("theme")).toBe("light");
        expect(store.get("optOutAnalytics")).toBe(true);
        expect(broadcastToOthers).not.toHaveBeenCalled();
    });

    it("allows protected keys from the Settings window and runs side effects", () => {
        const {
            store,
            gate,
            broadcastToOthers,
            onAgentsSettingsChanged,
            onAutomaticUpdatesChanged,
            onDiscordSettingsChanged,
            onWorkingCopyDisabled,
        } = setup();

        expect(
            gate.setFromRenderer("settings", {
                agentsEnabled: true,
                optOutAnalytics: false,
                discordPresenceShowName: true,
                tolgeeApiKey: "secret-key",
                workingCopySaves: false,
                automaticUpdates: false,
            }),
        ).toEqual({ ok: true });

        expect(store.get("agentsEnabled")).toBe(true);
        expect(store.get("optOutAnalytics")).toBe(false);
        expect(store.get("discordPresenceShowName")).toBe(true);
        expect(store.get("tolgeeApiKey")).toBe("secret-key");
        expect(store.get("workingCopySaves")).toBe(false);
        expect(store.get("automaticUpdates")).toBe(false);
        expect(broadcastToOthers).toHaveBeenCalledTimes(1);
        expect(onAgentsSettingsChanged).toHaveBeenCalledTimes(1);
        expect(onAutomaticUpdatesChanged).toHaveBeenCalledWith(false);
        expect(onDiscordSettingsChanged).toHaveBeenCalledTimes(1);
        expect(onWorkingCopyDisabled).toHaveBeenCalledTimes(1);
    });

    it("keeps unprotected editor-window writes like editorMode working", () => {
        const { store, gate, broadcastToOthers, onEditorModeChanged } = setup();
        expect(gate.setFromRenderer("editor", { editorMode: "basic" })).toEqual(
            { ok: true },
        );
        expect(store.get("editorMode")).toBe("basic");
        expect(broadcastToOthers).toHaveBeenCalledWith("editor", {
            editorMode: "basic",
        });
        expect(onEditorModeChanged).toHaveBeenCalledTimes(1);
    });
});

describe("settingsGate: settings:setFromAgent", () => {
    it("allows every allowlisted key with valid values and broadcasts to all windows", async () => {
        const { store, gate, broadcastToAll, onLanguageChanged } = setup();

        const payload = {
            theme: "dark",
            language: "es",
            view3dAutoOpen: true,
        };
        expect(new Set(Object.keys(payload))).toEqual(AGENT_MAIN_SETTING_KEYS);

        const result = await gate.setFromAgent("editor", payload);
        expect(result).toEqual({ ok: true });
        expect(store.get("theme")).toBe("dark");
        expect(store.get("language")).toBe("es");
        expect(store.get("view3dAutoOpen")).toBe(true);
        expect(onLanguageChanged).toHaveBeenCalledWith("es");
        expect(broadcastToAll).toHaveBeenCalledWith(payload);
    });

    it("refuses every protected key and editorMode on the agent channel", async () => {
        for (const key of [...PROTECTED_MAIN_SETTINGS, "editorMode"]) {
            const { store, gate, broadcastToAll } = setup({
                [key]: "initial",
            });
            const result = await gate.setFromAgent("editor", {
                [key]: "changed",
            });
            expect(result).toEqual({
                ok: false,
                code: "setting_protected",
                rejectedKeys: [key],
            });
            expect(store.get(key)).toBe("initial");
            expect(broadcastToAll).not.toHaveBeenCalled();
        }
    });

    it("refuses unknown keys, empty payloads, invalid values and non-editor senders atomically", async () => {
        const { store, gate, broadcastToAll } = setup({ theme: "light" });

        expect(await gate.setFromAgent("editor", {})).toEqual({
            ok: false,
            code: "invalid_params",
            rejectedKeys: [],
        });
        expect(
            await gate.setFromAgent("editor", {
                theme: "dark",
                databasePath: "/etc/passwd",
            }),
        ).toEqual({
            ok: false,
            code: "invalid_params",
            rejectedKeys: ["databasePath"],
        });
        expect(
            await gate.setFromAgent("editor", { theme: "neon-purple" }),
        ).toEqual({
            ok: false,
            code: "invalid_params",
            rejectedKeys: ["theme"],
        });
        expect(await gate.setFromAgent("editor", { language: "zz" })).toEqual({
            ok: false,
            code: "invalid_params",
            rejectedKeys: ["language"],
        });
        expect(
            await gate.setFromAgent("editor", { view3dAutoOpen: "no" }),
        ).toEqual({
            ok: false,
            code: "invalid_params",
            rejectedKeys: ["view3dAutoOpen"],
        });
        expect(await gate.setFromAgent("other", { theme: "dark" })).toEqual({
            ok: false,
            code: "setting_protected",
            rejectedKeys: [],
        });

        expect(store.get("theme")).toBe("light");
        expect(store.get("databasePath")).toBeUndefined();
        expect(broadcastToAll).not.toHaveBeenCalled();
    });
});

describe("settingsGate: narrow editor channels", () => {
    it("agents:turnOff only sets agentsEnabled to false and applies settings", () => {
        const { store, gate, broadcastToOthers, onAgentsSettingsChanged } =
            setup({ agentsEnabled: true });

        gate.turnOffAgents("editor");
        expect(store.get("agentsEnabled")).toBe(false);
        expect(broadcastToOthers).toHaveBeenCalledWith("editor", {
            agentsEnabled: false,
        });
        expect(onAgentsSettingsChanged).toHaveBeenCalledTimes(1);
    });

    it("analytics:setConsent writes only boolean optOutAnalytics values", () => {
        const { store, gate, broadcastToOthers } = setup();

        expect(gate.setAnalyticsConsent("editor", "yes")).toBe(false);
        expect(store.get("optOutAnalytics")).toBeUndefined();
        expect(broadcastToOthers).not.toHaveBeenCalled();

        expect(gate.setAnalyticsConsent("editor", true)).toBe(true);
        expect(store.get("optOutAnalytics")).toBe(true);
        expect(broadcastToOthers).toHaveBeenCalledWith("editor", {
            optOutAnalytics: true,
        });

        expect(gate.setAnalyticsConsent("editor", false)).toBe(true);
        expect(store.get("optOutAnalytics")).toBe(false);
    });

    it("workingCopy:setSaves writes only boolean workingCopySaves from the editor window", () => {
        const { store, gate, broadcastToAll, onWorkingCopyDisabled } = setup({
            workingCopySaves: true,
        });

        expect(gate.setWorkingCopySaves("other", false)).toBe(false);
        expect(gate.setWorkingCopySaves("editor", "off")).toBe(false);
        expect(store.get("workingCopySaves")).toBe(true);
        expect(broadcastToAll).not.toHaveBeenCalled();
        expect(onWorkingCopyDisabled).not.toHaveBeenCalled();

        expect(gate.setWorkingCopySaves("editor", false)).toBe(true);
        expect(store.get("workingCopySaves")).toBe(false);
        expect(broadcastToAll).toHaveBeenCalledWith({
            workingCopySaves: false,
        });
        expect(onWorkingCopyDisabled).toHaveBeenCalledTimes(1);

        expect(gate.setWorkingCopySaves("editor", true)).toBe(true);
        expect(store.get("workingCopySaves")).toBe(true);
        expect(broadcastToAll).toHaveBeenLastCalledWith({
            workingCopySaves: true,
        });
        expect(onWorkingCopyDisabled).toHaveBeenCalledTimes(1);
    });
});
