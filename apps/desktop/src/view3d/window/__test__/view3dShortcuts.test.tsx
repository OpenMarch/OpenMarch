import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shortcutGroups } from "@/components/ShortcutsDialog";
import { ACTIONS, type ActionId } from "@/shortcuts/definitions";
import { registerActionHandler } from "@/shortcuts/registry";
import {
    SHORTCUT_OVERRIDES_STORAGE_KEY,
    useShortcutOverridesStore,
} from "@/stores/ShortcutOverridesStore";
import View3dShortcuts from "../View3dShortcuts";

const requestPlayback = vi.fn();
const offs: Array<() => void> = [];

beforeEach(() => {
    (window as unknown as { view3d: unknown }).view3d = { requestPlayback };
});

afterEach(() => {
    offs.splice(0).forEach((off) => off());
    requestPlayback.mockReset();
    act(() => {
        useShortcutOverridesStore.getState().resetAll();
    });
    document.body.innerHTML = "";
});

function handle(id: ActionId) {
    const run = vi.fn();
    offs.push(registerActionHandler(id, { run, isEnabled: () => true }));
    return run;
}

/** Another window (the editor's Settings) saving the overrides */
function saveOverridesElsewhere(value: object) {
    const newValue = JSON.stringify(value);
    localStorage.setItem(SHORTCUT_OVERRIDES_STORAGE_KEY, newValue);
    act(() => {
        window.dispatchEvent(
            new StorageEvent("storage", {
                key: SHORTCUT_OVERRIDES_STORAGE_KEY,
                newValue,
            }),
        );
    });
}

describe("3D View window shortcuts (#1499)", () => {
    it("asks the editor to play with the editor's key", () => {
        render(<View3dShortcuts />);
        fireEvent.keyDown(window, { key: " ", code: "Space" });
        expect(requestPlayback).toHaveBeenCalledWith("playPause");
    });

    it("follows Play rebound in the editor's Settings, with no restart", () => {
        render(<View3dShortcuts />);
        saveOverridesElsewhere({ playPause: ["K"] });
        fireEvent.keyDown(window, { key: " ", code: "Space" });
        expect(requestPlayback).not.toHaveBeenCalled();
        fireEvent.keyDown(window, { key: "k", code: "KeyK" });
        expect(requestPlayback).toHaveBeenCalledWith("playPause");
    });

    it("undoes and redoes in the editor", () => {
        render(<View3dShortcuts />);
        fireEvent.keyDown(window, { key: "z", code: "KeyZ", ctrlKey: true });
        expect(requestPlayback).toHaveBeenLastCalledWith("performUndo");
        fireEvent.keyDown(window, {
            key: "Z",
            code: "KeyZ",
            ctrlKey: true,
            shiftKey: true,
        });
        expect(requestPlayback).toHaveBeenLastCalledWith("performRedo");
    });

    it("undoes in the editor on ⌘Z on a Mac", () => {
        const platform = vi
            .spyOn(navigator, "platform", "get")
            .mockReturnValue("MacIntel");
        try {
            render(<View3dShortcuts />);
            fireEvent.keyDown(window, {
                key: "z",
                code: "KeyZ",
                metaKey: true,
            });
            expect(requestPlayback).toHaveBeenCalledWith("performUndo");
        } finally {
            platform.mockRestore();
        }
    });

    it("toggles the editor's metronome", () => {
        render(<View3dShortcuts />);
        fireEvent.keyDown(window, { key: "m", code: "KeyM", ctrlKey: true });
        expect(requestPlayback).toHaveBeenCalledWith("toggleMetronome");
    });

    it("doesn't nudge marchers with the arrow keys", () => {
        render(<View3dShortcuts />);
        for (const code of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"])
            expect(fireEvent.keyDown(window, { key: code, code })).toBe(true);
        expect(requestPlayback).not.toHaveBeenCalled();
    });

    it("doesn't run the editor's field keys (F makes a page there)", () => {
        render(<View3dShortcuts />);
        fireEvent.keyDown(window, { key: "f", code: "KeyF" });
        expect(requestPlayback).not.toHaveBeenCalled();
    });

    it("runs the window's own actions on their keys, as rebound", () => {
        render(<View3dShortcuts />);
        const fullscreen = handle("view3dFullscreen");
        const camera3 = handle("view3dCamera3");
        fireEvent.keyDown(window, { key: "f", code: "KeyF" });
        fireEvent.keyDown(window, { key: "3", code: "Digit3" });
        expect(fullscreen).toHaveBeenCalledTimes(1);
        expect(camera3).toHaveBeenCalledWith({ index: 2 });

        saveOverridesElsewhere({ view3dFullscreen: ["G"] });
        fireEvent.keyDown(window, { key: "f", code: "KeyF" });
        fireEvent.keyDown(window, { key: "g", code: "KeyG" });
        expect(fullscreen).toHaveBeenCalledTimes(2);
    });

    it("lets go of a held speed key", () => {
        render(<View3dShortcuts />);
        fireEvent.keyDown(window, { key: "]", code: "BracketRight" });
        expect(requestPlayback).toHaveBeenLastCalledWith("holdFasterPlayback");
        fireEvent.keyUp(window, { key: "]", code: "BracketRight" });
        expect(requestPlayback).toHaveBeenLastCalledWith(
            "holdFasterPlayback",
            true,
        );
    });

    it("leaves keys to a text field", () => {
        render(<View3dShortcuts />);
        document.body.innerHTML = `<input id="t" />`;
        const input = document.getElementById("t")!;
        input.focus();
        fireEvent.keyDown(input, { key: " ", code: "Space" });
        expect(requestPlayback).not.toHaveBeenCalled();
    });

    it("leaves the window's own keys to a text field", () => {
        render(<View3dShortcuts />);
        const fullscreen = handle("view3dFullscreen");
        const camera1 = handle("view3dCamera1");
        document.body.innerHTML = `<input id="t" />`;
        const input = document.getElementById("t")!;
        input.focus();
        expect(fireEvent.keyDown(input, { key: "f", code: "KeyF" })).toBe(true);
        expect(fireEvent.keyDown(input, { key: "1", code: "Digit1" })).toBe(
            true,
        );
        expect(fullscreen).not.toHaveBeenCalled();
        expect(camera1).not.toHaveBeenCalled();
    });

    it("steps back once per Esc press, not on each repeat of a held Esc", () => {
        render(<View3dShortcuts />);
        const back = handle("view3dBack");
        fireEvent.keyDown(window, { key: "Escape", code: "Escape" });
        fireEvent.keyDown(window, {
            key: "Escape",
            code: "Escape",
            repeat: true,
        });
        fireEvent.keyDown(window, {
            key: "Escape",
            code: "Escape",
            repeat: true,
        });
        expect(back).toHaveBeenCalledTimes(1);
    });

    it("leaves Esc to an open menu, list or dialog", () => {
        render(<View3dShortcuts />);
        const back = handle("view3dBack");
        for (const role of ["menu", "listbox", "dialog"]) {
            document.body.innerHTML = `<div role="${role}" data-state="open"></div>`;
            expect(
                fireEvent.keyDown(window, { key: "Escape", code: "Escape" }),
            ).toBe(true);
        }
        expect(back).not.toHaveBeenCalled();
        document.body.innerHTML = "";
        fireEvent.keyDown(window, { key: "Escape", code: "Escape" });
        expect(back).toHaveBeenCalledTimes(1);
    });

    it.each([
        [{ key: "q", code: "KeyQ", altKey: true }, "firstPage"],
        [{ key: "e", code: "KeyE", altKey: true }, "lastPage"],
        [{ key: "Home", code: "Home" }, "firstPage"],
        [{ key: "End", code: "End" }, "lastPage"],
        [{ key: "Q", code: "KeyQ", shiftKey: true }, "previousBeat"],
        [{ key: "E", code: "KeyE", shiftKey: true }, "nextBeat"],
        [{ key: "q", code: "KeyQ" }, "previousPage"],
        [{ key: "e", code: "KeyE" }, "nextPage"],
        [{ key: " ", code: "Space", shiftKey: true }, "playPage"],
    ])("sends %o to the editor as %s", (init, action) => {
        render(<View3dShortcuts />);
        fireEvent.keyDown(window, init);
        expect(requestPlayback).toHaveBeenCalledWith(action);
    });

    it("steps pages again on a held Q, but plays only once on a held Space", () => {
        render(<View3dShortcuts />);
        fireEvent.keyDown(window, { key: "q", code: "KeyQ" });
        fireEvent.keyDown(window, { key: "q", code: "KeyQ", repeat: true });
        expect(requestPlayback).toHaveBeenCalledTimes(2);
        requestPlayback.mockReset();
        fireEvent.keyDown(window, { key: " ", code: "Space" });
        fireEvent.keyDown(window, { key: " ", code: "Space", repeat: true });
        expect(requestPlayback).toHaveBeenCalledTimes(1);
    });
});

describe("the 3D View's keys in the shortcuts list (#1499)", () => {
    const view3dRows = (overrides = {}) =>
        shortcutGroups((key) => key, overrides, false).find(
            (g) => g.title === "3D View",
        )?.rows ?? [];

    it("lists F, C, D and 1–9 under 3D View", () => {
        const keysOf = (id: ActionId) =>
            view3dRows().find((row) => row.action === id)?.keys;
        expect(keysOf("view3dFullscreen")).toBe("F");
        expect(keysOf("view3dCrowd")).toBe("C");
        expect(keysOf("view3dBackToCameras")).toBe("D");
        for (let n = 1; n <= 9; n++)
            expect(keysOf(`view3dCamera${n}` as ActionId)).toBe(String(n));
        for (const row of view3dRows())
            expect(ACTIONS[row.action!].scope).toBe("view3d");
    });

    it("shows a rebound key", () => {
        expect(
            view3dRows({ view3dCrowd: ["Shift+C"] }).find(
                (row) => row.action === "view3dCrowd",
            )?.keys,
        ).toBe("Shift+C");
    });
});
