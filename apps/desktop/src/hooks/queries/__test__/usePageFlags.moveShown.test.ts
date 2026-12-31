import {
    notifyManager,
    QueryClient,
    QueryObserver,
} from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

import { movePageFlagMutationOptions } from "../usePageFlags";
import { pageKeys } from "../usePages";

const FLAG_FROM = 21;
const FLAG_TO = 25;
const rows = vi.hoisted(() => ({ flag: 0 }));

vi.mock("@/db-functions/pageFlags", async (original) => ({
    ...(await original<object>()),
    movePageFlag: async () => {
        rows.flag = FLAG_TO;
        return { from: FLAG_FROM, to: FLAG_TO };
    },
}));
vi.mock("@/db-functions", async (original) => ({
    ...(await original<object>()),
    getPages: async () => [{ flag: rows.flag }],
    getBeats: async () => [],
}));
// The refresh reads the utility row itself, as `getUtility` would wait for the lock it holds
vi.mock("@/global/database/db", async (original) => ({
    ...(await original<object>()),
    db: { query: { utility: { findFirst: async () => ({}) } } },
}));

/** A dragged flag is drawn at its drop until the move settles, so the pages have to be there first */
it("settles a flag move only after the views have been given the pages it changed", async () => {
    rows.flag = FLAG_FROM;
    const qc = new QueryClient();
    let shown: unknown = null;
    // Subscribed as `useQuery` does, which hears of new data a tick after it is stored
    const pages = new QueryObserver<{ flag: number }[]>(qc, {
        queryKey: pageKeys.all(),
        queryFn: () => [{ flag: rows.flag }],
        staleTime: Infinity,
    });
    const stop = pages.subscribe(
        notifyManager.batchCalls(({ data }) => (shown = data?.[0].flag)),
    );
    await vi.waitFor(() => expect(shown).toBe(FLAG_FROM));

    await qc
        .getMutationCache()
        .build(qc, movePageFlagMutationOptions(qc))
        .execute({ pageId: 1, beat: FLAG_TO });

    expect(shown).toBe(FLAG_TO);
    stop();
});
