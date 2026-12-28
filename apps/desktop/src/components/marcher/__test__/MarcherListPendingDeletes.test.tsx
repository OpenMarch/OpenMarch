import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { harnessQueryClient, setUpFeature } from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { deleteMarchers, getMarchers } from "@/db-functions";
import { withTimelineWriteLock } from "@/db-functions/history";
import { deleteMarchersMutationOptions } from "@/hooks/queries";
import { showClosed, showOpened } from "@/agents/openShow";
import SidebarModal from "@/components/sidebar/SidebarModal";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { usePendingMarcherDeletionsStore } from "@/stores/PendingMarcherDeletionsStore";
import { MarcherListContents } from "../MarchersModal";

/** Performer deletions waiting for Save live through the panel's own screens (#1087) */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

// The Locked switch measures itself
vi.stubGlobal(
    "ResizeObserver",
    class {
        observe() {}
        unobserve() {}
        disconnect() {}
    },
);

beforeAll(async () => {
    await tolgee.run();
    // jsdom has no layout: without a height the virtual list draws no rows
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
        configurable: true,
        get: () => 600,
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
        configurable: true,
        get: () => 400,
    });
});

afterAll(() => {
    delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight;
    delete (HTMLElement.prototype as { offsetWidth?: number }).offsetWidth;
});

afterEach(() => {
    cleanup();
    stopTimelineResolver();
    // Each test starts in a show of its own
    showClosed();
    useSidebarModalStore.setState({ isOpen: false, contentId: "" });
});

const saveButton = () => screen.queryByRole("button", { name: "Save Changes" });
const discardButton = () =>
    screen.queryByRole("button", { name: "Discard Changes" });
const row = (drillNumber: string) =>
    document.getElementById(`${drillNumber} marcher row`);

const openPanel = () => {
    act(() => {
        const sidebar = useSidebarModalStore.getState();
        sidebar.setContent(<MarcherListContents />, "marchers");
        sidebar.setOpen(true);
    });
};

const setUp = async (db: DbConnection) => {
    await setUpFeature(<SidebarModal />, 1, []);
    openPanel();
    const marchers = (await getMarchers({ db })).sort((a, b) => a.id - b.id);
    const [first, second, third] = marchers.map((m) => ({
        id: m.id,
        number: m.drill_prefix + m.drill_order,
    }));
    await waitFor(() => expect(row(first!.number)).not.toBeNull());
    const user = userEvent.setup();
    const openRowMenu = (drillNumber: string) =>
        user.click(
            screen.getByRole("button", {
                name: tolgee.t("marchers.list.moreOptions", {
                    marcher: drillNumber,
                }),
            }),
        );
    return {
        user,
        first: first!,
        second: second!,
        third: third!,
        count: marchers.length,
        markForDeletion: async (drillNumber: string) => {
            await openRowMenu(drillNumber);
            await user.click(screen.getByRole("button", { name: "Delete" }));
        },
        edit: async (drillNumber: string) => {
            await openRowMenu(drillNumber);
            await user.click(screen.getByRole("button", { name: "Edit" }));
            await screen.findByRole("heading", { name: "Edit Marcher" });
        },
        back: () =>
            user.click(
                screen.getByRole("button", {
                    name: tolgee.t("marchers.backToList"),
                }),
            ),
        save: async () => {
            await user.click(saveButton()!);
            const dialog = await screen.findByRole("alertdialog");
            await user.click(
                within(dialog).getByRole("button", { name: "Delete" }),
            );
        },
    };
};

const ids = async (db: DbConnection) =>
    (await getMarchers({ db })).map((m) => m.id);

const expectPending = (pending: string, kept: string) => {
    expect(row(kept)).not.toBeNull();
    expect(row(pending)).toBeNull();
    expect(saveButton()).not.toBeNull();
    expect(discardButton()).not.toBeNull();
};

const expectNothingPending = (drillNumber: string) => {
    expect(row(drillNumber)).not.toBeNull();
    expect(saveButton()).toBeNull();
    expect(discardButton()).toBeNull();
};

describeDbTests("Performer list pending deletions", (it) => {
    it("keeps them through Edit and Back", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        await panel.edit(panel.second.number);
        await panel.back();

        await waitFor(() => expect(row(panel.second.number)).not.toBeNull());
        expectPending(panel.first.number, panel.second.number);
    });

    it("keeps them when the edit is saved and the list reloads", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        await panel.edit(panel.second.number);
        const name = screen.getByRole("textbox", { name: /name/i });
        await panel.user.type(name, "Renamed");
        await panel.user.click(screen.getByTestId("create-marcher-button"));

        expect((await screen.findAllByText("Renamed")).length).toBeGreaterThan(
            0,
        );
        expectPending(panel.first.number, panel.second.number);
    });

    it("Discard clears them", async ({ db, marchersAndPages: _ }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        await panel.user.click(discardButton()!);
        expectNothingPending(panel.first.number);

        await panel.edit(panel.second.number);
        await panel.back();
        await waitFor(() => expect(row(panel.first.number)).not.toBeNull());
        expectNothingPending(panel.first.number);
        expect(await ids(db)).toHaveLength(panel.count);
    });

    it("Save deletes all of them and clears them", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        await panel.edit(panel.third.number);
        await panel.back();
        await waitFor(() => expect(row(panel.third.number)).not.toBeNull());
        await panel.markForDeletion(panel.second.number);
        await panel.save();

        await waitFor(() => expect(saveButton()).toBeNull());
        const left = await ids(db);
        expect(left).toHaveLength(panel.count - 2);
        expect(left).not.toContain(panel.first.id);
        expect(left).not.toContain(panel.second.id);
        expect(row(panel.third.number)).not.toBeNull();
    });

    it("while Save is being written, Save and Discard do nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        // Another edit holds the lock, so the deletion waits
        let finishOther = () => {};
        const other = withTimelineWriteLock(
            () => new Promise<void>((done) => (finishOther = done)),
        );
        try {
            await panel.save();

            await waitFor(() =>
                expect(discardButton()).toHaveProperty("disabled", true),
            );
            expect(saveButton()).toHaveProperty("disabled", true);
            await panel.user.click(discardButton()!);
            expectPending(panel.first.number, panel.second.number);
        } finally {
            await act(async () => {
                finishOther();
                await other;
            });
        }

        await waitFor(() => expect(saveButton()).toBeNull());
        expect(row(panel.first.number)).toBeNull();
        expect(await ids(db)).toHaveLength(panel.count - 1);
    });

    it("Save never shows them again on the way out", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        let shownAgain = false;
        const watcher = new MutationObserver(() => {
            shownAgain ||= row(panel.first.number) !== null;
        });
        watcher.observe(document.body, { childList: true, subtree: true });
        await panel.save();
        await waitFor(() => expect(saveButton()).toBeNull());
        await waitFor(() => expect(harnessQueryClient()!.isFetching()).toBe(0));
        watcher.disconnect();
        expect(shownAgain).toBe(false);
        expect(await ids(db)).not.toContain(panel.first.id);
    });

    it("Escape in the warning closes only the warning", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        await panel.user.click(saveButton()!);
        await screen.findByRole("alertdialog");
        await panel.user.keyboard("{Escape}");

        await waitFor(() =>
            expect(screen.queryByRole("alertdialog")).toBeNull(),
        );
        expectPending(panel.first.number, panel.second.number);
        expect(await ids(db)).toHaveLength(panel.count);

        await panel.user.keyboard("{Escape}");
        expect(useSidebarModalStore.getState().isOpen).toBe(false);
    });

    it("Escape closes the panel when it also deselects performers", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        // As the app's shortcuts do when they take a key
        const shortcut = (event: KeyboardEvent) => event.preventDefault();
        document.addEventListener("keydown", shortcut, true);
        await panel.user.keyboard("{Escape}");
        document.removeEventListener("keydown", shortcut, true);
        expect(useSidebarModalStore.getState().isOpen).toBe(false);
    });

    it("drops them when the sidebar closes", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        await panel.user.click(
            screen.getByRole("button", { name: tolgee.t("sidebar.close") }),
        );
        openPanel();

        await waitFor(() => expect(row(panel.first.number)).not.toBeNull());
        expectNothingPending(panel.first.number);
    });

    it("drops them when the sidebar goes to another panel", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        act(() => {
            useSidebarModalStore.getState().setContent(<p>Props</p>, "props");
        });
        openPanel();

        await waitFor(() => expect(row(panel.first.number)).not.toBeNull());
        expectNothingPending(panel.first.number);
    });

    it("drops them when a show is closed", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        await panel.edit(panel.second.number);
        act(() => void showClosed());
        await panel.back();

        await waitFor(() => expect(row(panel.first.number)).not.toBeNull());
        expectNothingPending(panel.first.number);
    });

    it("drops them when a show is opened", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        await panel.edit(panel.second.number);
        act(() => void showOpened("another"));
        await panel.back();

        await waitFor(() => expect(row(panel.first.number)).not.toBeNull());
        expectNothingPending(panel.first.number);
    });

    it("forgets a performer that no longer exists", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        await panel.markForDeletion(panel.second.number);
        await act(async () => {
            await deleteMarchers({ db, marcherIds: new Set([panel.first.id]) });
            await harnessQueryClient()!.invalidateQueries();
        });
        await panel.save();

        await waitFor(() => expect(saveButton()).toBeNull());
        const left = await ids(db);
        expect(left).toHaveLength(panel.count - 2);
        expect(left).not.toContain(panel.second.id);
    });

    it("drops them when the Field panel takes the sidebar over", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        // As `useFieldEditPanel` shows it, without `setContent`
        act(() => {
            useSidebarModalStore.setState({
                content: <p>Field</p>,
                contentId: "field-edit",
                isOpen: true,
            });
        });
        openPanel();

        await waitFor(() => expect(row(panel.first.number)).not.toBeNull());
        expectNothingPending(panel.first.number);
    });

    it("never passes a deletion on to a new performer given the same id", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        const last = (await getMarchers({ db })).reduce((a, b) =>
            a.id > b.id ? a : b,
        );
        // Its row is below the ones the virtual list draws: marked as the row's Delete does
        act(() => {
            usePendingMarcherDeletionsStore.getState().add(last);
        });
        expect(saveButton()).not.toBeNull();
        await panel.edit(panel.second.number);
        // Gone and somebody else added while the list isn't showing, as an undo and an agent's
        // or an import's add can do. The database gives the new one the highest free id
        await act(async () => {
            await deleteMarchers({ db, marcherIds: new Set([last.id]) });
            await db.insert(schema.marchers).values({
                section: last.section,
                drill_prefix: "NEW",
                drill_order: 1,
                created_at: "2099-01-01 00:00:00",
            });
            await harnessQueryClient()!.invalidateQueries();
        });
        expect(
            (await getMarchers({ db })).find((m) => m.id === last.id)
                ?.drill_prefix,
        ).toBe("NEW");
        await panel.back();

        // The new one's row is below the ones drawn too, so this looks at the buttons
        await waitFor(() => expect(row(panel.second.number)).not.toBeNull());
        expectNothingPending(panel.second.number);
    });

    it("a deletion that finishes after the list is gone doesn't come back marked after an undo", async ({
        db,
        marchersAndPages: _,
    }) => {
        const panel = await setUp(db);
        await panel.markForDeletion(panel.first.number);
        const { drill_number: _number, ...deleted } = (
            await getMarchers({ db })
        ).find((m) => m.id === panel.first.id)!;
        await panel.edit(panel.second.number);
        // Save's own mutation, ending only now that the form has taken the list's place
        const client = harnessQueryClient()!;
        await act(async () => {
            await client
                .getMutationCache()
                .build(client, deleteMarchersMutationOptions(client))
                .execute(new Set([panel.first.id]));
        });
        expect(await ids(db)).not.toContain(panel.first.id);
        // What an undo writes back: the same row
        await act(async () => {
            await db.insert(schema.marchers).values(deleted);
            await client.invalidateQueries();
        });
        await panel.back();

        await waitFor(() => expect(row(panel.first.number)).not.toBeNull());
        expectNothingPending(panel.first.number);
    });
});
