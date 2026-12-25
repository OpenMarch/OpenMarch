import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import NewShowDialog from "../NewShowDialog";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type { NewShowEnsembleData, NewShowFieldData } from "../newShowTypes";
import type { FolderProblem } from "@om-electron/database/atomicFile";
import {
    completeNewShow,
    ensureHistoryTriggers,
    NewShowError,
} from "../newShowCompletion";

// The Field step draws the field; these tests are about getting there
vi.mock("../newShow/steps/FieldStep", () => ({
    default: ({
        onChange,
        onEnsembleChange,
    }: {
        onChange: (field: NewShowFieldData) => void;
        onEnsembleChange: (ensemble: NewShowEnsembleData) => void;
    }) => (
        <div data-testid="field-step">
            <button
                onClick={() => {
                    onEnsembleChange({ activity: "Marching Band" });
                    onChange({
                        template:
                            FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                        isCustom: false,
                    });
                }}
            >
                Marching Band
            </button>
        </div>
    ),
}));
// The draft's undo triggers are made in the show's database, which these tests don't open
vi.mock("../newShowCompletion", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../newShowCompletion")>()),
    ensureHistoryTriggers: vi.fn(async () => undefined),
    completeNewShow: vi.fn(async () => undefined),
}));

const Providers = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider
        client={
            new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
    >
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            {children}
        </TolgeeProvider>
    </QueryClientProvider>
);

const electron = {
    createNewShowDraft: vi.fn(async () => ({ path: "/shows/draft.dots" })),
    discardNewShowDraft: vi.fn(async () => undefined),
    databaseGetPath: vi.fn(async () => ""),
    getDefaultDocumentsPath: vi.fn(async () => "/shows"),
    fileExists: vi.fn(async () => false),
    getNewShowFolderProblem: vi.fn(
        async (_folder: string): Promise<FolderProblem | null> => null,
    ),
    showSaveDialog: vi.fn(async () => ({
        canceled: false,
        filePath: "/other/Fall Show.dots",
    })),
    databaseIsReady: vi.fn(async () => true),
    getAudioFilesDetails: vi.fn(async () => []),
    choosePreviousDotsFile: vi.fn(async () => null),
    chooseDrillFile: vi.fn(async () => null),
};

const heading = (name: string) =>
    screen.findByRole("heading", { name, level: 2 });
/** The step's own title (the dialog's title is a heading too) */
const stepTitle = () =>
    screen
        .getAllByRole("heading", { level: 2 })
        .map((h) => h.textContent)
        .filter((text) => text !== "New show")
        .join();

describe("New show dialog keys", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    beforeEach(() => {
        vi.clearAllMocks();
        electron.getNewShowFolderProblem.mockReset().mockResolvedValue(null);
        (window as unknown as { electron: unknown }).electron = electron;
    });
    afterEach(cleanup);

    it("goes from the Start step to the field with the keyboard alone", async () => {
        const user = userEvent.setup();
        render(
            <NewShowDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />,
            { wrapper: Providers },
        );

        // The dialog opens on the first card; Enter chooses a blank show and goes on
        const blank = await screen.findByRole("radio", {
            name: /Start blank show/,
        });
        await waitFor(() => expect(blank).toHaveFocus());
        await user.keyboard("{Enter}");
        await heading("Project details");

        // The name field has focus; Enter with no name says why instead of going on
        const name = screen.getByPlaceholderText("Show name");
        await waitFor(() => expect(name).toHaveFocus());
        await user.keyboard("{Enter}");
        expect(
            await screen.findByRole("tooltip", { name: "Name the show first" }),
        ).toBeTruthy();
        expect(stepTitle()).toBe("Project details");
        // ...and the field keeps focus, to type the name
        expect(name).toHaveFocus();
        // Next lights up, and a screen reader hears the reason too
        const next = screen.getByRole("button", { name: "Next", exact: true });
        expect(next.classList.contains("ring-accent/50")).toBe(true);
        expect(screen.getByRole("status")).toHaveTextContent(
            "Name the show first",
        );

        await user.keyboard("Fall Show");
        await waitFor(() =>
            expect(
                screen.getByRole("button", { name: "Next", exact: true }),
            ).not.toHaveAttribute("aria-disabled"),
        );
        await user.keyboard("{Enter}");
        await heading("Activity and field");
        expect(electron.createNewShowDraft).toHaveBeenCalledTimes(1);
        // The draft gets its undo history before a step can write to it (a MusicXML import)
        expect(ensureHistoryTriggers).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId("field-step")).toBeTruthy();
        // Focus came along to the new step's title, so Enter goes on from here too
        expect(
            screen.getByRole("heading", { name: "Activity and field" }),
        ).toHaveFocus();
    });

    it("keeps focus in the name field when the show's file can't be made", async () => {
        electron.createNewShowDraft.mockRejectedValueOnce(
            new Error("disk full"),
        );
        const user = userEvent.setup();
        render(
            <NewShowDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />,
            { wrapper: Providers },
        );
        const blank = await screen.findByRole("radio", {
            name: /Start blank show/,
        });
        await waitFor(() => expect(blank).toHaveFocus());
        await user.keyboard("{Enter}");
        await heading("Project details");
        const name = screen.getByPlaceholderText("Show name");
        await waitFor(() => expect(name).toHaveFocus());
        await user.keyboard("Fall Show");
        await waitFor(() =>
            expect(
                screen.getByRole("button", { name: "Next", exact: true }),
            ).not.toHaveAttribute("aria-disabled"),
        );
        await user.keyboard("{Enter}");
        await waitFor(() =>
            expect(electron.createNewShowDraft).toHaveBeenCalledTimes(1),
        );
        await waitFor(() => expect(name).toHaveFocus());
        expect(stepTitle()).toBe("Project details");
        // ...so Enter tries again
        await user.keyboard("{Enter}");
        await heading("Activity and field");
    });

    /** Start setup → Project details with a name, ready for Next */
    const toNamedProject = async (user: ReturnType<typeof userEvent.setup>) => {
        const blank = await screen.findByRole("radio", {
            name: /Start blank show/,
        });
        await waitFor(() => expect(blank).toHaveFocus());
        await user.keyboard("{Enter}");
        await heading("Project details");
        await waitFor(() =>
            expect(screen.getByPlaceholderText("Show name")).toHaveFocus(),
        );
        await user.keyboard("Fall Show");
        await waitFor(() =>
            expect(
                screen.getByRole("button", { name: "Next", exact: true }),
            ).not.toHaveAttribute("aria-disabled"),
        );
    };

    it("throws the draft away when its undo history can't be made", async () => {
        vi.mocked(ensureHistoryTriggers).mockRejectedValueOnce(
            new Error("database is locked"),
        );
        const user = userEvent.setup();
        render(
            <NewShowDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />,
            { wrapper: Providers },
        );
        await toNamedProject(user);
        await user.keyboard("{Enter}");
        await waitFor(() =>
            expect(electron.discardNewShowDraft).toHaveBeenCalledTimes(1),
        );
        expect(stepTitle()).toBe("Project details");
        // Next tries again with a new draft
        await user.keyboard("{Enter}");
        await heading("Activity and field");
        expect(electron.createNewShowDraft).toHaveBeenCalledTimes(2);
    });

    it("says in the dialog why the show couldn't be saved, until it has another name", async () => {
        const blocked = "Windows blocked OpenMarch from saving in /shows.";
        vi.mocked(completeNewShow).mockRejectedValueOnce(
            new NewShowError(blocked),
        );
        vi.spyOn(console, "error").mockImplementation(() => {});
        const user = userEvent.setup();
        const onCreated = vi.fn();
        render(
            <NewShowDialog open onOpenChange={vi.fn()} onCreated={onCreated} />,
            { wrapper: Providers },
        );
        const press = async (name: string) =>
            user.click(
                await screen.findByRole("button", { name, exact: true }),
            );
        await toNamedProject(user);
        await press("Next");
        await heading("Activity and field");
        await press("Marching Band");
        await press("Next");
        await heading("Performers");
        await press("Skip");
        await heading("Front ensemble");
        await press("Next");
        await heading("Audio");
        await press("Skip");
        await heading("Tempo data");
        await press("Create show");

        const dialog = screen.getByRole("dialog");
        expect(await within(dialog).findByRole("alert")).toHaveTextContent(
            blocked,
        );
        expect(onCreated).not.toHaveBeenCalled();

        // Still there at the step where the folder is chosen
        for (let i = 0; i < 5; i++) await press("Back");
        await heading("Project details");
        expect(within(dialog).getByRole("alert")).toHaveTextContent(blocked);
        await user.type(screen.getByPlaceholderText("Show name"), " 2");
        await waitFor(() =>
            expect(within(dialog).queryByRole("alert")).toBeNull(),
        );
    });

    /** Start setup → Project details, where /shows can't be saved in */
    const toBlockedProject = async (
        user: ReturnType<typeof userEvent.setup>,
    ) => {
        electron.getNewShowFolderProblem.mockImplementation(async (folder) =>
            folder === "/shows" ? "blockedByWindows" : null,
        );
        render(
            <NewShowDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />,
            { wrapper: Providers },
        );
        await user.click(
            await screen.findByRole("radio", { name: /Start blank show/ }),
        );
        await user.click(
            screen.getByRole("button", { name: "Next", exact: true }),
        );
        await heading("Project details");
        expect(await screen.findByRole("alert")).toHaveTextContent(
            "Windows is blocking OpenMarch from saving in /shows.",
        );
    };
    const next = () =>
        screen.getByRole("button", { name: "Next", exact: true });

    it("says a folder can't be saved in as soon as it's chosen, and goes on with another", async () => {
        const user = userEvent.setup();
        await toBlockedProject(user);
        await user.type(screen.getByPlaceholderText("Show name"), "Fall Show");
        expect(next()).toHaveAccessibleDescription(
            "Choose another folder first",
        );
        await user.click(next());
        expect(stepTitle()).toBe("Project details");
        expect(electron.createNewShowDraft).not.toHaveBeenCalled();
        // Typing the name doesn't try the folder again for each letter
        expect(electron.getNewShowFolderProblem).toHaveBeenCalledTimes(1);

        await user.click(screen.getByRole("button", { name: "Browse" }));
        await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
        await user.click(next());
        await heading("Activity and field");
    });

    it("tries the folder again when the window gets focus", async () => {
        const user = userEvent.setup();
        await toBlockedProject(user);
        await user.type(screen.getByPlaceholderText("Show name"), "Fall Show");
        // Allowed in Windows Security, then back to OpenMarch
        electron.getNewShowFolderProblem.mockResolvedValue(null);
        fireEvent.focus(window);
        await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
        await user.click(next());
        await heading("Activity and field");
    });

    it("doesn't go on when the folder got blocked since it was chosen", async () => {
        const user = userEvent.setup();
        render(
            <NewShowDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />,
            { wrapper: Providers },
        );
        await toNamedProject(user);
        electron.getNewShowFolderProblem.mockResolvedValue("folderNotWritable");
        await user.click(next());
        expect(await screen.findByRole("alert")).toHaveTextContent(
            "You don't have permission to save in /shows.",
        );
        expect(stepTitle()).toBe("Project details");
        expect(electron.createNewShowDraft).not.toHaveBeenCalled();
    });

    it("doesn't go on for a folder that was changed while it was checked", async () => {
        const user = userEvent.setup();
        render(
            <NewShowDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />,
            { wrapper: Providers },
        );
        await toNamedProject(user);
        let answer = (_problem: FolderProblem | null) => {};
        electron.getNewShowFolderProblem.mockImplementation((folder) =>
            folder === "/shows"
                ? new Promise((resolve) => (answer = resolve))
                : Promise.resolve("folderNotWritable"),
        );
        await user.click(next());
        await user.click(screen.getByRole("button", { name: "Browse" }));
        expect(await screen.findByRole("alert")).toHaveTextContent(
            "You don't have permission to save in /other.",
        );
        await act(async () => answer(null));
        expect(stepTitle()).toBe("Project details");
        expect(electron.createNewShowDraft).not.toHaveBeenCalled();
    });

    it.each([
        ["a problem", "folderNotWritable", "Project details"],
        ["no problem", null, "Activity and field"],
    ] as const)(
        "goes by the newer answer when the window gets focus during Next's check (%s)",
        async (_name, newer, step) => {
            const user = userEvent.setup();
            render(
                <NewShowDialog
                    open
                    onOpenChange={vi.fn()}
                    onCreated={vi.fn()}
                />,
                { wrapper: Providers },
            );
            await toNamedProject(user);
            const answers: ((problem: FolderProblem | null) => void)[] = [];
            electron.getNewShowFolderProblem.mockImplementation(
                () => new Promise((resolve) => answers.push(resolve)),
            );
            await user.click(next());
            fireEvent.focus(window);
            expect(answers).toHaveLength(2);

            await act(async () => answers[1](newer));
            // The older check says the opposite
            await act(async () =>
                answers[0](newer ? null : "folderNotWritable"),
            );
            await heading(step);
            expect(screen.queryAllByRole("alert")).toHaveLength(newer ? 1 : 0);
            expect(electron.createNewShowDraft).toHaveBeenCalledTimes(
                newer ? 0 : 1,
            );
        },
    );

    it("makes no draft when the dialog closes while the folder is checked", async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();
        render(
            <NewShowDialog
                open
                onOpenChange={onOpenChange}
                onCreated={vi.fn()}
            />,
            { wrapper: Providers },
        );
        await toNamedProject(user);
        let answer = (_problem: FolderProblem | null) => {};
        electron.getNewShowFolderProblem.mockImplementation(
            () => new Promise((resolve) => (answer = resolve)),
        );
        await user.click(next());
        await user.keyboard("{Escape}");
        await user.click(
            await screen.findByRole("button", { name: "Discard" }),
        );
        await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

        await act(async () => answer(null));
        expect(electron.createNewShowDraft).not.toHaveBeenCalled();
    });

    it("says a folder problem from creating the show only once at Project details", async () => {
        vi.mocked(completeNewShow).mockRejectedValueOnce(
            new NewShowError("Windows blocked OpenMarch.", true),
        );
        vi.spyOn(console, "error").mockImplementation(() => {});
        const user = userEvent.setup();
        render(
            <NewShowDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />,
            { wrapper: Providers },
        );
        const press = async (name: string) =>
            user.click(
                await screen.findByRole("button", { name, exact: true }),
            );
        await toNamedProject(user);
        await press("Next");
        await heading("Activity and field");
        await press("Marching Band");
        for (const [button, step] of [
            ["Next", "Performers"],
            ["Skip", "Front ensemble"],
            ["Next", "Audio"],
            ["Skip", "Tempo data"],
        ]) {
            await press(button);
            await heading(step);
        }
        electron.getNewShowFolderProblem.mockResolvedValue("blockedByWindows");
        await press("Create show");
        await screen.findByRole("alert");
        for (let i = 0; i < 5; i++) await press("Back");
        await heading("Project details");
        await waitFor(() =>
            expect(screen.getByRole("alert")).toHaveTextContent(
                "Windows is blocking OpenMarch from saving in /shows.",
            ),
        );

        // Allowed: the way forward doesn't bring the old message back
        electron.getNewShowFolderProblem.mockResolvedValue(null);
        fireEvent.focus(window);
        await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
        await press("Next");
        await heading("Activity and field");
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("throws the draft away when the dialog closes while it's being made", async () => {
        let finishTriggers = () => {};
        vi.mocked(ensureHistoryTriggers).mockImplementationOnce(
            () =>
                new Promise<void>((resolve) => {
                    finishTriggers = resolve;
                }),
        );
        const user = userEvent.setup();
        const onOpenChange = vi.fn();
        render(
            <NewShowDialog
                open
                onOpenChange={onOpenChange}
                onCreated={vi.fn()}
            />,
            { wrapper: Providers },
        );
        await toNamedProject(user);
        await user.keyboard("{Enter}");
        await waitFor(() => expect(ensureHistoryTriggers).toHaveBeenCalled());

        await user.keyboard("{Escape}");
        await user.click(
            await screen.findByRole("button", { name: "Discard" }),
        );
        await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
        // Nothing to discard yet: the draft's path wasn't known when it closed
        expect(electron.discardNewShowDraft).not.toHaveBeenCalled();

        await act(async () => finishTriggers());
        await waitFor(() =>
            expect(electron.discardNewShowDraft).toHaveBeenCalledTimes(1),
        );
    });

    it("a held Enter (key repeats) doesn't go on, on a card or in a field", async () => {
        const user = userEvent.setup();
        render(
            <NewShowDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />,
            { wrapper: Providers },
        );
        const blank = await screen.findByRole("radio", {
            name: /Start blank show/,
        });
        await waitFor(() => expect(blank).toHaveFocus());
        // A repeat on the card: nothing chosen, still on Start
        fireEvent.keyDown(blank, { key: "Enter", repeat: true });
        await act(async () => {});
        expect(stepTitle()).toBe("Start setup");
        expect(blank).toHaveAttribute("aria-checked", "false");

        await user.keyboard("{Enter}");
        await heading("Project details");
        const name = screen.getByPlaceholderText("Show name");
        await waitFor(() => expect(name).toHaveFocus());
        await user.keyboard("Fall Show");
        await waitFor(() =>
            expect(
                screen.getByRole("button", { name: "Next", exact: true }),
            ).not.toHaveAttribute("aria-disabled"),
        );
        // A repeat in a field that could go on: it doesn't
        fireEvent.keyDown(name, { key: "Enter", repeat: true });
        await act(async () => {});
        expect(stepTitle()).toBe("Project details");
        expect(electron.createNewShowDraft).not.toHaveBeenCalled();
    });

    it("Escape closes the reason a click opened, not the dialog", async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();
        render(
            <NewShowDialog
                open
                onOpenChange={onOpenChange}
                onCreated={vi.fn()}
            />,
            { wrapper: Providers },
        );
        const next = await screen.findByRole("button", {
            name: "Next",
            exact: true,
        });
        await user.click(next);
        await screen.findByRole("tooltip", {
            name: "Choose how to start first",
        });
        await user.keyboard("{Escape}");
        await waitFor(() =>
            expect(
                screen.queryByRole("tooltip", {
                    name: "Choose how to start first",
                }),
            ).toBeNull(),
        );
        expect(onOpenChange).not.toHaveBeenCalled();
        expect(stepTitle()).toBe("Start setup");
    });

    it("greyed-out Next says why when pressed", async () => {
        const user = userEvent.setup();
        render(
            <NewShowDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />,
            { wrapper: Providers },
        );
        const next = await screen.findByRole("button", {
            name: "Next",
            exact: true,
        });
        expect(next).toHaveAttribute("aria-disabled", "true");
        expect(next).toHaveAccessibleDescription("Choose how to start first");
        await user.click(next);
        expect(
            await screen.findByRole("tooltip", {
                name: "Choose how to start first",
            }),
        ).toBeTruthy();
        expect(stepTitle()).toBe("Start setup");
    });
});
