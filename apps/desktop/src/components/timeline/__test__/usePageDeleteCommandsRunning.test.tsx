import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import {
    QueryClient,
    QueryClientProvider,
    useMutation,
} from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, expect, vi } from "vitest";
import {
    deletePageFlagsMutationOptions,
    deletePagesWithMovesMutationOptions,
} from "@/hooks/queries/usePageFlags";
import { isActionEnabled, runAction } from "@/shortcuts/registry";
import { describeDbTests, schema } from "@/test/base";
import { convertPagesToTimeline } from "@/test/convertPages";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { usePageDeleteCommands } from "../usePageDeleteCommands";

/**
 * A key on Delete page, tapped twice: the second tap arrives while the first delete runs, and the
 * selected page is still the one being deleted, so it must do nothing.
 */

keepFixturesInPageMode("its tests convert the show themselves");

const app = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client;
    },
}));
vi.mock("@/context/SelectedPageContext", () => ({
    useSelectedPage: () => ({ selectedPage: { id: 2, previousPageId: 1 } }),
}));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describeDbTests("a double press of a page delete command", (it) => {
    for (const id of ["pageDelete", "pageDeleteWithMoves"] as const)
        it(`${id} runs one delete and shows no error`, async ({
            db,
            marchersAndPages: _,
        }) => {
            await convertPagesToTimeline(db);
            const error = vi.spyOn(toast, "error");
            vi.spyOn(toast, "success").mockImplementation(() => 0);
            const qc = new QueryClient();
            app.client = qc;
            const settled = vi.fn();
            renderHook(
                () => {
                    const flag = useMutation(
                        deletePageFlagsMutationOptions(qc),
                    );
                    const moves = useMutation(
                        deletePagesWithMovesMutationOptions(qc),
                    );
                    const onDeleteFlag = vi.fn((pageId: number) =>
                        flag.mutate(new Set([pageId]), { onSettled: settled }),
                    );
                    const onDeleteWithMoves = vi.fn((pageId: number) =>
                        moves.mutate(new Set([pageId]), { onSettled: settled }),
                    );
                    usePageDeleteCommands({
                        isPlaying: false,
                        onDeleteFlag,
                        onDeleteWithMoves,
                    });
                },
                {
                    wrapper: ({ children }: { children: ReactNode }) => (
                        <QueryClientProvider client={qc}>
                            {children}
                        </QueryClientProvider>
                    ),
                },
            );

            let ran: boolean[] = [];
            act(() => {
                // No render between the two
                ran = [runAction(id), runAction(id)];
            });
            expect(ran).toEqual([true, false]);
            // Neither delete command can start while one runs
            expect(isActionEnabled("pageDelete")).toBe(false);
            expect(isActionEnabled("pageDeleteWithMoves")).toBe(false);

            await waitFor(() => expect(settled).toHaveBeenCalledTimes(1));
            await waitFor(() => expect(isActionEnabled(id)).toBe(true));
            expect(error).not.toHaveBeenCalled();
            expect(
                (await db.select().from(schema.pages).all()).map((p) => p.id),
            ).not.toContain(2);
        });
});
