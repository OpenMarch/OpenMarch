import { afterEach, expect, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/global/queryClient";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { createMarchers } from "@/db-functions";
import { actionLabelNow, isActionEnabled, runAction } from "../../registry";
import { useItemActionHandlers } from "../useItemActionHandlers";

/** Locking marchers from the field's right-click menu and the command palette, as props are. */

const mocks = vi.hoisted(() => ({
    selected: [] as { id: number; type: string; drill_number: string }[],
    setSelected: vi.fn(),
}));
vi.mock("@/context/SelectedMarchersContext", () => ({
    useSelectedMarchers: () => ({
        selectedMarchers: mocks.selected,
        setSelectedMarchers: mocks.setSelected,
    }),
}));

function Handlers() {
    useItemActionHandlers();
    return null;
}
const ui = () => (
    <QueryClientProvider client={queryClient}>
        <Handlers />
    </QueryClientProvider>
);

const select = (rows: { id: number; name: string }[]) => {
    mocks.selected = rows.map(({ id, name }) => ({
        id,
        type: "marcher",
        drill_number: name,
    }));
};

const lockedRows = async (db: DbConnection) =>
    (await db.select().from(schema.marchers).all()).map((m) => m.locked);

afterEach(() => {
    cleanup();
    queryClient.clear();
    vi.clearAllMocks();
});

describeDbTests("locking marchers", (it) => {
    it("locks one, letting go of them, then offers Unlock and Edit", async ({
        db,
    }) => {
        const [trumpet] = await createMarchers({
            db,
            newMarchers: [
                { section: "Trumpet", drill_prefix: "T", drill_order: 1 },
            ],
        });
        select([{ id: trumpet!.id, name: "T1" }]);
        const { rerender } = render(ui());
        await waitFor(() =>
            expect(actionLabelNow("lockSelectedItem")).toBe("Lock T1"),
        );
        expect(isActionEnabled("unlockSelectedItem")).toBe(false);
        expect(isActionEnabled("editSelectedItem")).toBe(false);

        runAction("lockSelectedItem");
        expect(mocks.setSelected).toHaveBeenCalledWith([]);
        await waitFor(async () => expect(await lockedRows(db)).toEqual([true]));

        rerender(ui());
        await waitFor(() =>
            expect(actionLabelNow("unlockSelectedItem")).toBe("Unlock T1"),
        );
        expect(isActionEnabled("lockSelectedItem")).toBe(false);
        expect(actionLabelNow("editSelectedItem")).toBe("Edit T1");
        runAction("unlockSelectedItem");
        await waitFor(async () =>
            expect(await lockedRows(db)).toEqual([false]),
        );
    });

    it("locks everyone selected who isn't locked yet", async ({ db }) => {
        const created = await createMarchers({
            db,
            newMarchers: [
                { section: "Trumpet", drill_prefix: "T", drill_order: 1 },
                { section: "Trumpet", drill_prefix: "T", drill_order: 2 },
                {
                    section: "Marimba",
                    drill_prefix: "MR",
                    drill_order: 1,
                    locked: true,
                },
            ],
        });
        select(created.map((m) => ({ id: m.id, name: `#${m.id}` })));
        render(ui());
        await waitFor(() =>
            expect(actionLabelNow("lockSelectedItem")).toBe("Lock 2 selected"),
        );
        expect(actionLabelNow("unlockSelectedItem")).toBe("Unlock 1 selected");
        runAction("lockSelectedItem");
        await waitFor(async () =>
            expect(await lockedRows(db)).toEqual([true, true, true]),
        );
    });
});
