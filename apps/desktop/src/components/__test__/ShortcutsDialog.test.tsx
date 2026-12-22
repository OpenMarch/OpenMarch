import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from "@testing-library/react";
import { TolgeeProvider } from "@tolgee/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import ShortcutsDialog from "../ShortcutsDialog";
import { useShortcutsDialogStore } from "@/stores/ShortcutsDialogStore";
import { registerActionHandler } from "@/shortcuts/registry";
import {
    SETTINGS_SECTION_STORAGE_KEY,
    SHORTCUT_TO_RECORD_STORAGE_KEY,
} from "@/settings/openSettingsAt";

const offs: Array<() => void> = [];

function renderOpen() {
    const openSettings = vi.fn();
    offs.push(
        registerActionHandler("openSettings", {
            run: openSettings,
            isEnabled: () => true,
        }),
    );
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <ShortcutsDialog />
        </TolgeeProvider>,
    );
    act(() => {
        useShortcutsDialogStore.getState().setOpen(true);
    });
    return openSettings;
}

const rowFor = (label: string) =>
    screen
        .getAllByTestId("shortcuts-dialog-row")
        .find((row) => row.querySelector("dt")?.textContent === label)!;

describe("ShortcutsDialog: changing a shortcut (#1496)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => {
        offs.splice(0).forEach((off) => off());
        act(() => {
            useShortcutsDialogStore.getState().setOpen(false);
        });
        cleanup();
        localStorage.clear();
    });

    it("opens Settings › Shortcuts on the row from its gear, and closes", () => {
        const openSettings = renderOpen();
        fireEvent.click(
            within(rowFor("Next page")).getByRole("button", {
                name: "Change shortcut for Next page",
            }),
        );
        expect(openSettings).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId("shortcuts-dialog")).toBeNull();
        expect(localStorage.getItem(SETTINGS_SECTION_STORAGE_KEY)).toBe(
            "shortcuts",
        );
        expect(
            JSON.parse(localStorage.getItem(SHORTCUT_TO_RECORD_STORAGE_KEY)!),
        ).toMatchObject({ action: "nextPage" });
    });

    it("has Change shortcut… on an action row's right-click menu", async () => {
        const openSettings = renderOpen();
        fireEvent.contextMenu(rowFor("Next page"));
        fireEvent.click(
            await screen.findByRole("menuitem", { name: "Change shortcut…" }),
        );
        expect(openSettings).toHaveBeenCalledTimes(1);
        expect(
            JSON.parse(localStorage.getItem(SHORTCUT_TO_RECORD_STORAGE_KEY)!),
        ).toMatchObject({ action: "nextPage" });
    });

    it("opens with the list focused, not its Settings link", () => {
        renderOpen();
        expect(document.activeElement).not.toBe(
            screen.getByTestId("shortcuts-dialog-settings-link"),
        );
        expect(document.activeElement).toBe(screen.getByRole("dialog"));
    });

    it("gives gesture rows no gear: they aren't actions", () => {
        renderOpen();
        expect(
            within(rowFor("Zoom the timeline")).queryByRole("button"),
        ).toBeNull();
    });

    it("links to Settings › Keyboard shortcuts without recording", () => {
        const openSettings = renderOpen();
        fireEvent.click(screen.getByTestId("shortcuts-dialog-settings-link"));
        expect(openSettings).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem(SETTINGS_SECTION_STORAGE_KEY)).toBe(
            "shortcuts",
        );
        expect(localStorage.getItem(SHORTCUT_TO_RECORD_STORAGE_KEY)).toBeNull();
        expect(screen.queryByTestId("shortcuts-dialog")).toBeNull();
    });
});
