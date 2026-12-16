import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { toast } from "sonner";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import {
    harnessQueryClient,
    positionsOn,
    probed,
    selectPageAndMarchers,
    setUpFeature,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { EditorActionHandlers } from "@/shortcuts/ActionHandlers";
import ShortcutDispatcher from "@/shortcuts/ShortcutDispatcher";
import type { ActionId } from "@/shortcuts/definitions";
import { runActionWhenReady } from "@/test/runActionWhenReady";

/**
 * The coordinate tools in the shortcut action handlers (`shortcuts/handlers`) (nudges, align, swap, set selected or all
 * marchers to the previous or next page) and undo's page and marcher focus, run from the handler itself on the
 * `base.tsx` fixtures (docs/timeline/phases/07-page-parity.md P7.18). The tools read the resolver
 * and write timeline rows. Each test also checks that the marchers on the pages before and after,
 * and unselected marchers on the page, don't move.
 */

// Mutations invalidate through the app's query client; use the harness's. The getter
// is read lazily, after this file's imports (the harness imports modules that import `@/global/queryClient`).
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
});

const setUp = (pageIndex: number, marcherIds: readonly number[]) =>
    setUpFeature(
        <>
            <ShortcutDispatcher />
            <EditorActionHandlers />
        </>,
        pageIndex,
        marcherIds,
    );

/** Runs an action the way a toolbar button or its key does */
const trigger = (action: ActionId) => runActionWhenReady(action);

const PAGE = 3;

/** More than one nudge step, in pixels */
const NUDGE_BOUND = 40;

type Positions = Map<string, [number, number]>;

/**
 * Positions an action on `PAGE` must not change: the selected marchers and `bystanders` on the
 * pages before and after it, and the bystanders on `PAGE` itself unless `wholePage`.
 */
const untouchedPositions = async (
    db: DbConnection,
    selected: readonly number[],
    bystanders: readonly number[],
    { wholePage = false }: { wholePage?: boolean } = {},
): Promise<Positions> => {
    const pages = probed().pages;
    const out: Positions = new Map();
    const read = async (pageIndex: number, ids: readonly number[]) => {
        const page = pages[pageIndex]!;
        const positions = await positionsOn(db, page, ids);
        ids.forEach((id, i) => out.set(`${page.id}:${id}`, positions[i]!));
    };
    await read(PAGE - 1, [...selected, ...bystanders]);
    await read(PAGE + 1, [...selected, ...bystanders]);
    if (!wholePage) await read(PAGE, bystanders);
    return out;
};

/** Marchers no test here selects */
const bystandersOf = (marchers: readonly { id: number }[]) =>
    marchers.slice(30, 34).map((m) => m.id);

type XY = [number, number];

/**
 * Selects `ids` on `PAGE`, and reads the `measured` marchers' positions on `PAGE` (and on page
 * index `source`, when given). Then runs `action`, waits for `check(after, before,
 * sourcePositions)` to pass on the new positions on `PAGE`, and checks that nothing else moved.
 */
const runAction = async ({
    db,
    ids,
    measured = ids,
    bystanders,
    action,
    wholePage = false,
    source,
    check,
}: {
    db: DbConnection;
    ids: readonly number[];
    measured?: readonly number[];
    bystanders: readonly number[];
    action: ActionId;
    wholePage?: boolean;
    source?: number;
    check: (after: XY[], before: XY[], sourcePositions: XY[]) => void;
}) => {
    const { page } = await setUp(PAGE, ids);
    const before = await positionsOn(db, page, measured);
    const sourcePositions =
        source === undefined
            ? []
            : await positionsOn(db, probed().pages[source]!, measured);
    const untouched = await untouchedPositions(db, ids, bystanders, {
        wholePage,
    });

    await trigger(action);

    await waitFor(async () =>
        check(await positionsOn(db, page, measured), before, sourcePositions),
    );
    expect(
        await untouchedPositions(db, ids, bystanders, { wholePage }),
    ).toEqual(untouched);
};

const expectAt = (actual: readonly XY[], expected: readonly XY[]) => {
    expect(actual).toHaveLength(expected.length);
    actual.forEach(([x, y], i) => {
        expect(x).toBeCloseTo(expected[i]![0], 6);
        expect(y).toBeCloseTo(expected[i]![1], 6);
    });
};

describeDbTests("registered coordinate actions", (it) => {
    it("a nudge moves the selected marchers a step right of where they are", async ({
        db,
        marchersAndPages,
    }) => {
        const marchers = marchersAndPages.expectedMarchers;
        await runAction({
            db,
            ids: marchers.slice(0, 2).map((m) => m.id),
            bystanders: bystandersOf(marchers),
            action: "moveSelectedMarchersRight",
            check: (after, before) =>
                after.forEach(([x, y], i) => {
                    // Right of the marcher, by about a step
                    expect(x).toBeGreaterThan(before[i]![0]);
                    expect(x).toBeLessThan(before[i]![0] + NUDGE_BOUND);
                    expect(y).toBeCloseTo(before[i]![1], 6);
                }),
        });
    });

    it("align gives the selected marchers their mean x", async ({
        db,
        marchersAndPages,
    }) => {
        const marchers = marchersAndPages.expectedMarchers;
        await runAction({
            db,
            ids: marchers.slice(2, 5).map((m) => m.id),
            bystanders: bystandersOf(marchers),
            action: "alignHorizontally",
            check: (after, before) => {
                expect(new Set(before.map(([x]) => x)).size).toBeGreaterThan(1);
                const meanX =
                    before.reduce((sum, [x]) => sum + x, 0) / before.length;
                expectAt(
                    after,
                    before.map(([, y]): XY => [meanX, y]),
                );
            },
        });
    });

    it("swap exchanges two marchers' positions on the selected page", async ({
        db,
        marchersAndPages,
    }) => {
        const marchers = marchersAndPages.expectedMarchers;
        await runAction({
            db,
            ids: marchers.slice(5, 7).map((m) => m.id),
            bystanders: bystandersOf(marchers),
            action: "swapMarchers",
            check: (after, before) => {
                expect(before[0]).not.toEqual(before[1]);
                expectAt(after, [before[1]!, before[0]!]);
            },
        });
    });

    it.for([
        {
            action: "setSelectedMarchersToPreviousPage",
            source: PAGE - 1,
        },
        {
            action: "setSelectedMarchersToNextPage",
            source: PAGE + 1,
        },
    ])(
        "$action copies that page's positions to the selected marchers",
        async ({ action, source }, { db, marchersAndPages }) => {
            const marchers = marchersAndPages.expectedMarchers;
            await runAction({
                db,
                ids: marchers.slice(7, 10).map((m) => m.id),
                bystanders: bystandersOf(marchers),
                action,
                source,
                check: (after, before, sourcePositions) => {
                    expect(before).not.toEqual(sourcePositions);
                    expectAt(after, sourcePositions);
                },
            });
        },
    );

    it("set all marchers to the previous page copies every position", async ({
        db,
        marchersAndPages,
    }) => {
        const marchers = marchersAndPages.expectedMarchers;
        await runAction({
            db,
            ids: [marchers[0]!.id],
            measured: marchers.map((m) => m.id),
            bystanders: bystandersOf(marchers),
            wholePage: true,
            action: "setAllMarchersToPreviousPage",
            source: PAGE - 1,
            check: (after, before, sourcePositions) => {
                expect(before).not.toEqual(sourcePositions);
                expectAt(after, sourcePositions);
            },
        });
    });

    it("Ctrl+A, Ctrl+S, A and W don't nudge the selection; the left arrow does", async ({
        db,
        marchersAndPages,
    }) => {
        // Ctrl+A is select all and Ctrl+S is swap. On Windows and Linux the W/A/S/D nudge used
        // to skip only Cmd, so Ctrl+A moved a selected marcher a step left first (and with
        // nothing selected warned "No marchers selected"). The letters don't nudge at all now:
        // only the arrows do.
        const ids = marchersAndPages.expectedMarchers
            .slice(14, 15)
            .map((m) => m.id);
        const { page } = await setUp(PAGE, ids);
        const before = await positionsOn(db, page, ids);
        const press = (code: string, ctrlKey: boolean) =>
            act(() => {
                window.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        code,
                        key: code.startsWith("Key")
                            ? code.replace("Key", "").toLowerCase()
                            : code,
                        ctrlKey,
                        bubbles: true,
                    }),
                );
            });

        press("KeyA", true);
        press("KeyS", true);
        press("KeyA", false);
        press("KeyW", false);
        // Give a nudge the keys started time to land
        await new Promise((resolve) => setTimeout(resolve, 500));
        expectAt(await positionsOn(db, page, ids), before);

        // The left arrow nudges, so the keys reach the dispatcher
        press("ArrowLeft", false);
        await waitFor(async () => {
            const [[x, y]] = (await positionsOn(db, page, ids)) as [XY];
            expect(x).toBeLessThan(before[0]![0]);
            expect(y).toBeCloseTo(before[0]![1], 6);
        });
    });

    it("undo restores a nudge, goes back to its page and selects the moved marchers", async ({
        db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(10, 12)
            .map((m) => m.id);
        const { page } = await setUp(PAGE, ids);
        const before = await positionsOn(db, page, ids);

        await trigger("moveSelectedMarchersUp");
        await waitFor(async () => {
            expect(await positionsOn(db, page, ids)).not.toEqual(before);
        });

        // Look somewhere else, then undo. No wait for the canUndo query: the undo itself
        // decides whether there is anything to undo (#223).
        const elsewhere = probed().pages[1]!;
        const otherId = marchersAndPages.expectedMarchers[20]!.id;
        await selectPageAndMarchers(elsewhere, [otherId]);

        await trigger("performUndo");

        await waitFor(() => {
            expect(probed().selectedPage?.id).toBe(page.id);
            expect(
                probed()
                    .selectedMarchers.map((m) => m.id)
                    .sort(),
            ).toEqual([...ids].sort());
        });
        await waitFor(async () => {
            const after = await positionsOn(db, page, ids);
            after.forEach(([x, y], i) => {
                expect(x).toBeCloseTo(before[i]![0], 6);
                expect(y).toBeCloseTo(before[i]![1], 6);
            });
        });
    });

    it("undo with nothing to undo does nothing, quietly (#223)", async ({
        db,
        marchersAndPages,
    }) => {
        const warning = vi.spyOn(toast, "warning");
        const ids = marchersAndPages.expectedMarchers
            .slice(10, 12)
            .map((m) => m.id);
        const { page } = await setUp(PAGE, ids);
        await db.delete(schema.history_undo).run();
        const before = await positionsOn(db, page, ids);

        await trigger("performUndo");

        // The press ran and found nothing: no toast, as in other editors (the title bar's Undo
        // is greyed out then)
        await new Promise((r) => setTimeout(r, 300));
        expect(warning).not.toHaveBeenCalled();
        expect(await positionsOn(db, page, ids)).toEqual(before);
    });
});
