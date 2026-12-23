/**
 * Export… and Import… in Settings › Keyboard shortcuts (fork #1497, ADR 0024), with the file
 * dialogs answered by a stand-in for main (`window.electron`): what is saved, what the confirm says,
 * and that nothing changes until the person agrees.
 */
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { TolgeeProvider } from "@tolgee/react";
import { toast } from "sonner";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import Toaster from "@/components/ui/Toaster";
import { parseShortcutsFile } from "@/shortcuts/shortcutsFile";
import type {
    ShortcutsOpenResult,
    ShortcutsSaveResult,
} from "@/shortcuts/shortcutsFileProtocol";
import {
    SHORTCUT_OVERRIDES_STORAGE_KEY,
    useShortcutOverridesStore,
} from "@/stores/ShortcutOverridesStore";
import ShortcutSettings from "../ShortcutSettings";

const Providers = ({ children }: { children: React.ReactNode }) => (
    <TolgeeProvider tolgee={tolgee} fallback="Loading...">
        {children}
        <Toaster />
    </TolgeeProvider>
);

function stored() {
    const raw = localStorage.getItem(SHORTCUT_OVERRIDES_STORAGE_KEY);
    return raw === null ? null : JSON.parse(raw);
}

describe("ShortcutsFileActions", () => {
    const original = window.electron;
    let saveShortcutsFile: ReturnType<
        typeof vi.fn<(text: string) => Promise<ShortcutsSaveResult>>
    >;
    let openShortcutsFile: ReturnType<
        typeof vi.fn<() => Promise<ShortcutsOpenResult>>
    >;

    beforeAll(async () => {
        Element.prototype.scrollIntoView = () => {};
        await tolgee.run();
    });

    beforeEach(() => {
        localStorage.clear();
        useShortcutOverridesStore.setState({ overrides: {} });
        saveShortcutsFile = vi.fn(async () => ({
            status: "saved" as const,
            name: "openmarch-shortcuts.json",
        }));
        openShortcutsFile = vi.fn(async () => ({
            status: "cancelled" as const,
        }));
        window.electron = {
            ...original,
            saveShortcutsFile,
            openShortcutsFile,
        } as typeof window.electron;
    });

    afterEach(() => {
        act(() => {
            toast.dismiss();
        });
        cleanup();
        window.electron = original;
    });

    const opens = (text: string, name = "from-school.json") =>
        openShortcutsFile.mockResolvedValue({ status: "opened", name, text });

    it("says why an export failed in plain words, not a system code", async () => {
        saveShortcutsFile.mockResolvedValue({
            status: "failed",
            reason: "EACCES",
        });
        render(<ShortcutSettings />, { wrapper: Providers });

        fireEvent.click(screen.getByRole("button", { name: "Export…" }));

        expect(
            await screen.findByText("Couldn't export the shortcuts"),
        ).toBeInTheDocument();
        expect(
            screen.getByText(
                "OpenMarch doesn't have permission to use that location. Choose another folder.",
            ),
        ).toBeInTheDocument();
        expect(screen.queryByText("EACCES")).not.toBeInTheDocument();
    });

    it("gives a generic sentence for an import failure it has no words for", async () => {
        openShortcutsFile.mockResolvedValue({
            status: "failed",
            reason: "E_OTHER",
        });
        render(<ShortcutSettings />, { wrapper: Providers });

        fireEvent.click(screen.getByRole("button", { name: "Import…" }));

        expect(
            await screen.findByText(
                "Something went wrong with the file. Try again, or choose another location.",
            ),
        ).toBeInTheDocument();
        expect(screen.queryByText("E_OTHER")).not.toBeInTheDocument();
    });

    it("exports the changed shortcuts, which read back as the same set", async () => {
        act(() => {
            useShortcutOverridesStore
                .getState()
                .replaceAll({ nextPage: ["K"], performUndo: ["$mod+Alt+Z"] });
        });
        render(<ShortcutSettings />, { wrapper: Providers });

        fireEvent.click(screen.getByRole("button", { name: "Export…" }));

        expect(
            await screen.findByText(
                "Shortcuts exported to “openmarch-shortcuts.json”",
            ),
        ).toBeInTheDocument();
        const text = saveShortcutsFile.mock.calls[0][0];
        const parsed = parseShortcutsFile(text, "linux");
        expect(parsed.ok && parsed.imported.overrides).toEqual({
            nextPage: ["K"],
            performUndo: ["$mod+Alt+Z"],
        });
    });

    it("says what an import will do, maps a renamed command, skips an unknown one, and replaces only after Import", async () => {
        act(() => {
            useShortcutOverridesStore.getState().replaceAll({
                lastPage: ["J"],
                performUndo: ["$mod+Alt+Z"],
                performRedo: ["$mod+Alt+Y"],
            });
        });
        opens(
            JSON.stringify({
                version: 1,
                overrides: {
                    nextPage: ["K"],
                    togglePreviousPagePaths: ["Shift+N"],
                    commandFromTheFuture: ["L"],
                },
            }),
        );
        render(<ShortcutSettings />, { wrapper: Providers });

        fireEvent.click(screen.getByRole("button", { name: "Import…" }));

        const dialog = await screen.findByRole("alertdialog");
        expect(dialog).toHaveTextContent("Import 2 shortcuts?");
        expect(dialog).toHaveTextContent(
            "This replaces the 3 shortcuts you have changed.",
        );
        expect(dialog).toHaveTextContent(
            "1 command in the file isn't in this version of OpenMarch, so its keys will be skipped.",
        );
        // Nothing changes before the person agrees
        expect(Object.keys(stored())).toHaveLength(3);

        fireEvent.click(screen.getByRole("button", { name: "Import" }));

        await waitFor(() =>
            expect(stored()).toEqual({
                nextPage: ["K"],
                toggleStartFlagPositions: ["Shift+N"],
            }),
        );
        expect(
            await screen.findByText("Imported 2 shortcuts"),
        ).toBeInTheDocument();
    });

    it("leaves the shortcuts alone when the import is cancelled", async () => {
        act(() => {
            useShortcutOverridesStore
                .getState()
                .replaceAll({ lastPage: ["J"] });
        });
        opens(JSON.stringify({ version: 1, overrides: { nextPage: ["K"] } }));
        render(<ShortcutSettings />, { wrapper: Providers });

        fireEvent.click(screen.getByRole("button", { name: "Import…" }));
        await screen.findByRole("alertdialog");
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

        await waitFor(() =>
            expect(screen.queryByRole("alertdialog")).toBeNull(),
        );
        expect(stored()).toEqual({ lastPage: ["J"] });
    });

    it("an empty file resets every shortcut, after the same confirm", async () => {
        act(() => {
            useShortcutOverridesStore
                .getState()
                .replaceAll({ lastPage: ["J"] });
        });
        opens(JSON.stringify({ version: 1, overrides: {} }));
        render(<ShortcutSettings />, { wrapper: Providers });

        fireEvent.click(screen.getByRole("button", { name: "Import…" }));
        const dialog = await screen.findByRole("alertdialog");
        expect(dialog).toHaveTextContent("Reset all shortcuts?");
        expect(dialog).toHaveTextContent(
            "The file has no changed shortcuts, so the 1 shortcut you have changed goes back to its default.",
        );
        fireEvent.click(screen.getByRole("button", { name: "Reset" }));

        await waitFor(() => expect(stored()).toEqual({}));
        expect(
            await screen.findByText("Shortcuts reset to their defaults"),
        ).toBeInTheDocument();
    });

    it("a file whose every entry is skipped says so, and resets only after Reset", async () => {
        act(() => {
            useShortcutOverridesStore
                .getState()
                .replaceAll({ lastPage: ["J"], performRedo: ["$mod+Alt+Y"] });
        });
        opens(
            JSON.stringify({
                version: 1,
                overrides: {
                    goneCommand: ["K"],
                    otherGone: ["J"],
                    nextPage: ["E"],
                },
            }),
        );
        render(<ShortcutSettings />, { wrapper: Providers });

        fireEvent.click(screen.getByRole("button", { name: "Import…" }));
        const dialog = await screen.findByRole("alertdialog");
        expect(dialog).toHaveTextContent("Reset all shortcuts?");
        expect(dialog).toHaveTextContent(
            "Nothing in the file changes a shortcut here, so importing it puts the 2 shortcuts you have changed back to their defaults.",
        );
        expect(dialog).toHaveTextContent(
            "2 commands in the file aren't in this version of OpenMarch, so their keys will be skipped.",
        );
        expect(dialog).not.toHaveTextContent(
            "The file has no changed shortcuts",
        );
        expect(Object.keys(stored())).toHaveLength(2);

        fireEvent.click(screen.getByRole("button", { name: "Reset" }));
        await waitFor(() => expect(stored()).toEqual({}));
    });

    it.each([
        ["an empty file when nothing is changed", {}, {}],
        [
            "a file with only unknown commands when nothing is changed",
            {},
            { gone: ["K"] },
        ],
        [
            "a file with the shortcuts already in use",
            { nextPage: ["K"] },
            { nextPage: ["k"] },
        ],
    ])(
        "%s: says nothing would change, with no question",
        async (_, current, inFile) => {
            act(() => {
                useShortcutOverridesStore.getState().replaceAll(current);
            });
            opens(JSON.stringify({ version: 1, overrides: inFile }));
            render(<ShortcutSettings />, { wrapper: Providers });

            fireEvent.click(screen.getByRole("button", { name: "Import…" }));

            expect(
                await screen.findByText(
                    "Importing “from-school.json” wouldn't change any shortcuts, so nothing was changed.",
                ),
            ).toBeInTheDocument();
            expect(screen.queryByRole("alertdialog")).toBeNull();
        },
    );

    it("reports the same count it asked about", async () => {
        opens(
            JSON.stringify({
                version: 1,
                overrides: {
                    nextPage: ["K"],
                    lastPage: [],
                    performUndo: ["$mod+Alt+Z"],
                    togglePreviousPagePaths: ["Shift+N"],
                    gone: ["L"],
                },
            }),
        );
        render(<ShortcutSettings />, { wrapper: Providers });

        fireEvent.click(screen.getByRole("button", { name: "Import…" }));
        const dialog = await screen.findByRole("alertdialog");
        const asked = /Import (\d+) shortcuts\?/.exec(dialog.textContent ?? "");
        expect(asked?.[1]).toBe("4");
        fireEvent.click(screen.getByRole("button", { name: "Import" }));
        expect(
            await screen.findByText(`Imported ${asked?.[1]} shortcuts`),
        ).toBeInTheDocument();
    });

    it("an import reaches another window through storage", async () => {
        act(() => {
            useShortcutOverridesStore
                .getState()
                .replaceAll({ nextPage: ["K"] });
        });
        const written = localStorage.getItem(SHORTCUT_OVERRIDES_STORAGE_KEY);
        // Another window still has the old set until the browser tells it about the write
        act(() => {
            useShortcutOverridesStore.setState({ overrides: {} });
            window.dispatchEvent(
                new StorageEvent("storage", {
                    key: SHORTCUT_OVERRIDES_STORAGE_KEY,
                    newValue: written,
                }),
            );
        });
        expect(useShortcutOverridesStore.getState().overrides).toEqual({
            nextPage: ["K"],
        });
    });

    it.each([
        [
            "a newer version's file",
            JSON.stringify({ version: 2, overrides: {} }),
            "“from-school.json” was exported from a newer version of OpenMarch. Update OpenMarch to import it. Nothing was changed.",
        ],
        [
            "a file that isn't JSON",
            "{ not json",
            "“from-school.json” isn't an OpenMarch shortcuts file. Nothing was changed.",
        ],
        [
            "JSON of the wrong shape",
            JSON.stringify({ version: 1, overrides: { nextPage: "K" } }),
            "“from-school.json” isn't an OpenMarch shortcuts file. Nothing was changed.",
        ],
    ])(
        "refuses %s with a message and changes nothing",
        async (_, text, message) => {
            act(() => {
                useShortcutOverridesStore
                    .getState()
                    .replaceAll({ lastPage: ["J"] });
            });
            opens(text);
            render(<ShortcutSettings />, { wrapper: Providers });

            fireEvent.click(screen.getByRole("button", { name: "Import…" }));

            expect(await screen.findByText(message)).toBeInTheDocument();
            expect(screen.queryByRole("alertdialog")).toBeNull();
            expect(stored()).toEqual({ lastPage: ["J"] });
        },
    );
});
