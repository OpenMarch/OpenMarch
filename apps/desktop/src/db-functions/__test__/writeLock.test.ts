import { afterEach, describe, expect, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { eq, sql } from "drizzle-orm";
import { createResolver } from "@openmarch/core";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { convertPagesToTimeline } from "@/test/convertPages";
import { applyDrillAudio } from "@/drillImport/drillShowAssets";
import type { DrillShow } from "@openmarch/drill-interop";
import AudioFile from "@/global/classes/AudioFile";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { followKeepAt, openFollowTool } from "@/pathways/followTool";
import { usePathPenStore } from "@/pathways/pathPenStore";
import { findTrailDrawTarget } from "@/pathways/pathTarget";
import { setShapeField } from "@/shapes/field/shapeField";
import { saveImportedModel } from "@/showAssets/modelImport/saveImportedModel";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { readTimelineTables } from "@/timeline/timelineRows";
import {
    removeUnusedShowAssets,
    setShowAssetCreditsMutationOptions,
} from "@/hooks/queries/useShowAssets";
import { addShowFlagMutationOptions } from "@/hooks/queries/useShowFlags";
import { appendPagesToEnd } from "../appendPages";
import {
    dropUndoTriggers,
    flattenUndoGroupsAbove,
    incrementUndoGroup,
    setUpUndoTriggers,
    transactionWithHistory,
} from "../history";
import { movePageFlag, pageFlagMoveLimits } from "../pageFlags";
import { addShowAssetInTransaction, getShowAssets } from "../showAssets";
import { getUtility, initializeUtility } from "../utility";
import { getShowCameras, updateShowCameras } from "../view3dCameras";
import {
    getWorkspaceSettings,
    updateWorkspaceSettings,
} from "../workspaceSettings";

keepFixturesInPageMode("its tests convert the show themselves");

/**
 * Every write and transaction in the renderer shares one connection (#907). An edit keeps its
 * transaction open across many calls, so anything else that writes meanwhile joins it, and is
 * lost if it rolls back; and a second `BEGIN` fails whichever comes second. Each path below runs
 * against an edit that is open, one that commits and one that rolls back, and both must come out
 * whole.
 */

const IDS = [1, 2, 3, 4];
const NOTE = "written by the open edit";

const asset = (name: string) => ({
    kind: "model",
    name,
    parts: { model: new Uint8Array([1, 2, 3]) },
});

const storeAsset = async (db: DbConnection, name: string) =>
    (
        await db.transaction((tx) =>
            addShowAssetInTransaction({ tx, asset: asset(name) }),
        )
    ).ref;

const resolverOf = async (db: DbConnection) =>
    createResolver((await readTimelineTables(db)).snapshot);

const noteOf = async (db: DbConnection) =>
    (await db
        .select({ notes: schema.marchers.notes })
        .from(schema.marchers)
        .where(eq(schema.marchers.id, 1))
        .get())!.notes;

/** An edit that changes marcher 1, then stays open until `finish` */
async function openEdit(db: DbConnection, end: "commit" | "roll back") {
    let finish!: () => void;
    const held = new Promise<void>((resolve) => (finish = resolve));
    let opened!: () => void;
    const isOpen = new Promise<void>((resolve) => (opened = resolve));
    const done = transactionWithHistory(db, "openEdit", async (tx) => {
        await tx
            .update(schema.marchers)
            .set({ notes: NOTE })
            .where(eq(schema.marchers.id, 1));
        opened();
        await held;
        if (end === "roll back") throw new Error("the edit rolls back");
    }).then(
        () => "committed",
        (error: Error) => error.message,
    );
    await isOpen;
    return { finish, done };
}

/** One path: `prepare` the show, `run` it, and `check` what it left or answered */
interface Path<P = unknown, R = unknown> {
    name: string;
    prepare?: (db: DbConnection) => Promise<P>;
    run: (db: DbConnection, prepared: P) => Promise<R>;
    check: (db: DbConnection, result: R) => Promise<void> | void;
}
const path = <P, R>(p: Path<P, R>) => p as unknown as Path;

/** Runs a mutation as `useMutation` would, without its toasts and invalidation */
const mutate = <V, R>(
    options: { mutationFn?: (variables: V, context: never) => Promise<R> },
    variables: V,
) => options.mutationFn!(variables, undefined as never);

const CAMERAS = {
    version: 1,
    venues: {},
};

const tagTriggers = async (db: DbConnection) =>
    (
        (await db.all(
            sql`SELECT name FROM sqlite_schema WHERE type = 'trigger' AND name LIKE 'tags\_%t' ESCAPE '\\'`,
        )) as string[][]
    )
        .flat()
        .sort();

/** Main's answers to the calls that make it write audio, which it does on its own connection */
const mainWritesAudio = async () => {
    window.electron = {
        ...window.electron,
        setSelectedAudioFile: vi.fn().mockResolvedValue({ id: 2, path: "b" }),
        deleteAudioFile: vi.fn().mockResolvedValue({ id: 2, path: "b" }),
        insertAudioBytes: vi.fn().mockResolvedValue({ success: true }),
    };
};

const PATHS: Path[] = [
    path({
        name: "AudioFile.setSelectedAudioFile",
        prepare: mainWritesAudio,
        run: () => AudioFile.setSelectedAudioFile(2),
        check: (_, file) => expect(file.id).toBe(2),
    }),
    path({
        name: "AudioFile.deleteAudioFile",
        prepare: mainWritesAudio,
        run: () => AudioFile.deleteAudioFile(1),
        check: (_, file) => expect(file?.id).toBe(2),
    }),
    path({
        name: "applyDrillAudio",
        prepare: mainWritesAudio,
        run: () =>
            applyDrillAudio({
                audio: { name: "a.mp3", data: new Uint8Array([1]) },
            } as DrillShow),
        check: (_, notices) => expect(notices).toEqual([]),
    }),
    path({
        name: "setUpUndoTriggers on a show missing some",
        prepare: (db) => dropUndoTriggers(db, "tags"),
        run: (db) => setUpUndoTriggers(db),
        check: async (db) =>
            expect(await tagTriggers(db)).toEqual([
                "tags_dt",
                "tags_it",
                "tags_ut",
            ]),
    }),
    path({
        name: "updateShowCameras",
        run: (db) => updateShowCameras({ db, cameras: CAMERAS }),
        check: async (db) => {
            expect(await db.select().from(schema.view3d_cameras).all()).toEqual(
                [expect.objectContaining({ id: 1 })],
            );
            expect(await getShowCameras({ db })).toEqual(CAMERAS);
        },
    }),
    path({
        name: "getUtility on a show without the row",
        prepare: withoutUtility,
        run: (db) => getUtility({ db }),
        check: async (db, utility) => {
            expect(utility?.id).toBe(0);
            expect(await db.select().from(schema.utility).all()).toHaveLength(
                1,
            );
        },
    }),
    path({
        name: "getWorkspaceSettings on a show without the row",
        prepare: async (db) =>
            void (await db.delete(schema.workspace_settings)),
        run: (db) => getWorkspaceSettings({ db }),
        check: async (db, settings) => {
            expect(settings?.id).toBe(1);
            expect(
                await db.select().from(schema.workspace_settings).all(),
            ).toHaveLength(1);
        },
    }),
    path({
        name: "updateWorkspaceSettings on a show without the row",
        prepare: async (db) =>
            void (await db.delete(schema.workspace_settings)),
        run: (db) =>
            updateWorkspaceSettings({ db, args: { json_data: '{"a":1}' } }),
        check: async (db) => {
            const rows = await db
                .select()
                .from(schema.workspace_settings)
                .all();
            expect(rows.map((r) => r.json_data)).toEqual(['{"a":1}']);
        },
    }),
    path({
        name: "saveImportedModel",
        run: (db) =>
            saveImportedModel({
                db,
                model: {
                    name: "Podium",
                    parts: {
                        model: new Uint8Array([1]),
                        distant: new Uint8Array([2]),
                        thumbnail: new Uint8Array([3]),
                    },
                    sidecar: { format: "openmarch-model/1" },
                    credits: { author: "Someone" },
                } as never,
            }),
        check: async (db, saved) => {
            expect(saved.added).toBe(true);
            expect((await getShowAssets({ db })).map((a) => a.name)).toEqual([
                "Podium",
            ]);
        },
    }),
    path({
        name: "adding a flag",
        run: () =>
            mutate(addShowFlagMutationOptions(new QueryClient()), {
                name: "Blue",
                shape: "standard" as never,
                artwork: new Uint8Array([1]),
                width: 10,
                height: 10,
                thumbnail: new Uint8Array([2]),
            }),
        check: async (db) =>
            expect((await getShowAssets({ db })).map((a) => a.name)).toEqual([
                "Blue",
            ]),
    }),
    path({
        name: "setting an asset's credits",
        prepare: (db) => storeAsset(db, "Podium"),
        run: (_, ref) =>
            mutate(setShowAssetCreditsMutationOptions(new QueryClient()), {
                ref,
                credits: { author: "New" },
            }),
        check: async (db) =>
            expect((await getShowAssets({ db }))[0]!.credits).toEqual({
                author: "New",
            }),
    }),
    path({
        name: "removeUnusedShowAssets",
        prepare: (db) => storeAsset(db, "Podium"),
        run: (_, ref) => removeUnusedShowAssets([ref]),
        check: async (db, result) => {
            expect(result.removed).toBe(1);
            expect(await getShowAssets({ db })).toEqual([]);
        },
    }),
    path({
        name: "pageFlagMoveLimits",
        run: (db) => pageFlagMoveLimits({ db, pageId: 2 }),
        check: (_, limits) => expect(limits?.pageId).toBe(2),
    }),
    path({
        name: "movePageFlag to where it is",
        prepare: async (db) =>
            (await pageFlagMoveLimits({ db, pageId: 2 }))!.flag,
        run: (db, flag) => movePageFlag({ db, pageId: 2, beat: flag }),
        check: (_, moved) => expect(moved.from).toBe(moved.to),
    }),
    path({
        name: "appendPagesToEnd with nothing to add",
        run: (db) => appendPagesToEnd({ db, counts: 8, untilBeat: 1 }),
        check: (_, added) => expect(added).toBe(0),
    }),
    path({
        name: "followKeepAt",
        prepare: resolverOf,
        run: (db, resolver) => followKeepAt(db, resolver, IDS, 17),
        check: (_, keep) => expect([...keep!.spots.keys()]).toEqual(IDS),
    }),
    path({
        name: "findTrailDrawTarget",
        prepare: resolverOf,
        run: (db, resolver) =>
            findTrailDrawTarget(db, resolver, IDS, new Map(), 17),
        check: (_, target) => expect(target).not.toHaveProperty("kind"),
    }),
    path({
        name: "openFollowTool",
        prepare: async (db) => {
            setShapeField({
                fieldProperties: () =>
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                zoom: () => 1,
                marchers: () => [],
                drawn: () => new Map(),
            });
            useTimelineSelectionStore.setState({
                selection: { kind: "range", start: 9, end: 17 } as never,
            });
            return resolverOf(db);
        },
        run: (_, resolver) => openFollowTool(resolver, IDS, new Map(), 17),
        check: (_, refusal) => {
            expect(refusal).toBeNull();
            expect(usePathPenStore.getState().session?.phase).toBe("drawing");
        },
    }),
];

afterEach(() => {
    setShapeField(null);
    useTimelineSelectionStore.getState().reset();
    usePathPenStore.setState({ session: null });
});

/** A show with no `utility` row, which a trigger keeps from being deleted */
async function withoutUtility(db: DbConnection) {
    const guards = (await db.all(
        sql`SELECT name FROM sqlite_master WHERE type = 'trigger' AND sql LIKE '%Deletion not allowed for the utility record%'`,
    )) as string[][];
    for (const [name] of guards)
        await db.run(sql.raw(`DROP TRIGGER "${name}"`));
    await db.delete(schema.utility);
}

/** Lets everything that isn't waiting for the lock run to its end */
const everythingElseRuns = () =>
    new Promise((resolve) => setTimeout(resolve, 20));

describeDbTests("one write lock for the shared connection", (it) => {
    describe.each(PATHS)("$name", ({ prepare, run, check }) => {
        it.for(["commit", "roll back"] as const)(
            "waits for an open edit that ends in a %s",
            async (end, { db, marchersAndPages: _ }) => {
                await convertPagesToTimeline(db);
                const prepared = await prepare?.(db);
                const before = await noteOf(db);
                const edit = await openEdit(db, end);
                const settled = vi.fn();
                const ran = run(db, prepared).then(
                    (value) => ({ value }),
                    (error: unknown) => ({ error }),
                );
                void ran.then(settled);
                await everythingElseRuns();
                try {
                    expect(settled).not.toHaveBeenCalled();
                } finally {
                    // A failure here leaves no edit open to hold up the tests after it
                    edit.finish();
                    await edit.done;
                }

                expect(await edit.done).toBe(
                    end === "commit" ? "committed" : "the edit rolls back",
                );
                const result = await ran;
                expect(result).not.toHaveProperty("error");
                expect(await noteOf(db)).toBe(end === "commit" ? NOTE : before);
                await check(db, (result as { value: unknown }).value);
            },
        );

        it("doesn't fail an edit that starts while it runs", async ({
            db,
            marchersAndPages: _,
        }) => {
            await convertPagesToTimeline(db);
            const prepared = await prepare?.(db);
            // An edit started after each step of the path, so one lands inside its transaction
            const ran = run(db, prepared);
            const edits: Promise<unknown>[] = [];
            for (let i = 0; i < 12; i++) {
                edits.push(
                    transactionWithHistory(db, `edit ${i}`, async (tx) => {
                        await tx
                            .update(schema.marchers)
                            .set({ notes: `${i}` })
                            .where(eq(schema.marchers.id, 1));
                    }),
                );
                await Promise.resolve();
            }
            await Promise.all(edits);
            expect(await noteOf(db)).toBe("11");
            await check(db, await ran);
        });
    });

    it("creates a default row once for two first reads at the same moment", async ({
        db,
    }) => {
        await withoutUtility(db);
        const [a, b] = await Promise.all([
            initializeUtility({ db }),
            initializeUtility({ db }),
        ]);
        expect(a).toEqual(b);
    });

    it("keeps undo group changes out of an open edit", async ({
        db,
        marchersAndPages: _,
    }) => {
        await convertPagesToTimeline(db);
        const edit = await openEdit(db, "commit");
        const settled = vi.fn();
        const changes = Promise.all([
            incrementUndoGroup(db).then(settled),
            flattenUndoGroupsAbove(db, 0).then(settled),
        ]);
        await everythingElseRuns();
        try {
            expect(settled).not.toHaveBeenCalled();
        } finally {
            edit.finish();
            await edit.done;
        }
        expect(await edit.done).toBe("committed");
        await changes;
    });
});
