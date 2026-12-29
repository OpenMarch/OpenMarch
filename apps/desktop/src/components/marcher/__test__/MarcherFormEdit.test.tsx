import { afterEach, beforeAll, expect, vi } from "vitest";
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { describeDbTests, schema } from "@/test/base";
import { updateMarchers } from "@/db-functions";
import { performRedo, performUndo } from "@/db-functions/history";
import {
    allMarcherRowsQueryOptions,
    marcherQueryByIdOptions,
} from "@/hooks/queries";
import MarcherForm from "../MarcherForm";

vi.mock("@/global/queryClient", () => ({ queryClient: undefined }));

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
});
afterEach(() => cleanup());

describeDbTests("Edit Marcher", (it) => {
    it("shows a marcher that's already loaded as it is", async ({ db }) => {
        // Not the section's own prefix, nor its first number
        await db.insert(schema.marchers).values([
            { id: 1, section: "Trumpet", drill_prefix: "X", drill_order: 1 },
            { id: 5, section: "Trumpet", drill_prefix: "X", drill_order: 5 },
        ]);
        const client = new QueryClient();
        await client.fetchQuery(marcherQueryByIdOptions(5));
        await client.fetchQuery(allMarcherRowsQueryOptions());
        render(
            <QueryClientProvider client={client}>
                <TolgeeProvider tolgee={tolgee} fallback="">
                    <MarcherForm marcherIdToEdit={5} skipSidebarContent />
                </TolgeeProvider>
            </QueryClientProvider>,
        );
        await waitFor(() =>
            expect(screen.getByTestId("create-marcher-button")).toBeEnabled(),
        );
        expect(screen.getByLabelText(/drill prefix/i)).toHaveValue("X");
        expect(screen.getByLabelText(/drill number/i)).toHaveValue(5);
        expect(screen.getByRole("combobox")).toHaveTextContent("Trumpet");
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("shows the marcher's own number when the Add form had one typed", async ({
        db,
    }) => {
        await db.insert(schema.marchers).values([
            { id: 1, section: "Trumpet", drill_prefix: "T", drill_order: 7 },
            { id: 5, section: "Trumpet", drill_prefix: "T", drill_order: 12 },
        ]);
        const client = new QueryClient();
        await client.fetchQuery(allMarcherRowsQueryOptions());
        const form = (marcherIdToEdit?: number) => (
            <QueryClientProvider client={client}>
                <TolgeeProvider tolgee={tolgee} fallback="">
                    <MarcherForm
                        marcherIdToEdit={marcherIdToEdit}
                        skipSidebarContent
                    />
                </TolgeeProvider>
            </QueryClientProvider>
        );
        const { rerender } = render(form());
        const number = () => screen.getByLabelText(/drill number/i);
        fireEvent.change(number(), { target: { value: "7" } });

        // `openMarcherEditor` shows the editor in the same sidebar form
        rerender(form(5));

        await waitFor(() => expect(number()).toHaveValue(12));
        await waitFor(() =>
            expect(screen.getByTestId("create-marcher-button")).toBeEnabled(),
        );
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("accepts the number a marcher already has, however high", async ({
        db,
    }) => {
        // A CSV import can give one the form wouldn't take typed
        await db.insert(schema.marchers).values([
            {
                id: 1,
                section: "Trumpet",
                drill_prefix: "T",
                drill_order: 12345,
            },
        ]);
        const client = new QueryClient();
        await client.fetchQuery(marcherQueryByIdOptions(1));
        await client.fetchQuery(allMarcherRowsQueryOptions());
        render(
            <QueryClientProvider client={client}>
                <TolgeeProvider tolgee={tolgee} fallback="">
                    <MarcherForm marcherIdToEdit={1} skipSidebarContent />
                </TolgeeProvider>
            </QueryClientProvider>,
        );
        await waitFor(() =>
            expect(screen.getByTestId("create-marcher-button")).toBeEnabled(),
        );
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("locks a marcher with the Locked switch, saved with Update", async ({
        db,
    }) => {
        await db.insert(schema.marchers).values([
            {
                id: 1,
                section: "Marimba",
                drill_prefix: "MR",
                drill_order: 1,
            },
        ]);
        const client = new QueryClient();
        await client.fetchQuery(marcherQueryByIdOptions(1));
        await client.fetchQuery(allMarcherRowsQueryOptions());
        render(
            <QueryClientProvider client={client}>
                <TolgeeProvider tolgee={tolgee} fallback="">
                    <MarcherForm marcherIdToEdit={1} skipSidebarContent />
                </TolgeeProvider>
            </QueryClientProvider>,
        );
        const lock = await screen.findByRole("switch", { name: "Locked" });
        expect(lock).not.toBeChecked();
        fireEvent.click(lock);
        const save = screen.getByTestId("create-marcher-button");
        await waitFor(() => expect(save).toBeEnabled());
        fireEvent.click(save);
        await waitFor(async () =>
            expect(
                await db
                    .select({ locked: schema.marchers.locked })
                    .from(schema.marchers)
                    .all(),
            ).toEqual([{ locked: true }]),
        );
    });

    it("leaves a lock made since the form opened alone when only the name is saved", async ({
        db,
    }) => {
        await db.insert(schema.marchers).values([
            {
                id: 1,
                section: "Marimba",
                drill_prefix: "MR",
                drill_order: 1,
            },
        ]);
        const client = new QueryClient();
        await client.fetchQuery(marcherQueryByIdOptions(1));
        await client.fetchQuery(allMarcherRowsQueryOptions());
        render(
            <QueryClientProvider client={client}>
                <TolgeeProvider tolgee={tolgee} fallback="">
                    <MarcherForm marcherIdToEdit={1} skipSidebarContent />
                </TolgeeProvider>
            </QueryClientProvider>,
        );
        const save = await screen.findByTestId("create-marcher-button");
        await waitFor(() => expect(save).toBeEnabled());
        await db.update(schema.marchers).set({ locked: true });
        fireEvent.change(screen.getByLabelText(/^name/i), {
            target: { value: "Sam" },
        });
        fireEvent.click(save);
        await waitFor(async () =>
            expect(
                await db
                    .select({
                        name: schema.marchers.name,
                        locked: schema.marchers.locked,
                    })
                    .from(schema.marchers)
                    .all(),
            ).toEqual([{ name: "Sam", locked: true }]),
        );
    });

    it("with nothing changed, Update is no edit, so Redo still works", async ({
        db,
    }) => {
        await db.insert(schema.marchers).values([
            {
                id: 1,
                section: "Trumpet",
                drill_prefix: "T",
                drill_order: 1,
            },
        ]);
        await updateMarchers({
            db,
            modifiedMarchers: [{ id: 1, name: "Sam" }],
        });
        await performUndo(db);
        const client = new QueryClient();
        await client.fetchQuery(marcherQueryByIdOptions(1));
        await client.fetchQuery(allMarcherRowsQueryOptions());
        render(
            <QueryClientProvider client={client}>
                <TolgeeProvider tolgee={tolgee} fallback="">
                    <MarcherForm marcherIdToEdit={1} skipSidebarContent />
                </TolgeeProvider>
            </QueryClientProvider>,
        );
        const save = screen.getByTestId("create-marcher-button");
        await waitFor(() => expect(save).toBeEnabled());
        fireEvent.click(save);
        // Selecting Update starts the write, if there is one, at once
        expect(client.getMutationCache().getAll()).toEqual([]);
        expect((await performRedo(db)).success).toBe(true);
        expect(await db.query.marchers.findFirst()).toMatchObject({
            name: "Sam",
        });
    });
});
