import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { sql } from "drizzle-orm";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests } from "@/test/base";
import {
    harnessQueryClient,
    mountFeature,
    probed,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { useImportPagesDialogStore } from "@/stores/ImportPagesDialogStore";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import ImportPagesDialog from "../ImportPagesDialog";

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

beforeAll(async () => {
    await tolgee.run();
});
afterEach(() => {
    cleanup();
    stopTimelineResolver();
    vi.restoreAllMocks();
    useImportPagesDialogStore.setState({ open: false });
});

const openDialog = () => {
    act(() => {
        useImportPagesDialogStore.getState().setOpen(true);
    });
};

const importFile = async (text: string) => {
    await userEvent.upload(
        screen.getByLabelText("Pages CSV file"),
        new File([text], "pages.csv", { type: "text/csv" }),
    );
    await userEvent.click(
        await screen.findByRole("button", { name: /^Import \d+ pages?$/ }),
    );
};

const dialog = () => screen.queryByTestId("import-pages-dialog");

describeDbTests("Import pages from CSV", (it) => {
    it("imports again after an import, without a reload", async ({
        // Connects the app's database calls to the fixture
        db: _db,
        marchersAndPages: _,
    }) => {
        mountFeature(<ImportPagesDialog />);
        await waitFor(() => expect(probed().pages.length).toBeGreaterThan(1));
        const before = probed().pages.length;

        openDialog();
        await importFile("counts\n8\n");
        await waitFor(() => expect(dialog()).toBeNull());
        await waitFor(() => expect(probed().pages).toHaveLength(before + 1));

        openDialog();
        await importFile("counts\n4\n4\n");
        await waitFor(() => expect(dialog()).toBeNull());
        await waitFor(() => expect(probed().pages).toHaveLength(before + 3));

        // And the window can still be closed
        openDialog();
        await userEvent.keyboard("{Escape}");
        await waitFor(() => expect(dialog()).toBeNull());
    });

    it("can import after an import that failed", async ({
        db,
        marchersAndPages: _,
    }) => {
        mountFeature(<ImportPagesDialog />);
        await waitFor(() => expect(probed().pages.length).toBeGreaterThan(1));
        const before = probed().pages.length;
        await db.run(sql`CREATE TRIGGER no_new_pages BEFORE INSERT ON pages
            BEGIN SELECT RAISE(ABORT, 'no new pages'); END`);
        vi.spyOn(console, "error").mockImplementation(() => {});

        openDialog();
        await importFile("counts\n8\n");
        const importButton = () =>
            screen.getByRole("button", { name: "Import 1 page" });
        await waitFor(() => expect(importButton()).toBeEnabled());
        expect(probed().pages).toHaveLength(before);

        await db.run(sql`DROP TRIGGER no_new_pages`);
        await userEvent.click(importButton());
        await waitFor(() => expect(dialog()).toBeNull());
        await waitFor(() => expect(probed().pages).toHaveLength(before + 1));
    });
});
