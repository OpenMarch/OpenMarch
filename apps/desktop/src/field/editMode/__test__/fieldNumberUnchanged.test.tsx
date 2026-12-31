import { afterEach, beforeAll, expect, vi } from "vitest";
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { describeDbTests, type DbConnection } from "@/test/base";
import {
    getRedoStackLength,
    getUndoStackLength,
    performUndo,
} from "@/db-functions/history";
import {
    applyFieldEdits,
    getFieldPropertiesInTransaction,
} from "@/db-functions/fieldEdits";
import { AppearanceTab } from "../panel/FieldSettings";
import { useFieldProperties } from "../useApplyFieldEdits";

vi.mock("@/global/queryClient", () => ({ queryClient: undefined }));

// The switches measure themselves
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
});
afterEach(() => cleanup());

const field = (db: DbConnection) => getFieldPropertiesInTransaction({ tx: db });

function Panel() {
    const fp = useFieldProperties();
    return fp ? <AppearanceTab fp={fp} /> : null;
}

describeDbTests("leaving a number box in the Field panel unchanged", (it) => {
    it("saves nothing, though the box rounds the number (#1390)", async ({
        db,
    }) => {
        // An undone rename, for Redo
        await applyFieldEdits({
            db,
            edits: [
                { edit: "setFieldSettings", args: { patch: { name: "Home" } } },
            ],
        });
        await performUndo(db);
        const before = await field(db);
        const undoSteps = await getUndoStackLength(db);
        const client = new QueryClient();
        render(
            <QueryClientProvider client={client}>
                <TolgeeProvider tolgee={tolgee} fallback="">
                    <Panel />
                </TolgeeProvider>
            </QueryClientProvider>,
        );
        const box = await screen.findByTestId(
            "field-yard-awayStepsFromFrontToInside",
        );
        expect(box).toHaveValue("70.93");
        act(() => box.focus());
        fireEvent.blur(box);
        // Whatever leaving the box writes, if anything, is stored
        await waitFor(() => expect(client.isMutating()).toBe(0));
        expect
            .soft((await field(db)).yardNumberCoordinates)
            .toEqual(before.yardNumberCoordinates);
        expect.soft(await getUndoStackLength(db)).toBe(undoSteps);
        expect.soft(await getRedoStackLength(db)).toBe(1);
    });
});
