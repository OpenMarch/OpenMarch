import { afterEach, beforeAll, expect, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { describeDbTests, schema } from "@/test/base";
import { readShowTiming } from "../showTiming";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { setLocked } from "@/db-functions/lockedItems";
import { holdFromPreviousPage } from "@/db-functions/timelineHoldFromPrevious";
import type Page from "@/global/classes/Page";
import tolgee from "@/global/singletons/Tolgee";
import { setMarchersToNeighborPage } from "@/utilities/setMarchersToNeighborPage";
import { moveMarchersAndOfferFollowUp } from "../timelineMoveThemToo";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "../timelineStore";
import { clearPageMenu, clearPageOn } from "../timelineClearPage";

/**
 * Clear Page N and Next page spots move a marcher, so they leave a locked one (picked by its
 * right-click) where it is, and say so when everything selected is locked (#1288). Hold from last
 * keyframe, beside them, still changes a locked marcher's moves, as the guide says.
 */
const LOCKED_ONLY =
    "Everything selected is locked: locked marchers and props aren't moved";
const ALL_LOCKED = "Every marcher is locked, so none were moved";

const said = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => {
    const toast = Object.assign(said, {
        success: said,
        error: said,
        info: said,
        message: said,
        warning: said,
        dismiss: vi.fn(),
    });
    return { toast };
});

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    stopTimelineResolver();
    said.mockClear();
});

const drillNumber = async (
    db: Parameters<typeof readShowTiming>[0],
    id: number,
) => {
    const row = (await db
        .select()
        .from(schema.marchers)
        .where(eq(schema.marchers.id, id))
        .get())!;
    return `${row.drill_prefix}${row.drill_order}`;
};

describeDbTests("page commands on a locked marcher", (it) => {
    /** The third page, and the first two marchers, each with a move of their own over it */
    const setUp = async (db: Parameters<typeof readShowTiming>[0]) => {
        const pages = [...(await readShowTiming(db)).pages].sort(
            (a, b) => a.order - b.order,
        ) as unknown as Page[];
        await startTimelineResolver(db);
        const [first, second] = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds();
        const page = pages[2]!;
        /** How many moves of its own `id` has starting on the page */
        const ownMoves = async (id: number) =>
            (
                await db
                    .select()
                    .from(schema.timeline_assignments)
                    .where(
                        and(
                            eq(schema.timeline_assignments.marcher_id, id),
                            eq(
                                schema.timeline_assignments.start_beat,
                                page.beats[0]!.index,
                            ),
                        ),
                    )
                    .all()
            ).length;
        expect(await ownMoves(first!)).toBe(1);
        expect(await ownMoves(second!)).toBe(1);
        return { pages, page, ids: [first!, second!] as const, ownMoves };
    };

    it.for([
        { followBack: false, locked: 1 },
        { followBack: true, locked: 1 },
        { followBack: false, locked: 2 },
    ])(
        "Clear Page leaves locked marchers and says why (follow back: $followBack, $locked locked)",
        async ({ followBack, locked }, { db, marchersAndPages: _ }) => {
            const { pages, page, ids, ownMoves } = await setUp(db);
            const marcherIds = ids.slice(0, locked);
            await setLocked({ db, marcherIds, locked: true });

            const count = await clearPageOn({
                page,
                pages,
                scope: "selected",
                marcherIds,
                followBack,
            });
            await timelineResolverSettled();

            expect(count).toBeNull();
            for (const id of marcherIds) expect(await ownMoves(id)).toBe(1);
            expect(said.mock.calls).toEqual([[LOCKED_ONLY]]);
        },
    );

    it("Clear Page clears the unlocked marchers of a mixed selection and names the rest", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { pages, page, ids, ownMoves } = await setUp(db);
        const note = `${await drillNumber(db, ids[0])} is locked and wasn't moved.`;
        await setLocked({ db, marcherIds: [ids[0]], locked: true });

        const count = await clearPageOn({
            page,
            pages,
            scope: "selected",
            marcherIds: ids,
            followBack: true,
        });
        await timelineResolverSettled();

        expect(count).toBe(1);
        expect(await ownMoves(ids[0])).toBe(1);
        expect(await ownMoves(ids[1])).toBe(0);
        expect(said.mock.calls).toEqual([[note]]);
    });

    it("names no page moving back for a locked marcher's sake", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { pages, page, ids } = await setUp(db);
        // The fourth page shows the first marcher's spot on the third, so it would move back
        const next = pages[3]!;
        await holdFromPreviousPage({
            db,
            pageBox: {
                start: next.beats[0]!.index,
                end: next.beats[next.beats.length - 1]!.index + 1,
            },
            marcherIds: [ids[0]],
        });
        await timelineResolverSettled();
        // The page boxes, as `TimelineModePanel` keeps them
        useTimelineSelectionStore.getState().setPageBoxes(
            pages.slice(1).map((p) => ({
                start: p.beats[0]!.index,
                end: p.beats[p.beats.length - 1]!.index + 1,
                name: p.name,
            })),
        );
        const followBack = (lockedIds: ReadonlySet<number>) =>
            clearPageMenu({
                pages,
                selectedIds: [...ids],
                performerIds: [],
                lockedIds,
            }).labelsFor(page.id)!.followBack;

        expect(followBack(new Set())).not.toBeNull();
        expect(followBack(new Set([ids[0]]))).toBeNull();
    });

    it.for([
        { name: "says why when all are locked", locked: 2, moved: null },
        { name: "counts only the unlocked of a mix", locked: 1, moved: 1 },
    ])(
        "Next page spots $name",
        async ({ locked, moved }, { db, marchersAndPages: _ }) => {
            const { pages, page, ids } = await setUp(db);
            await setLocked({
                db,
                marcherIds: ids.slice(0, locked),
                locked: true,
            });
            const writeTimeline = vi.fn(moveMarchersAndOfferFollowUp);
            const success = vi.fn();
            const error = vi.fn();
            const note = vi.fn();
            const left = `${await drillNumber(db, ids[0])} is locked and wasn't moved.`;

            const count = await setMarchersToNeighborPage({
                direction: "next",
                scope: "selected",
                selectedPage: page,
                pages,
                selectedMarcherIds: ids,
                writeTimeline,
                notify: { success, error, note },
                t: (key, params) => tolgee.t(key, params as never),
            });

            expect(count).toBe(moved);
            expect(error.mock.calls).toEqual(
                moved === null ? [[LOCKED_ONLY]] : [],
            );
            expect(success).toHaveBeenCalledTimes(moved === null ? 0 : 1);
            expect(note.mock.calls).toEqual(moved === null ? [] : [[left]]);
            const sent = writeTimeline.mock.calls.flatMap(([request]) =>
                request.moves.map((m) => m.marcherId),
            );
            expect(sent).toEqual(moved === null ? [] : [ids[1]]);
        },
    );

    it.for(["previous", "next"] as const)(
        "says why when every performer is locked (all marchers, %s)",
        async (direction, { db, marchersAndPages }) => {
            const { pages, page } = await setUp(db);
            await setLocked({
                db,
                marcherIds: marchersAndPages.expectedMarchers.map((m) => m.id),
                locked: true,
            });
            const writeTimeline = vi.fn(moveMarchersAndOfferFollowUp);
            const error = vi.fn();

            // The callers leave the locked out of "all" before it gets here
            const count = await setMarchersToNeighborPage({
                direction,
                scope: "all",
                selectedPage: page,
                pages,
                selectedMarcherIds: [],
                performerIds: [],
                writeTimeline,
                notify: { success: vi.fn(), error },
                t: (key, params) => tolgee.t(key, params as never),
            });

            expect(count).toBeNull();
            expect(error.mock.calls).toEqual([[ALL_LOCKED]]);
            expect(writeTimeline).not.toHaveBeenCalled();
        },
    );

    it("reports a failed read of the locks rather than rejecting", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { pages, page, ids } = await setUp(db);
        const reportError = vi.fn();
        // The read fails as on a show whose table is gone
        await db.run(sql`ALTER TABLE items RENAME TO items_gone`);

        await expect(
            setMarchersToNeighborPage({
                direction: "next",
                scope: "selected",
                selectedPage: page,
                pages,
                selectedMarcherIds: ids,
                writeTimeline: vi.fn(),
                notify: { success: vi.fn(), error: vi.fn() },
                t: (key) => key,
                reportError,
            }),
        ).resolves.toBeNull();
        expect(reportError).toHaveBeenCalledTimes(1);
        await db.run(sql`ALTER TABLE items_gone RENAME TO items`);
    });

    it("Hold from last keyframe holds the same marcher", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = [...(await readShowTiming(db)).pages].sort(
            (a, b) => a.order - b.order,
        );
        await startTimelineResolver(db);
        const id = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds()[0]!;
        const page = pages[2]!;
        await setLocked({ db, marcherIds: [id], locked: true });
        const result = await holdFromPreviousPage({
            db,
            pageBox: {
                start: page.beats[0]!.index,
                end: page.beats[page.beats.length - 1]!.index + 1,
            },
            marcherIds: [id],
        });
        expect(result.held).toEqual([id]);
    });
});
