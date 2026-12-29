import { afterEach, beforeEach, expect, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { FieldProperties } from "@openmarch/core";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import {
    beginFieldEditSession,
    discardFieldEditSession,
} from "@/field/editMode/fieldEditSession";
import { fieldPropertiesKeys } from "@/hooks/queries";
import FieldIoButtons from "../FieldIoButtons";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const field = JSON.stringify(
    new FieldProperties({
        ...FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
        name: "Lincoln High field",
    }),
);

/** The name of the show's stored field */
const savedName = async (db: DbConnection) => {
    const [row] = await db.select().from(schema.field_properties).all();
    return JSON.parse(row!.json_data).name;
};
const undoSteps = async (db: DbConnection) =>
    (await db.select().from(schema.history_undo).all()).length;

/** Shows the buttons and picks a file that reads as `text` */
function importFile(text: string | Promise<string>) {
    const client = new QueryClient();
    const refresh = vi.spyOn(client, "invalidateQueries");
    const view = render(
        <QueryClientProvider client={client}>
            <FieldIoButtons />
        </QueryClientProvider>,
    );
    const input = view.container.querySelector("input")!;
    // jsdom's File has no text()
    const file = Object.assign(new File([], "field.fieldots"), {
        text: async () => await text,
    });
    fireEvent.change(input, { target: { files: [file] } });
    return { refresh, importButton: view.getAllByRole("button")[0]! };
}

describeDbTests("Import Field", (it) => {
    beforeEach(() => {
        vi.stubGlobal("alert", vi.fn());
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        vi.mocked(toast.error).mockClear();
    });

    it("saves the file's field and refreshes the one on screen", async ({
        db,
    }) => {
        const { refresh } = importFile(field);
        await waitFor(() =>
            expect(refresh).toHaveBeenCalledWith({
                queryKey: fieldPropertiesKeys.detail(),
            }),
        );
        expect(await savedName(db)).toBe("Lincoln High field");
        expect(alert).not.toHaveBeenCalled();
    });

    it("says what's wrong with a file that isn't a field, and saves nothing", async ({
        db,
    }) => {
        const before = await savedName(db);
        importFile("not a field");
        await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
        expect(await savedName(db)).toBe(before);
    });

    it("says so when the file can't be read", async ({ db }) => {
        const before = await savedName(db);
        importFile(Promise.reject(new Error("the drive went away")));
        await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
        expect(await savedName(db)).toBe(before);
    });

    it("adds no undo step for the show's own exported field", async ({
        db,
    }) => {
        const [row] = await db.select().from(schema.field_properties).all();
        const steps = await undoSteps(db);
        const { importButton } = importFile(row!.json_data);
        await waitFor(() => expect(importButton).toBeDisabled());
        await waitFor(() => expect(importButton).toBeEnabled());
        expect(await undoSteps(db)).toBe(steps);
    });

    it("puts the field back when the panel is canceled while the file is read", async ({
        db,
    }) => {
        const before = await savedName(db);
        beginFieldEditSession();
        let read = (_text: string) => {};
        const { importButton } = importFile(
            new Promise<string>((resolve) => (read = resolve)),
        );
        await waitFor(() => expect(importButton).toBeDisabled());
        const discarding = discardFieldEditSession();
        read(field);
        expect(await discarding).toBe(true);
        expect(await savedName(db)).toBe(before);
    });
});
