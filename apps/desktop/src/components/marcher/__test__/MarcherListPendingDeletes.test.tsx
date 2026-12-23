import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests, type DbConnection } from "@/test/base";
import { harnessQueryClient, setUpFeature } from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { deleteMarchers, getMarchers } from "@/db-functions";
import { showClosed, showOpened } from "@/agents/openShow";
import SidebarModal from "@/components/sidebar/SidebarModal";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { MarcherListContents } from "../MarchersModal";

/** Performer deletions waiting for Save live through the panel's own screens (#1087) */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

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
});
