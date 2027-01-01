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

    it("lists Open and New with their keys, and changes them like any other (fork #1494)", () => {
        render(<ShortcutSettings />, { wrapper: Providers });
        search("new file");
        expect(rowFor(/^New file…$/).textContent).toContain("Ctrl+N");

        search("open file");
        const row = rowFor(/^Open file…$/);
        expect(row.textContent).toContain("Ctrl+O");
        fireEvent.click(within(row).getByLabelText("Remove Ctrl+O"));
        fireEvent.click(within(row).getByLabelText(/Add shortcut/));
        press({ key: "o", code: "KeyO", ctrlKey: true, shiftKey: true });
        expect(row.textContent).toContain("Ctrl+Shift+O");
        expect(useShortcutOverridesStore.getState().overrides).toEqual({
            launchLoadFileDialogue: ["$mod+Shift+O"],
        });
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

    describe("Changed filter, key search and folded rows (#1495)", () => {
        const changed = () =>
            fireEvent.click(screen.getByRole("radio", { name: "Changed" }));
        const recordButton = () =>
            screen.getByRole("button", {
                name: "Find shortcuts by pressing a key",
            });
        /** Key search's live region: what it's waiting for, or the key it lists */
        const keyStatus = () =>
            document.querySelector<HTMLElement>("[data-key-search-status]")!;
        const rowLabels = () =>
            [
                ...document.querySelectorAll<HTMLElement>(
                    "[data-shortcut-row]",
                ),
            ].map((row) => row.dataset.shortcutRow);

        it("Changed lists only the rows the user changed, and says so when there are none", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            changed();
            expect(rowLabels()).toEqual([]);
            expect(
                screen.getByText(/No shortcuts changed yet/),
            ).toBeInTheDocument();

            fireEvent.click(screen.getByRole("radio", { name: "All" }));
            search("next page");
            fireEvent.click(
                within(rowFor(/^Next page$/)).getByLabelText("Remove E"),
            );
            search("");
            changed();
            expect(rowLabels()).toEqual(["nextPage"]);
            expect(screen.queryByText(/No shortcuts changed yet/)).toBeNull();

            // A search within them that finds nothing says whose it searched
            search("undo");
            expect(
                screen.getByText(
                    "None of the shortcuts you changed match your search.",
                ),
            ).toBeInTheDocument();
        });

        it("a pressed key lists every action on it, in any scope, and saves nothing", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            fireEvent.click(recordButton());
            expect(keyStatus()).toHaveTextContent(
                /Press a key, or .* to cancel/,
            );
            expect(recordButton()).toHaveAttribute("aria-pressed", "true");
            expect(screen.queryByRole("searchbox")).toBeNull();

            press({ key: "ArrowUp", code: "ArrowUp" });

            // The marchers' nudge (on the field) and the Edit field mode's line nudge
            expect(rowLabels()).toEqual([
                "moveSelectedMarchersUp",
                "fieldEditNudgeUp",
            ]);
            expect(keyStatus()).toHaveTextContent(/Shortcuts on/);
            expect(recordButton()).toHaveAttribute("aria-pressed", "false");
            expect(useShortcutOverridesStore.getState().overrides).toEqual({});

            // It stopped listening: the next key isn't taken
            press({ key: "ArrowDown", code: "ArrowDown" });
            expect(rowLabels()).toEqual([
                "moveSelectedMarchersUp",
                "fieldEditNudgeUp",
            ]);
        });

        it("a pressed key finds rows inside a folded family", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            fireEvent.click(recordButton());
            press({ key: "ArrowUp", code: "ArrowUp", shiftKey: true });
            expect(rowLabels()).toContain("moveSelectedMarchersUpFine");
        });

        it("says when nothing is on the pressed key", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            fireEvent.click(recordButton());
            press({ key: "F9", code: "F9", altKey: true, shiftKey: true });
            expect(rowLabels()).toEqual([]);
            expect(screen.getByText(/Nothing is bound to/)).toBeInTheDocument();
        });

        it("Escape leaves key search, while waiting and once a key is listed, and goes no further", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            let reached = 0;
            const onDocument = (event: KeyboardEvent) => {
                if (event.key === "Escape") reached++;
            };
            document.addEventListener("keydown", onDocument);
            // Pressed on the page, as a real key is, so it would bubble to the document
            const escape = () =>
                fireEvent.keyDown(document.body, {
                    key: "Escape",
                    code: "Escape",
                });
            try {
                escape();
                expect(reached).toBe(1);

                fireEvent.click(recordButton());
                escape();
                expect(screen.getByRole("searchbox")).toBeInTheDocument();
                expect(keyStatus()).toBeEmptyDOMElement();

                fireEvent.click(recordButton());
                press({ key: "ArrowUp", code: "ArrowUp" });
                escape();
                expect(screen.getByRole("searchbox")).toHaveFocus();
                expect(rowLabels().length).toBeGreaterThan(20);
                expect(reached).toBe(1);
            } finally {
                document.removeEventListener("keydown", onDocument);
            }
        });

        it("the clear button goes back to the text search", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            fireEvent.click(recordButton());
            press({ key: "ArrowUp", code: "ArrowUp" });
            fireEvent.click(
                screen.getByRole("button", { name: "Clear key search" }),
            );
            expect(screen.getByRole("searchbox")).toHaveValue("");
        });

        it("starting key search cancels a row's recording", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            search("next page");
            fireEvent.click(
                within(rowFor(/^Next page$/)).getByLabelText(/Add shortcut/),
            );
            fireEvent.click(recordButton());
            press({ key: "j", code: "KeyJ" });
            expect(useShortcutOverridesStore.getState().overrides).toEqual({});
            expect(keyStatus()).toHaveTextContent(/Shortcuts on/);
        });

        it("folds the nudge sizes and the equipment rows, and opens one on a click", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            const nudges = screen.getByRole("button", {
                name: "More nudge sizes (20)",
            });
            expect(nudges).toHaveAttribute("aria-expanded", "false");
            expect(screen.getByText(/^Nudge up$/)).toBeInTheDocument();
            expect(screen.queryByText("Nudge up (¼ step, no snap)")).toBeNull();
            expect(screen.queryByText("Equipment: Rifle")).toBeNull();
            expect(
                screen.getByRole("button", { name: /^Set equipment \(\d+\)$/ }),
            ).toHaveAttribute("aria-expanded", "false");

            fireEvent.click(nudges);
            expect(nudges).toHaveAttribute("aria-expanded", "true");
            const list = document.getElementById(
                nudges.getAttribute("aria-controls")!,
            )!;
            expect(list.querySelectorAll("[data-shortcut-row]")).toHaveLength(
                20,
            );
            expect(
                within(list).getByText("Nudge up (¼ step, no snap)"),
            ).toBeInTheDocument();

            fireEvent.click(nudges);
            expect(screen.queryByText("Nudge up (¼ step, no snap)")).toBeNull();
        });

        it("a search finds a row inside a folded family", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            search("rifle");
            expect(screen.getByText("Equipment: Rifle")).toBeInTheDocument();
            expect(
                screen.queryByRole("button", { name: /^Set equipment/ }),
            ).toBeNull();
        });

        it("a family's row that gets a key moves outside its group", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            const group = () =>
                screen.getByRole("button", { name: /^Set equipment/ });
            const before = Number(/\d+/.exec(group().textContent!)![0]);
            fireEvent.click(group());
            fireEvent.click(
                within(rowFor(/^Equipment: Rifle$/)).getByLabelText(
                    /Add shortcut/,
                ),
            );
            press({ key: "F9", code: "F9", altKey: true });

            expect(group()).toHaveTextContent(`Set equipment (${before - 1})`);
            const row = rowFor(/^Equipment: Rifle$/);
            expect(row.closest("[data-shortcut-family]")).toBeNull();
            // Still there with the group shut again
            fireEvent.click(group());
            expect(rowFor(/^Equipment: Rifle$/)).toBeInTheDocument();
        });

        it("Change shortcut… on a folded row opens its family", () => {
            openShortcutSettingsAt("equipmentRifle");
            render(<ShortcutSettings />, { wrapper: Providers });
            const row = rowFor(/^Equipment: Rifle$/);
            expect(within(row).getByRole("status")).toBeInTheDocument();
            expect(
                screen.getByRole("button", { name: /^Set equipment/ }),
            ).toHaveAttribute("aria-expanded", "true");
        });

        it("keeps one live region in the page, and says what key search is doing in it", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            const region = keyStatus();
            expect(region).toHaveAttribute("aria-live", "polite");
            expect(region).toBeEmptyDOMElement();

            fireEvent.click(recordButton());
            // The same element, now holding the hint: text that changes in a known region
            expect(keyStatus()).toBe(region);
            expect(region).toHaveTextContent(/Press a key/);
            press({ key: "ArrowUp", code: "ArrowUp" });
            expect(keyStatus()).toBe(region);
            // The key sits inside the sentence, where a translation can move it
            expect(region).toHaveTextContent(/^Shortcuts on .*↑$/);
        });

        it("the record button keeps one name, and says it's waiting with aria-pressed alone", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            const button = recordButton();
            const name = button.getAttribute("aria-label");
            fireEvent.click(button);
            expect(recordButton()).toHaveAttribute("aria-label", name);
            expect(recordButton()).toHaveAttribute("aria-pressed", "true");
            // Pressing it again stops waiting
            fireEvent.click(recordButton());
            expect(recordButton()).toHaveAttribute("aria-pressed", "false");
            expect(screen.getByRole("searchbox")).toBeInTheDocument();
        });

        it("Changed narrows a key search and a text search to the changed rows", () => {
            act(() => {
                useShortcutOverridesStore
                    .getState()
                    .addBinding("equipmentRifle", "ArrowUp");
            });
            render(<ShortcutSettings />, { wrapper: Providers });
            changed();
            expect(rowLabels()).toEqual(["equipmentRifle"]);

            // Key search within them: the nudge is on ↑ too, but wasn't changed
            fireEvent.click(recordButton());
            press({ key: "ArrowUp", code: "ArrowUp" });
            expect(rowLabels()).toEqual(["equipmentRifle"]);

            fireEvent.click(recordButton());
            press({ key: "ArrowDown", code: "ArrowDown" });
            expect(rowLabels()).toEqual([]);
            expect(
                screen.getByText(/None of the shortcuts you changed use/),
            ).toBeInTheDocument();
            // With All, the same key finds its rows
            fireEvent.click(screen.getByRole("radio", { name: "All" }));
            expect(rowLabels()).toContain("moveSelectedMarchersDown");

            // Text search within the changed rows
            fireEvent.click(
                screen.getByRole("button", { name: "Clear key search" }),
            );
            changed();
            search("rifle");
            expect(rowLabels()).toEqual(["equipmentRifle"]);
            search("nudge");
            expect(rowLabels()).toEqual([]);
            expect(
                screen.getByText(
                    "None of the shortcuts you changed match your search.",
                ),
            ).toBeInTheDocument();
        });

        it("a row stops recording when a filter hides it", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            fireEvent.click(
                within(rowFor(/^Next page$/)).getByLabelText(/Add shortcut/),
            );
            expect(screen.getAllByRole("status")).toHaveLength(1);

            changed();
            expect(rowLabels()).toEqual([]);
            // The hidden row takes no key: not a letter, and not Tab
            press({ key: "j", code: "KeyJ" });
            press({ key: "Tab", code: "Tab" });
            expect(useShortcutOverridesStore.getState().overrides).toEqual({});

            fireEvent.click(screen.getByRole("radio", { name: "All" }));
            expect(screen.queryByRole("status")).toBeNull();
        });

        it("a filter change drops a conflict prompt with its row", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            fireEvent.click(
                within(rowFor(/^Next page$/)).getByLabelText(/Add shortcut/),
            );
            press({ key: "q", code: "KeyQ" });
            expect(screen.getByRole("alert")).toBeInTheDocument();
            changed();
            fireEvent.click(screen.getByRole("radio", { name: "All" }));
            expect(screen.queryByRole("alert")).toBeNull();
        });

        it("a row inside a family stops recording when the family is folded", () => {
            render(<ShortcutSettings />, { wrapper: Providers });
            const group = () =>
                screen.getByRole("button", { name: /^Set equipment/ });
            fireEvent.click(group());
            fireEvent.click(
                within(rowFor(/^Equipment: Rifle$/)).getByLabelText(
                    /Add shortcut/,
                ),
            );
            fireEvent.click(group());
            press({ key: "F9", code: "F9", altKey: true });
            expect(useShortcutOverridesStore.getState().overrides).toEqual({});
            fireEvent.click(group());
            expect(screen.queryByRole("status")).toBeNull();
        });

        it("resetting a family's row with its group shut opens the group and keeps the keyboard on the row", () => {
            act(() => {
                useShortcutOverridesStore
                    .getState()
                    .addBinding("equipmentRifle", "Alt+F9");
            });
            render(<ShortcutSettings />, { wrapper: Providers });
            const group = screen.getByRole("button", {
                name: /^Set equipment/,
            });
            expect(group).toHaveAttribute("aria-expanded", "false");
            const reset = within(rowFor(/^Equipment: Rifle$/)).getByLabelText(
                /Reset/,
            );
            reset.focus();
            fireEvent.click(reset);

            expect(useShortcutOverridesStore.getState().overrides).toEqual({});
            expect(group).toHaveAttribute("aria-expanded", "true");
            const row = rowFor(/^Equipment: Rifle$/);
            expect(row.closest("[data-shortcut-family]")).not.toBeNull();
            expect(within(row).getByLabelText(/Add shortcut/)).toHaveFocus();
        });

        it("resetting the last changed row under Changed leaves the keyboard on the search field", () => {
            act(() => {
                useShortcutOverridesStore
                    .getState()
                    .addBinding("nextPage", "J");
            });
            render(<ShortcutSettings />, { wrapper: Providers });
            changed();
            fireEvent.click(
                within(rowFor(/^Next page$/)).getByLabelText(/Reset/),
            );
            expect(rowLabels()).toEqual([]);
            expect(screen.getByRole("searchbox")).toHaveFocus();
        });

        it("Change shortcut… on a family's row that sits outside its group leaves the group shut", () => {
            act(() => {
                useShortcutOverridesStore
                    .getState()
                    .addBinding("equipmentRifle", "Alt+F9");
            });
            openShortcutSettingsAt("equipmentRifle");
            render(<ShortcutSettings />, { wrapper: Providers });
            const row = rowFor(/^Equipment: Rifle$/);
            expect(within(row).getByRole("status")).toBeInTheDocument();
            expect(row.closest("[data-shortcut-family]")).toBeNull();
            expect(
                screen.getByRole("button", { name: /^Set equipment/ }),
            ).toHaveAttribute("aria-expanded", "false");
        });

        it("Escape with a key listed leaves a field elsewhere in Settings its own Escape", () => {
            const outside = document.createElement("input");
            document.body.append(outside);
            let reached = 0;
            const onOutside = (event: KeyboardEvent) => {
                if (event.key === "Escape") reached++;
            };
            outside.addEventListener("keydown", onOutside);
            try {
                render(<ShortcutSettings />, { wrapper: Providers });
                fireEvent.click(recordButton());
                press({ key: "ArrowUp", code: "ArrowUp" });
                fireEvent.keyDown(outside, { key: "Escape", code: "Escape" });
                // The other field got its key, and the key search is still listed
                expect(reached).toBe(1);
                expect(rowLabels()).toHaveLength(2);
            } finally {
                outside.remove();
            }
        });
    });
});
