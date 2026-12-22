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
