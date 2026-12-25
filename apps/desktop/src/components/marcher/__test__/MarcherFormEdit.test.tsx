import { afterEach, beforeAll, expect, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { describeDbTests, schema } from "@/test/base";
import {
    allMarcherRowsQueryOptions,
    marcherQueryByIdOptions,
} from "@/hooks/queries";
import MarcherForm from "../MarcherForm";

vi.mock("@/global/queryClient", () => ({ queryClient: undefined }));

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
});
