import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, vi } from "vitest";
import { describeDbTests } from "@/test/base";
import {
    harnessQueryClient,
    mountFeature,
    probed,
} from "@/test/featureHarness";
import type { DbConnection } from "@/db-functions/types";
import { addPageFlag, deletePageFlags } from "@/db-functions/pageFlags";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { useAddPageAfterLast } from "../usePageFlags";

/**
 * Fast presses of the **+** after the last page (#1315): the save settles before React draws the
 * new page, and a press between the two must not ask for the flag again.
 * That moment itself is only met in a browser (e2e/browser/tests/add-page-after-last.spec.mts).
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

afterEach(() => {
    cleanup();
    stopTimelineResolver();
});

let latest: ReturnType<typeof useAddPageAfterLast>;
function Plus() {
    const { pages, beats } = useTimingObjects();
    latest = useAddPageAfterLast({
        pages,
        beatCount: beats.length,
        blocked: false,
    });
    return null;
}
const press = () => act(() => latest.add());
const mounted = async () => {
    mountFeature(<Plus />);
    await waitFor(() => expect(probed().loaded).toBe(true));
    await waitFor(() => expect(latest.canAdd).toBe(true));
    await waitFor(() => expect(probed().pages.length).toBeGreaterThan(2));
};

/** What was asked for: every flag's beat, and how it went */
const asked = () =>
    harnessQueryClient()!
        .getMutationCache()
        .getAll()
        .map(({ state }) => ({
            beat: (state.variables as { beat: number }).beat,
            status: state.status,
        }));
const pageCount = async (db: DbConnection) =>
    (await db.query.pages.findMany()).length;

describeDbTests("presses of the + after the last page", (it) => {
    it("never ask for the same flag twice, however fast", async ({
        db,
        marchersAndPages: _,
    }) => {
        await mounted();
        const before = await pageCount(db);
        // At every step of the saves, up to and past where each settles and is drawn
        await act(async () => {
            for (let i = 0; probed().pages.length < before + 4; i++) {
                latest.add();
                if (i % 50 === 0) await new Promise((r) => setTimeout(r));
                else await Promise.resolve();
            }
        });
        await waitFor(() =>
            expect(asked().every((a) => a.status === "success")).toBe(true),
        );
        const beats = asked().map((a) => a.beat);
        expect(beats.length).toBeGreaterThanOrEqual(4);
        expect(new Set(beats).size).toBe(beats.length);
        expect(await pageCount(db)).toBe(before + beats.length);
    });

    it("work again after a refusal", async ({ db, marchersAndPages: _ }) => {
        await mounted();
        const before = await pageCount(db);
        // A flag the views don't know of yet, where the + would put its own
        const last = probed().pages[probed().pages.length - 1]!;
        const beat = last.beats[0]!.index + last.beats.length + latest.counts;
        await addPageFlag({ db, beat });
        press();
        await waitFor(() =>
            expect(asked()).toEqual([{ beat, status: "error" }]),
        );
        const pages = await db.query.pages.findMany();
        await deletePageFlags({
            db,
            pageIds: new Set([Math.max(...pages.map((p) => p.id))]),
        });
        await waitFor(async () => {
            press();
            expect(asked()).toHaveLength(2);
        });
        await waitFor(() =>
            expect(asked()[1]).toEqual({ beat, status: "success" }),
        );
        expect(await pageCount(db)).toBe(before + 1);
    });
});
