import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from "@testing-library/react";
import { TolgeeProvider } from "@tolgee/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import ShortcutSettings from "../ShortcutSettings";
import {
    SHORTCUT_OVERRIDES_STORAGE_KEY,
    useShortcutOverridesStore,
} from "@/stores/ShortcutOverridesStore";
import {
    SHORTCUT_TO_RECORD_STORAGE_KEY,
    openShortcutSettingsAt,
} from "@/settings/openSettingsAt";

const Providers = ({ children }: { children: React.ReactNode }) => (
    <TolgeeProvider tolgee={tolgee} fallback="Loading...">
        {children}
    </TolgeeProvider>
);

function rowFor(label: RegExp) {
    return screen.getByText(label).closest("li") as HTMLElement;
}

function search(text: string) {
    fireEvent.change(screen.getByRole("searchbox"), {
        target: { value: text },
    });
}

function press(init: KeyboardEventInit) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", init));
    });
}

describe("ShortcutSettings", () => {
    beforeAll(async () => {
        // jsdom has no layout, so it doesn't implement scrollIntoView.
        Element.prototype.scrollIntoView = () => {};
        await tolgee.run();
    });

    describe("Change shortcut… (#1496)", () => {
        it("opens on the asked row, already recording, and saves the key", () => {
            openShortcutSettingsAt("nextPage");
            render(<ShortcutSettings />, { wrapper: Providers });
            const row = rowFor(/^Next page$/);
            expect(within(row).getByRole("status")).toBeInTheDocument();
            expect(screen.getAllByRole("status")).toHaveLength(1);
            // Taken once: it doesn't start recording again next time
            expect(localStorage.getItem(SHORTCUT_TO_RECORD_STORAGE_KEY)).toBe(
                null,
            );

            press({ key: "j", code: "KeyJ" });
            expect(
                JSON.parse(
                    localStorage.getItem(SHORTCUT_OVERRIDES_STORAGE_KEY)!,
                ),
            ).toEqual({ nextPage: ["E", "J"] });
        });

        it("Escape leaves the row unchanged", () => {
            openShortcutSettingsAt("nextPage");
            render(<ShortcutSettings />, { wrapper: Providers });
            const row = rowFor(/^Next page$/);
            press({ key: "Escape", code: "Escape" });
            expect(within(row).queryByRole("status")).toBeNull();
            expect(within(row).getByText("E")).toBeInTheDocument();
            expect(
                localStorage.getItem(SHORTCUT_OVERRIDES_STORAGE_KEY),
            ).toBeNull();
        });

        it("switches to a row asked for while it's showing, clearing the search", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            search("undo");
            act(() => {
                openShortcutSettingsAt("nextPage");
            });
            expect(screen.getByRole("searchbox")).toHaveValue("");
            const row = rowFor(/^Next page$/);
            expect(within(row).getByRole("status")).toBeInTheDocument();
        });

        it("takes a request another window made, through the storage event", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            const request = JSON.stringify({
                action: "nextPage",
                at: Date.now(),
            });
            localStorage.setItem(SHORTCUT_TO_RECORD_STORAGE_KEY, request);
            act(() => {
                window.dispatchEvent(
                    new StorageEvent("storage", {
                        key: SHORTCUT_TO_RECORD_STORAGE_KEY,
                        newValue: request,
                    }),
                );
            });
            const row = rowFor(/^Next page$/);
            expect(within(row).getByRole("status")).toBeInTheDocument();
        });

        it("ignores an old or unknown request", () => {
            localStorage.setItem(
                SHORTCUT_TO_RECORD_STORAGE_KEY,
                JSON.stringify({ action: "nextPage", at: Date.now() - 60_000 }),
            );
            render(<ShortcutSettings />, { wrapper: Providers });
            expect(screen.queryByRole("status")).toBeNull();
            cleanup();
            localStorage.setItem(
                SHORTCUT_TO_RECORD_STORAGE_KEY,
                JSON.stringify({ action: "notAnAction", at: Date.now() }),
            );
            render(<ShortcutSettings />, { wrapper: Providers });
            expect(screen.queryByRole("status")).toBeNull();
        });
    });

    afterEach(() => {
        cleanup();
        act(() => {
            useShortcutOverridesStore.getState().resetAll();
        });
        localStorage.clear();
    });

    it("records a new binding and saves it", () => {
        render(<ShortcutSettings />, { wrapper: Providers });
        search("next page");
        const row = rowFor(/^Next page$/);
        fireEvent.click(within(row).getByLabelText(/Add shortcut/));
        expect(within(row).getByRole("status")).toBeInTheDocument();

        press({ key: "j", code: "KeyJ" });

        expect(within(row).getByText("J")).toBeInTheDocument();
        expect(
            JSON.parse(localStorage.getItem(SHORTCUT_OVERRIDES_STORAGE_KEY)!),
        ).toEqual({ nextPage: ["E", "J"] });
    });

    it("matches every search word anywhere in the label", () => {
        render(<ShortcutSettings />, { wrapper: Providers });
        search("up nudge ¼");
        expect(
            screen.getByText("Nudge up (¼ step, no snap)"),
        ).toBeInTheDocument();
        expect(screen.queryByText(/Nudge down/)).toBeNull();
    });

    it("says where a cue lane's keys work, and records them apart from the marchers' nudge (#1493)", () => {
        render(<ShortcutSettings />, { wrapper: Providers });
        search("count earlier");
        const row = rowFor(/^Move a count earlier/);
        expect(within(row).getByText("in a cue lane")).toBeInTheDocument();
        expect(within(row).getByLabelText(/Alt|⌥/)).toBeInTheDocument();
        // Alt+Left is also the free nudge's key: no conflict, they work in different places
        fireEvent.click(within(row).getByLabelText(/Add shortcut/));
        press({ key: "ArrowLeft", code: "ArrowLeft", shiftKey: true });
        expect(within(row).queryByRole("alert")).toBeNull();
        expect(useShortcutOverridesStore.getState().overrides).toEqual({
            cueMoveEarlier: ["Alt+ArrowLeft", "Shift+ArrowLeft"],
        });
        // The note is searchable, and Edit music's keys say theirs
        search("editing music");
        expect(rowFor(/^Tap tempo/)).toBeInTheDocument();
    });

    it("cancels recording with Escape", () => {
        render(<ShortcutSettings />, { wrapper: Providers });
        search("next page");
        const row = rowFor(/^Next page$/);
        fireEvent.click(within(row).getByLabelText(/Add shortcut/));
        press({ key: "Escape", code: "Escape" });
        expect(within(row).queryByRole("status")).toBeNull();
        expect(useShortcutOverridesStore.getState().overrides).toEqual({});
    });

    it("refuses a key macOS keeps, says why and keeps recording", () => {
        Object.defineProperty(navigator, "platform", {
            value: "MacIntel",
            configurable: true,
        });
        try {
            render(<ShortcutSettings />, { wrapper: Providers });
            search("next page");
            const row = rowFor(/^Next page$/);
            fireEvent.click(within(row).getByLabelText(/Add shortcut/));

            press({ key: "q", code: "KeyQ", metaKey: true });

            expect(within(row).getByRole("alert")).toHaveTextContent(
                /macOS uses .*Q.* to quit, so it can't be used here/,
            );
            expect(within(row).getByRole("status")).toBeInTheDocument();
            expect(useShortcutOverridesStore.getState().overrides).toEqual({});

            // Still recording: the next key is saved, and the reason goes
            press({ key: "j", code: "KeyJ" });
            expect(within(row).queryByRole("alert")).toBeNull();
            expect(within(row).queryByRole("status")).toBeNull();
            expect(useShortcutOverridesStore.getState().overrides).toEqual({
                nextPage: ["E", "J"],
            });
        } finally {
            delete (navigator as { platform?: string }).platform;
        }
    });

    it("refuses a Win-key shortcut on Windows", () => {
        Object.defineProperty(navigator, "platform", {
            value: "Win32",
            configurable: true,
        });
        try {
            render(<ShortcutSettings />, { wrapper: Providers });
            search("next page");
            const row = rowFor(/^Next page$/);
            fireEvent.click(within(row).getByLabelText(/Add shortcut/));

            press({ key: "e", code: "KeyE", metaKey: true });

            expect(within(row).getByRole("alert")).toHaveTextContent(
                /Windows keeps every shortcut with .*Win.* for itself/,
            );
            expect(within(row).getByRole("status")).toBeInTheDocument();
            expect(useShortcutOverridesStore.getState().overrides).toEqual({});
        } finally {
            delete (navigator as { platform?: string }).platform;
        }
    });

    it("calls the system key Super on Linux", () => {
        Object.defineProperty(navigator, "platform", {
            value: "Linux x86_64",
            configurable: true,
        });
        try {
            render(<ShortcutSettings />, { wrapper: Providers });
            search("next page");
            const row = rowFor(/^Next page$/);
            fireEvent.click(within(row).getByLabelText(/Add shortcut/));

            press({ key: "e", code: "KeyE", metaKey: true });

            const alert = within(row).getByRole("alert");
            expect(alert).toHaveTextContent(
                /Linux keeps every shortcut with .*Super.* for itself/,
            );
            expect(alert).not.toHaveTextContent(/Win/);
        } finally {
            delete (navigator as { platform?: string }).platform;
        }
    });

    it("warns on a conflict and reassigns on request", () => {
        render(<ShortcutSettings />, { wrapper: Providers });
        search("page");
        const row = rowFor(/^Next page$/);
        fireEvent.click(within(row).getByLabelText(/Add shortcut/));
        press({ key: "q", code: "KeyQ" });

        const alert = within(row).getByRole("alert");
        expect(alert).toHaveTextContent(/Previous page/);
        expect(useShortcutOverridesStore.getState().overrides).toEqual({});

        fireEvent.click(
            within(alert).getByRole("button", { name: /Reassign/ }),
        );
        expect(useShortcutOverridesStore.getState().overrides).toEqual({
            nextPage: ["E", "Q"],
            previousPage: [],
        });
    });

    it("removes a binding and resets the row", () => {
        render(<ShortcutSettings />, { wrapper: Providers });
        search("next page");
        const row = rowFor(/^Next page$/);
        fireEvent.click(within(row).getByLabelText("Remove E"));
        expect(within(row).queryByText("E")).toBeNull();

        fireEvent.click(within(row).getByLabelText(/Reset/));
        expect(within(row).getByText("E")).toBeInTheDocument();
        expect(useShortcutOverridesStore.getState().overrides).toEqual({});
    });

    it("shows a default that yields to a key the user gave another action as unset, and says who has it (fork #1491)", () => {
        act(() => {
            useShortcutOverridesStore.setState({
                overrides: { swapMarchers: ["$mod+S"] },
            });
        });
        render(<ShortcutSettings />, { wrapper: Providers });
        search("save now");
        const row = rowFor(/^Save now$/);
        // No key, and nothing to reset: the user never changed Save now
        expect(row.querySelector("kbd")).toBeNull();
        expect(within(row).queryByLabelText(/Reset/)).toBeNull();

        // Asking for the key names the action that holds it, as any taken key does
        fireEvent.click(within(row).getByLabelText(/Add shortcut/));
        press({ key: "s", code: "KeyS", ctrlKey: true });
        const alert = within(row).getByRole("alert");
        expect(alert).toHaveTextContent(/Swap two marchers/);
        fireEvent.click(
            within(alert).getByRole("button", { name: /Reassign/ }),
        );
        // The key leaves Swap, and Save now is back on its default with nothing saved for it
        expect(useShortcutOverridesStore.getState().overrides).toEqual({
            swapMarchers: [],
        });
        expect(row.querySelector("kbd")).not.toBeNull();
        expect(within(row).queryByLabelText(/Reset/)).toBeNull();
    });

    it("shows every group open, with page navigation in Timeline, without any click", () => {
        const { container } = render(<ShortcutSettings />, {
            wrapper: Providers,
        });
        expect(container.querySelector("details")).toBeNull();
        const heading = screen.getByRole("heading", { name: "Timeline" });
        const panel = heading.nextElementSibling as HTMLElement;
        expect(within(panel).getByText(/^Previous page$/)).toBeVisible();
        expect(within(panel).getByText(/^Next page$/)).toBeVisible();
        expect(
            screen.queryByRole("heading", { name: "Navigation" }),
        ).toBeNull();
    });
});
