import { afterEach, beforeEach, describe, expect, vi } from "vitest";
import {
    QueryClient,
    QueryObserver,
    type QueryKey,
} from "@tanstack/react-query";
import { eq, sql } from "drizzle-orm";
import { type DbConnection, describeDbTests, schema } from "@/test/base";
import {
    amendLatestUndoEntry,
    createPagesInTransaction,
    getBeats,
    getLatestUndoEntryToken,
    getPages,
    performUndo,
} from "@/db-functions";
import type { DbTransaction } from "@/db-functions/types";
import {
    editTransaction,
    subscribeRollbacks,
    transactionWithHistory,
    withTimelineWriteLock,
} from "@/db-functions/history";
import {
    beginFieldEditSession,
    discardFieldEditSession,
} from "@/field/editMode/fieldEditSession";
import { previewCanStep, watchPreviewUndo } from "@/cameraLane/previewUndo";
import {
    followOrderForms,
    useMarcherOrderStore,
} from "@/pathways/marcherOrderStore";
import {
    invalidatePlacedBoxes,
    usePlacedBoxStore,
} from "@/shapes/placed/placedBoxStore";
import { refreshHeldMarks, useHeldMarksStore } from "@/timeline/useHeldMarks";
import { relayInvalidations } from "@/view3d/sync/useView3dPublisher";
import {
    allDatabasePagesQueryOptions,
    invalidatePageQueries,
    pageKeys,
} from "../usePages";
import { rereadAfterRollbacks } from "../useHistory";
import { getUtilityQueryOptions } from "../useUtility";

/**
 * A read shares the connection an edit keeps its transaction open on (#907), so a read that
 * lands inside an edit sees rows that aren't saved yet. A committed edit reads them again after
 * itself; one that rolls back must not leave the app showing rows the show doesn't have.
 */

const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
});
const stops: (() => void)[] = [];
beforeEach(() => void stops.push(rereadAfterRollbacks(client)));
afterEach(() => {
    for (const stop of stops.splice(0)) stop();
    client.clear();
});

/** Time for a read that shouldn't happen, or one inside an edit */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const addPage = async (db: DbConnection, tx: DbTransaction) => {
    const beat = (await getBeats({ db }))[5]!;
    await createPagesInTransaction({
        tx,
        newPages: [{ start_beat: beat.id, is_subset: false }],
    });
};

/** An edit that writes, does `during` while it is open, and rolls back */
const failingEdit = async (
    db: DbConnection,
    during: () => unknown,
    write: (tx: DbTransaction) => Promise<unknown> = (tx) => addPage(db, tx),
) => {
    await expect(
        transactionWithHistory(db, "failingEdit", async (tx) => {
            await write(tx);
            await during();
            throw new Error("the edit fails");
        }),
    ).rejects.toThrow("the edit fails");
};

/** Puts a query on screen that counts its reads */
const watch = (queryKey: QueryKey, read: () => Promise<unknown>) => {
    const seen = { reads: 0 };
    // eslint-disable-next-line @tanstack/query/exhaustive-deps
    const observer = new QueryObserver(client, {
        queryKey,
        staleTime: Infinity,
        queryFn: () => {
            seen.reads++;
            return read();
        },
    });
    stops.push(observer.subscribe(() => {}));
    return { seen, data: () => observer.getCurrentResult().data };
};

/** The timeline's own page list, on screen and read */
const watchPageList = async () => {
    const observer = new QueryObserver(client, allDatabasePagesQueryOptions());
    stops.push(observer.subscribe(() => {}));
    await observer.refetch();
    return () => observer.getCurrentResult().data;
};

/** The pages, answered only once `open` is called */
const heldPages = (db: DbConnection) => {
    let open = () => {};
    const opened = new Promise<void>((resolve) => (open = resolve));
    return {
        open: () => open(),
        read: async () => {
            const pages = await getPages({ db });
            await opened;
            return pages;
        },
    };
};

describeDbTests("a query read while an edit that rolls back is open", (it) => {
    it("matches the show afterwards", async ({ db, beats: _ }) => {
        const shown = await watchPageList();
        const saved = await getPages({ db });

        await failingEdit(db, async () => {
            await client.invalidateQueries({ queryKey: pageKeys.all() });
            expect(shown()).not.toEqual(saved);
        });

        await vi.waitFor(() => expect(shown()).toEqual(saved));
        expect(await getPages({ db })).toEqual(saved);
    });

    it("matches it too when it is built from another query", async ({
        db,
        beats: _,
    }) => {
        const pages = {
            queryKey: ["pages of the show"],
            queryFn: () => getPages({ db }),
            staleTime: Infinity,
        };
        const { data } = watch(["built"], () => client.fetchQuery(pages));
        const saved = await getPages({ db });
        await vi.waitFor(() => expect(data()).toEqual(saved));

        await failingEdit(db, async () => {
            await client.invalidateQueries({ queryKey: pages.queryKey });
            await client.invalidateQueries({ queryKey: ["built"] });
            expect(data()).not.toEqual(saved);
        });

        await vi.waitFor(() => expect(data()).toEqual(saved));
    });

    it("is read again by its own key, so the 3D View reads only that", async ({
        db,
        beats: _,
    }) => {
        await watchPageList();
        watch(["quiet"], () => getPages({ db }));
        await settle();
        const relayed: unknown[][] = [];

        await failingEdit(db, async () => {
            await client.invalidateQueries({ queryKey: pageKeys.all() });
            stops.push(
                relayInvalidations(client, (keys) => relayed.push(...keys)),
            );
        });

        await settle();
        expect(relayed).toEqual([[...pageKeys.all()]]);
    });

    it("isn't read again when its last read was before the edit", async ({
        db,
        beats: _,
    }) => {
        const { seen } = watch(["quiet"], () => getPages({ db }));
        await settle();

        await failingEdit(db, () => {});
        await settle();

        expect(seen.reads).toBe(1);
    });

    describe("and answering only after the rollback", () => {
        it("is read once more", async ({ db, beats: _ }) => {
            const saved = await getPages({ db });
            const held = heldPages(db);
            let watched: ReturnType<typeof watch> | undefined;

            await failingEdit(db, async () => {
                watched = watch(["held"], held.read);
                await settle();
            });
            held.open();

            await vi.waitFor(() => expect(watched!.data()).toEqual(saved));
            expect(watched!.seen.reads).toBe(2);
        });

        it("is read once more after the query it is built from", async ({
            db,
            beats: _,
        }) => {
            const held = heldPages(db);
            let read = () => getPages({ db });
            const pages = {
                queryKey: ["pages of the show"],
                queryFn: () => read(),
                staleTime: Infinity,
            };
            const { data, seen } = watch(["built"], () =>
                client.fetchQuery(pages),
            );
            const saved = await getPages({ db });
            await vi.waitFor(() => expect(data()).toEqual(saved));

            await failingEdit(db, async () => {
                client.removeQueries({ queryKey: pages.queryKey });
                read = held.read;
                void client.invalidateQueries({ queryKey: ["built"] });
                await settle();
            });
            held.open();

            await vi.waitFor(() => {
                expect(seen.reads).toBe(3);
                expect(client.isFetching()).toBe(0);
            });
            expect(data()).toEqual(saved);
        });

        it("is read before one built from it that had already answered", async ({
            db,
            beats: _,
        }) => {
            const held = heldPages(db);
            let read = () => getPages({ db });
            const pages = {
                queryKey: ["pages of the show"],
                queryFn: () => read(),
                staleTime: Infinity,
            };
            const { data, seen } = watch(["built"], () =>
                client.fetchQuery(pages),
            );
            const saved = await getPages({ db });
            await vi.waitFor(() => expect(data()).toEqual(saved));

            await failingEdit(db, async () => {
                await client.invalidateQueries({ queryKey: pages.queryKey });
                await client.invalidateQueries({ queryKey: ["built"] });
                client.removeQueries({ queryKey: pages.queryKey });
                read = held.read;
                void client.fetchQuery(pages);
                await settle();
            });
            // Read again at once, which joins the read begun in the edit
            await vi.waitFor(() => expect(seen.reads).toBe(3));
            read = () => getPages({ db });
            held.open();

            await vi.waitFor(() => {
                expect(seen.reads).toBe(4);
                expect(client.isFetching()).toBe(0);
            });
            expect(data()).toEqual(saved);
        });
    });

    it("is read again when that read failed", async ({ db, beats: _ }) => {
        const saved = await getPages({ db });
        watch(["strict"], async () => {
            const pages = await getPages({ db });
            if (pages.length > saved.length) throw new Error("a page too many");
            return pages;
        });
        const status = () => client.getQueryState(["strict"])?.status;
        await vi.waitFor(() => expect(status()).toBe("success"));

        await failingEdit(db, async () => {
            await client.invalidateQueries({ queryKey: ["strict"] });
            expect(status()).toBe("error");
        });

        await vi.waitFor(() => expect(status()).toBe("success"));
    });

    it("matches the show after a failed amend, and a failed write outside undo history", async ({
        db,
        beats: _,
    }) => {
        await transactionWithHistory(db, "addSequence", (tx) =>
            tx.insert(schema.cinema_sequences).values({ id: 1, name: "Main" }),
        );
        const shown = await watchPageList();
        const saved = await getPages({ db });
        const write = async (tx: DbTransaction) => {
            await addPage(db, tx);
            await client.invalidateQueries({ queryKey: pageKeys.all() });
            expect(shown()).not.toEqual(saved);
            throw new Error("the write fails");
        };

        const token = (await getLatestUndoEntryToken(db))!;
        await expect(
            amendLatestUndoEntry(db, token, ["pages"], write),
        ).rejects.toThrow("the write fails");
        await vi.waitFor(() => expect(shown()).toEqual(saved));

        await expect(
            withTimelineWriteLock(() => editTransaction(db, write)),
        ).rejects.toThrow("the write fails");
        await vi.waitFor(() => expect(shown()).toEqual(saved));
    });

    it("leaves the edit's own error when a listener throws", async ({
        db,
        beats: _,
    }) => {
        stops.push(
            subscribeRollbacks(() => {
                throw new Error("the listener fails");
            }),
        );
        // It expects the edit's error
        await failingEdit(db, () => {});
    });

    it("is told of an undo that rolls back, and not of an edit that commits", async ({
        db,
        beats: _,
    }) => {
        let rollbacks = 0;
        stops.push(subscribeRollbacks(() => rollbacks++));
        await transactionWithHistory(db, "addPage", (tx) => addPage(db, tx));
        expect(rollbacks).toBe(0);

        await db
            .update(schema.history_undo)
            .set({ sql: 'DELETE FROM "no_such_table"' })
            .where(eq(schema.history_undo.history_group, 1))
            .run();
        expect((await performUndo(db)).success).toBe(false);
        expect(rollbacks).toBe(1);
    });
});

describeDbTests("the page lists refreshed while an edit is open", (it) => {
    it("don't show what it hasn't saved", async ({ db, beats: _ }) => {
        const shown = await watchPageList();
        const saved = await getPages({ db });

        await failingEdit(db, async () => {
            void invalidatePageQueries(client);
            await settle();
            expect(shown()).toEqual(saved);
        });
    });

    it("aren't put back by a read begun while they waited for it", async ({
        db,
        beats: _,
    }) => {
        const shown = await watchPageList();
        const held = heldPages(db);
        let refreshed: Promise<void> | undefined;
        let stale: Promise<unknown> | undefined;

        await transactionWithHistory(db, "addPage", async (tx) => {
            refreshed = invalidatePageQueries(client);
            await settle();
            stale = client
                .fetchQuery({
                    queryKey: pageKeys.all(),
                    queryFn: held.read,
                    staleTime: 0,
                })
                .catch(() => undefined);
            await settle();
            await addPage(db, tx);
        });
        await refreshed;
        held.open();
        await stale;
        await settle();

        expect(shown()).toEqual(await getPages({ db }));
    });

    it("are read, and the utility row made, in a show without one", async ({
        db,
        beats: _,
    }) => {
        const shown = await watchPageList();
        const utility = new QueryObserver(client, getUtilityQueryOptions());
        stops.push(utility.subscribe(() => {}));
        await utility.refetch();
        await db.run(sql`DROP TRIGGER prevent_utility_deletion`);
        await db.delete(schema.utility).run();

        await invalidatePageQueries(client);

        expect(shown()).toEqual(await getPages({ db }));
        expect(await db.select().from(schema.utility)).toHaveLength(1);
    });
});

describeDbTests("the Edit field panel opened while an edit is open", (it) => {
    it("remembers the field as it was before an edit that rolls back", async ({
        db,
    }) => {
        await failingEdit(
            db,
            async () => {
                beginFieldEditSession();
                await settle();
            },
            (tx) => tx.update(schema.field_properties).set({ json_data: "{}" }),
        );

        // Nothing to put back: the field is the one it remembers
        expect(await discardFieldEditSession()).toBe(false);
    });
});

/** A line of two marchers placed on a move, one of them Held, then a camera sequence */
const seedStores = async (db: DbConnection) => {
    await transactionWithHistory(db, "seedShow", async (tx) => {
        await tx.insert(schema.marchers).values(
            [1, 2].map((id) => ({
                id,
                section: "Brass",
                drill_prefix: "B",
                drill_order: id,
            })),
        );
        await tx
            .insert(schema.timelines)
            .values({ id: 1, name: "Opener", start_beat: 1, end_beat: 9 });
        await tx
            .insert(schema.timeline_held_marks)
            .values({ marcher_id: 1, start_beat: 0, end_beat: 12 });
        await tx.insert(schema.timeline_shape_recipes).values({
            id: 1,
            timeline_id: 1,
            kind: "line",
            kind_version: 1,
            params: '{"spots":2}',
            order_mode: "keep",
        });
        await tx.insert(schema.timeline_shape_recipe_marchers).values(
            [1, 2].map((marcher_id, slot) => ({
                recipe_id: 1,
                marcher_id,
                slot,
                x: 10 * slot,
                y: 10,
            })),
        );
    });
    await transactionWithHistory(db, "addSequence", (tx) =>
        tx.insert(schema.cinema_sequences).values({ id: 1, name: "Main" }),
    );
};

/** Each store that reads the show itself: what starts a read, and what it then shows */
const STORES: Record<
    string,
    {
        read: (db: DbConnection) => (() => void) | void;
        shown: () => unknown;
        saved: unknown;
    }
> = {
    "The line orders": {
        read: () => followOrderForms(),
        shown: () => useMarcherOrderStore.getState().forms?.length,
        saved: 1,
    },
    "The placed shapes": {
        read: () => invalidatePlacedBoxes(),
        shown: () => usePlacedBoxStore.getState().recipes.length,
        saved: 1,
    },
    "The Held marks": {
        read: (db) => void refreshHeldMarks(db),
        shown: () => useHeldMarksStore.getState().marks.length,
        saved: 1,
    },
    "Preview's Undo": {
        read: () => watchPreviewUndo(() => {}),
        shown: () => previewCanStep("undo"),
        saved: true,
    },
};

describeDbTests("a store read while an edit that rolls back is open", (it) => {
    for (const [name, { read, shown, saved }] of Object.entries(STORES))
        it(`${name} match the show afterwards`, async ({ db }) => {
            await seedStores(db);

            await failingEdit(
                db,
                async () => {
                    const stop = read(db);
                    if (stop) stops.push(stop);
                    await settle();
                },
                async (tx) => {
                    await tx.delete(schema.timeline_shape_recipes);
                    await tx.delete(schema.timeline_held_marks);
                },
            );

            await vi.waitFor(() => expect(shown()).toEqual(saved));
        });
});
