import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import { useTempoModeStore } from "@/tempo/tempoModeStore";
import ShortcutDispatcher from "../ShortcutDispatcher";
import { ShowFileActionHandlers } from "../ActionHandlers";

/** jsdom isn't a Mac, so $mod is Ctrl here */
const ctrl = (key: string) => ({
    key: key.toLowerCase(),
    code: `Key${key}`,
    ctrlKey: true,
});

function mount() {
    const databaseLoad = vi.fn().mockResolvedValue(200);
    const databaseIsReady = vi.fn().mockResolvedValue(false);
    Object.assign(window, { electron: { databaseLoad, databaseIsReady } });
    render(
        <>
            <ShortcutDispatcher />
            <ShowFileActionHandlers />
        </>,
    );
    return { databaseLoad, databaseIsReady };
}

afterEach(() => {
    useShortcutOverridesStore.setState({ overrides: {} });
    useTempoModeStore.setState({ on: false });
    document.body.innerHTML = "";
    document.body.style.pointerEvents = "";
});

describe("Open and New are registry keys in the editor window (fork #1494)", () => {
    it("runs Open once for Cmd/Ctrl+O, and keeps the browser from seeing it", () => {
        const { databaseLoad } = mount();
        const notCancelled = fireEvent.keyDown(window, ctrl("O"));
        expect(databaseLoad).toHaveBeenCalledTimes(1);
        expect(notCancelled).toBe(false);
    });

    it("runs New once for Cmd/Ctrl+N", async () => {
        const { databaseIsReady } = mount();
        const opened = vi.fn();
        window.addEventListener("open-new-show-dialog", opened);
        fireEvent.keyDown(window, ctrl("N"));
        expect(databaseIsReady).toHaveBeenCalledTimes(1);
        await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
        window.removeEventListener("open-new-show-dialog", opened);
    });

    it("runs Open and New once while their keys are held", () => {
        const { databaseLoad, databaseIsReady } = mount();
        for (const key of ["O", "N"]) {
            fireEvent.keyDown(window, ctrl(key));
            for (let i = 0; i < 3; i++)
                fireEvent.keyDown(window, { ...ctrl(key), repeat: true });
            fireEvent.keyUp(window, ctrl(key));
        }
        expect(databaseLoad).toHaveBeenCalledTimes(1);
        expect(databaseIsReady).toHaveBeenCalledTimes(1);
    });

    it("works in a text field and over a dialog, as the menu item's key did", () => {
        const { databaseLoad } = mount();
        const field = document.createElement("input");
        document.body.append(field);
        field.focus();
        fireEvent.keyDown(field, ctrl("O"));
        expect(databaseLoad).toHaveBeenCalledTimes(1);

        field.blur();
        const dialog = document.createElement("div");
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("data-state", "open");
        document.body.append(dialog);
        document.body.style.pointerEvents = "none";
        fireEvent.keyDown(window, ctrl("O"));
        expect(databaseLoad).toHaveBeenCalledTimes(2);
    });

    it("leaves a text field and a dialog alone when Open's key can type text", () => {
        const { databaseLoad, databaseIsReady } = mount();
        act(() => {
            useShortcutOverridesStore.setState({
                overrides: {
                    launchLoadFileDialogue: ["O"],
                    // Ctrl+Alt is AltGr on Windows, which types characters
                    launchNewFileDialogue: ["$mod+Alt+N"],
                },
            });
        });
        const field = document.createElement("input");
        document.body.append(field);
        field.focus();
        fireEvent.keyDown(field, { key: "o", code: "KeyO" });
        fireEvent.keyDown(field, { ...ctrl("N"), altKey: true });
        expect(databaseLoad).not.toHaveBeenCalled();
        expect(databaseIsReady).not.toHaveBeenCalled();

        field.blur();
        const dialog = document.createElement("div");
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("data-state", "open");
        document.body.append(dialog);
        document.body.style.pointerEvents = "none";
        fireEvent.keyDown(window, { key: "o", code: "KeyO" });
        expect(databaseLoad).not.toHaveBeenCalled();

        // Outside both, the letter is Open's
        dialog.remove();
        document.body.style.pointerEvents = "";
        fireEvent.keyDown(window, { key: "o", code: "KeyO" });
        expect(databaseLoad).toHaveBeenCalledTimes(1);
    });

    it("works while editing music, as the File menu always did", () => {
        const { databaseLoad } = mount();
        act(() => {
            useTempoModeStore.setState({ on: true });
        });
        fireEvent.keyDown(window, ctrl("O"));
        expect(databaseLoad).toHaveBeenCalledTimes(1);
    });

    it("follows a rebinding, and leaves a yielded key to the action that holds it", () => {
        const { databaseLoad } = mount();
        // Open moves to Ctrl+Shift+O
        act(() => {
            const store = useShortcutOverridesStore.getState();
            store.addBinding("launchLoadFileDialogue", "$mod+Shift+O");
            store.removeBinding("launchLoadFileDialogue", "$mod+O");
        });
        fireEvent.keyDown(window, ctrl("O"));
        expect(databaseLoad).not.toHaveBeenCalled();
        fireEvent.keyDown(window, { ...ctrl("O"), shiftKey: true });
        expect(databaseLoad).toHaveBeenCalledTimes(1);

        // A saved override that already holds Ctrl+O keeps it: Open has no key then
        act(() => {
            useShortcutOverridesStore.setState({
                overrides: { toggleLoop: ["$mod+O"] },
            });
        });
        fireEvent.keyDown(window, ctrl("O"));
        expect(databaseLoad).toHaveBeenCalledTimes(1);
    });
});
