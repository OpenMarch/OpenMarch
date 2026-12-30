import { describe, expect, it as unit } from "vitest";
import { asc, sql } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { getTestWithHistory } from "@/test/history";
import {
    addCameraCut,
    deleteCameraCut,
    getCameraCuts,
    moveCameraCut,
    planCameraCutCarry,
    remapCameraCutsOntoReplacementBeatsInTransaction,
    setCameraCutCamera,
    setCameraCutTransition,
    topStepIsCameraLaneOnly,
} from "../cameraCuts";
import { deleteBeats } from "../beat";
import { ensureCountsInTransaction } from "../endlessCounts";
import { performRedo, performUndo, transactionWithHistory } from "../history";
import { endlessIdOf } from "@/timeline/endlessTimeline";

/** The show's beat ids in order, the fixed first beat included. */
const beatIds = async (db: DbConnection) =>
    (
        await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all()
    ).map((b) => b.id);

/** Each cut as `[beat, camera]`, in show order. */
const lane = async (db: DbConnection) =>
    (await getCameraCuts({ db })).map((c) => [c.beatId, c.cameraId]);

const fileVersion = async (db: DbConnection) =>
    (
        await db
            .select({ version: sql<number>`user_version` })
            .from(sql`pragma_user_version`)
            .get()
    )?.version;

const cutTables = [schema.cinema_sequences, schema.cinema_shots];

describeDbTests("camera lane cuts", (it) => {
    const testWithHistory = getTestWithHistory(it, [
        ...cutTables,
        schema.beats,
    ]);

    describe("topStepIsCameraLaneOnly (Preview's Undo and Redo)", () => {
        testWithHistory(
            "is true only while the next step changes nothing but the camera lane",
            async ({ db, marchersAndPages }) => {
                void marchersAndPages;
                const b = await beatIds(db);
                expect(await topStepIsCameraLaneOnly(db, "undo")).toBe(false);
                await addCameraCut({ db, beatId: b[4]!, cameraId: "pressBox" });
                expect(await topStepIsCameraLaneOnly(db, "undo")).toBe(true);
                expect(await topStepIsCameraLaneOnly(db, "redo")).toBe(false);
                await performUndo(db);
                expect(await topStepIsCameraLaneOnly(db, "redo")).toBe(true);
                await performRedo(db);
                // A drill edit on top (deleting a count) isn't Preview's to undo
                await deleteBeats({ db, beatIds: new Set([b[8]!]) });
                expect(await topStepIsCameraLaneOnly(db, "undo")).toBe(false);
            },
        );

        testWithHistory(
            "counts a cut past the stored counts as the lane's, with the counts it stored",
            async ({ db, marchersAndPages }) => {
                void marchersAndPages;
                const end = (await beatIds(db)).length;
                const undoable = () => topStepIsCameraLaneOnly(db, "undo");
                const id = await addCameraCut({
                    db,
                    beatId: endlessIdOf(end + 3),
                    cameraId: "a",
                });
                expect(await undoable()).toBe(true);
                await moveCameraCut({
                    db,
                    cutId: id!,
                    beatId: endlessIdOf(end + 9),
                });
                expect(await undoable()).toBe(true);
                await performUndo(db);
                expect(await topStepIsCameraLaneOnly(db, "redo")).toBe(true);
            },
        );

        testWithHistory(
            "leaves alone the last count deleted with its cut, undone or redone",
            async ({ db, marchersAndPages }) => {
                void marchersAndPages;
                const last = (await beatIds(db)).at(-1)!;
                await addCameraCut({ db, beatId: last, cameraId: "a" });
                await deleteBeats({ db, beatIds: new Set([last]) });
                expect(await lane(db)).toEqual([]);
                expect(await topStepIsCameraLaneOnly(db, "undo")).toBe(false);
                await performUndo(db);
                expect(await topStepIsCameraLaneOnly(db, "redo")).toBe(false);
            },
        );

        testWithHistory(
            "leaves alone counts stored with no cut",
            async ({ db, marchersAndPages }) => {
                void marchersAndPages;
                const through = (await beatIds(db)).length + 4;
                await transactionWithHistory(db, "storeCounts", (tx) =>
                    ensureCountsInTransaction({ tx, through }),
                );
                expect(await topStepIsCameraLaneOnly(db, "undo")).toBe(false);
                await performUndo(db);
                expect(await topStepIsCameraLaneOnly(db, "redo")).toBe(false);
            },
        );

        testWithHistory(
            "leaves alone a deleted count that carried a cut, undone or redone",
            async ({ db, marchersAndPages }) => {
                void marchersAndPages;
                const b = await beatIds(db);
                await addCameraCut({ db, beatId: b[4]!, cameraId: "a" });
                await deleteBeats({ db, beatIds: new Set([b[4]!]) });
                expect(await lane(db)).toEqual([[b[5], "a"]]);
                expect(await topStepIsCameraLaneOnly(db, "undo")).toBe(false);
                await performUndo(db);
                expect(await topStepIsCameraLaneOnly(db, "redo")).toBe(false);
            },
        );
    });

    describe("addCameraCut", () => {
        testWithHistory(
            "makes the sequence with the first cut, in one undo step",
            async ({ db, marchersAndPages, expectNumberOfChanges }) => {
                void marchersAndPages;
                const b = await beatIds(db);
                expect(await getCameraCuts({ db })).toEqual([]);
                const id = await addCameraCut({
                    db,
                    beatId: b[4]!,
                    cameraId: "pressBox",
                });
                expect(id).toBeTypeOf("number");
                expect(await lane(db)).toEqual([[b[4], "pressBox"]]);
                const sequences = await db
                    .select()
                    .from(schema.cinema_sequences)
                    .all();
                expect(sequences).toHaveLength(1);
                await expectNumberOfChanges.test(db, 1);
            },
        );

        testWithHistory(
            "reads cuts in show order, all in one sequence",
            async ({ db, marchersAndPages, expectNumberOfChanges }) => {
                void marchersAndPages;
                const b = await beatIds(db);
                await addCameraCut({ db, beatId: b[6]!, cameraId: "c" });
                await addCameraCut({ db, beatId: b[0]!, cameraId: "a" });
                await addCameraCut({ db, beatId: b[3]!, cameraId: "b" });
                expect(await lane(db)).toEqual([
                    [b[0], "a"],
                    [b[3], "b"],
                    [b[6], "c"],
                ]);
                expect(
                    await db.select().from(schema.cinema_sequences).all(),
                ).toHaveLength(1);
                await expectNumberOfChanges.test(db, 3);
            },
        );

        testWithHistory(
            "changes the camera of a cut already on the beat; the same camera adds no undo step",
            async ({ db, marchersAndPages, expectNumberOfChanges }) => {
                void marchersAndPages;
                const b = await beatIds(db);
                const first = await addCameraCut({
                    db,
                    beatId: b[2]!,
                    cameraId: "a",
                });
                const again = await addCameraCut({
                    db,
                    beatId: b[2]!,
                    cameraId: "b",
                });
                expect(again).toBe(first);
                expect(await lane(db)).toEqual([[b[2], "b"]]);
                await addCameraCut({ db, beatId: b[2]!, cameraId: "b" });
                await expectNumberOfChanges.test(db, 2);
            },
        );

        it("writes file version 25 with the first cut, not before", async ({
            db,
            marchersAndPages,
        }) => {
            void marchersAndPages;
            await db.run(sql.raw("PRAGMA user_version = 8"));
            const b = await beatIds(db);
            expect(await fileVersion(db)).toBe(8);
            await addCameraCut({ db, beatId: b[1]!, cameraId: "a" });
            expect(await fileVersion(db)).toBe(25);
            // Not lowered when the last cut goes
            const [cut] = await getCameraCuts({ db });
            await deleteCameraCut({ db, cutId: cut!.id });
            expect(await fileVersion(db)).toBe(25);
        });
    });

    describe("moveCameraCut", () => {
        testWithHistory(
            "moves a cut to another beat; the one moved wins where it lands",
            async ({ db, marchersAndPages, expectNumberOfChanges }) => {
                void marchersAndPages;
                const b = await beatIds(db);
                const a = await addCameraCut({
                    db,
                    beatId: b[1]!,
                    cameraId: "a",
                });
                await addCameraCut({ db, beatId: b[5]!, cameraId: "b" });
                await moveCameraCut({ db, cutId: a!, beatId: b[3]! });
                expect(await lane(db)).toEqual([
                    [b[3], "a"],
                    [b[5], "b"],
                ]);
                await moveCameraCut({ db, cutId: a!, beatId: b[5]! });
                expect(await lane(db)).toEqual([[b[5], "a"]]);
                // Onto its own beat: nothing to do, no undo step
                await moveCameraCut({ db, cutId: a!, beatId: b[5]! });
                await expectNumberOfChanges.test(db, 4);
            },
        );

        testWithHistory(
            "stores the counts up to a beat past the last one, in the same undo step",
            async ({ db, marchersAndPages, expectNumberOfChanges }) => {
                void marchersAndPages;
                const before = await beatIds(db);
                const measures = async () =>
                    (await db.select().from(schema.measures).all()).length;
                const measuresBefore = await measures();
                const a = await addCameraCut({
                    db,
                    beatId: before[1]!,
                    cameraId: "a",
                });
                const to = endlessIdOf(before.length + 7);
                await moveCameraCut({ db, cutId: a!, beatId: to });
                const after = await beatIds(db);
                expect(after).toHaveLength(before.length + 8);
                expect(await lane(db)).toEqual([[after.at(-1), "a"]]);
                expect(await measures()).toBeGreaterThan(measuresBefore);
                // The same drop again, asked for before the app read the counts: no undo step
                await moveCameraCut({ db, cutId: a!, beatId: to });
                // Another cut dropped there names the count as it was too, and wins
                const b = await addCameraCut({
                    db,
                    beatId: before[2]!,
                    cameraId: "b",
                });
                await moveCameraCut({ db, cutId: b!, beatId: to });
                expect(await lane(db)).toEqual([[after.at(-1), "b"]]);
                expect(await beatIds(db)).toEqual(after);
                await performUndo(db);
                await performUndo(db);
                await performUndo(db);
                expect(await lane(db)).toEqual([[before[1], "a"]]);
                expect(await beatIds(db)).toEqual(before);
                expect(await measures()).toBe(measuresBefore);
                await performRedo(db);
                expect(await lane(db)).toEqual([[after.at(-1), "a"]]);
                expect(await beatIds(db)).toEqual(after);
                await performRedo(db);
                await performRedo(db);
                expect(await lane(db)).toEqual([[after.at(-1), "b"]]);
                // Two cuts added and two moved, back and forth
                await expectNumberOfChanges.test(db, 4);
            },
        );
    });

    describe("setCameraCutCamera and deleteCameraCut", () => {
        testWithHistory(
            "change a cut's camera and delete it, each one undo step",
            async ({ db, marchersAndPages, expectNumberOfChanges }) => {
                void marchersAndPages;
                const b = await beatIds(db);
                const a = await addCameraCut({
                    db,
                    beatId: b[2]!,
                    cameraId: "a",
                });
                await setCameraCutCamera({ db, cutId: a!, cameraId: "view-2" });
                expect(await lane(db)).toEqual([[b[2], "view-2"]]);
                // The same camera: no undo step
                await setCameraCutCamera({ db, cutId: a!, cameraId: "view-2" });
                await deleteCameraCut({ db, cutId: a! });
                expect(await lane(db)).toEqual([]);
                // A cut that isn't there: no undo step
                await deleteCameraCut({ db, cutId: a! });
                await expectNumberOfChanges.test(db, 3);
            },
        );
    });

    describe("setCameraCutTransition", () => {
        testWithHistory(
            "sets a cut's transition and length, each one undo step; a cut stores no length",
            async ({ db, marchersAndPages, expectNumberOfChanges }) => {
                void marchersAndPages;
                const b = await beatIds(db);
                const a = await addCameraCut({
                    db,
                    beatId: b[2]!,
                    cameraId: "a",
                });
                const read = async () =>
                    (await getCameraCuts({ db })).map((c) => [
                        c.transition,
                        c.transitionCounts,
                    ]);
                expect(await read()).toEqual([["cut", null]]);
                await setCameraCutTransition({
                    db,
                    cutId: a!,
                    transition: "crossfade",
                });
                expect(await read()).toEqual([["crossfade", 2]]);
                await setCameraCutTransition({
                    db,
                    cutId: a!,
                    transition: "crossfade",
                    counts: 4,
                });
                expect(await read()).toEqual([["crossfade", 4]]);
                // The same again: no undo step
                await setCameraCutTransition({
                    db,
                    cutId: a!,
                    transition: "crossfade",
                    counts: 4,
                });
                await setCameraCutTransition({
                    db,
                    cutId: a!,
                    transition: "cut",
                });
                expect(await read()).toEqual([["cut", null]]);
                await expectNumberOfChanges.test(db, 4);
            },
        );
    });

    describe("beat edits", () => {
        it("keeps cuts on their beats when counts change elsewhere", async ({
            db,
            marchersAndPages,
        }) => {
            void marchersAndPages;
            const b = await beatIds(db);
            await addCameraCut({ db, beatId: b[4]!, cameraId: "a" });
            // A count before it goes: the cut stays on its own beat, now one count earlier
            await deleteBeats({ db, beatIds: new Set([b[2]!]) });
            expect(await lane(db)).toEqual([[b[4], "a"]]);
        });

        it("carries a cut on a deleted beat to the next beat, in the deletion's undo step", async ({
            db,
            marchersAndPages,
        }) => {
            void marchersAndPages;
            const b = await beatIds(db);
            await addCameraCut({ db, beatId: b[2]!, cameraId: "a" });
            await addCameraCut({ db, beatId: b[6]!, cameraId: "b" });
            await deleteBeats({ db, beatIds: new Set([b[2]!, b[3]!]) });
            expect(await lane(db)).toEqual([
                [b[4], "a"],
                [b[6], "b"],
            ]);
            await performUndo(db);
            expect(await lane(db)).toEqual([
                [b[2], "a"],
                [b[6], "b"],
            ]);
        });

        it("lets the later cut win where two land on one beat", async ({
            db,
            marchersAndPages,
        }) => {
            void marchersAndPages;
            const b = await beatIds(db);
            await addCameraCut({ db, beatId: b[2]!, cameraId: "a" });
            await addCameraCut({ db, beatId: b[3]!, cameraId: "b" });
            await addCameraCut({ db, beatId: b[4]!, cameraId: "c" });
            await deleteBeats({ db, beatIds: new Set([b[2]!, b[3]!]) });
            // Both carried onto b[4], where c already is: c is the latest
            expect(await lane(db)).toEqual([[b[4], "c"]]);
        });

        it("deletes a cut with no beat after it", async ({
            db,
            marchersAndPages,
        }) => {
            void marchersAndPages;
            const b = await beatIds(db);
            const last = b[b.length - 1]!;
            await addCameraCut({ db, beatId: last, cameraId: "a" });
            await deleteBeats({ db, beatIds: new Set([last]) });
            expect(await lane(db)).toEqual([]);
        });

        it("moves cuts to the nearest new beat when beats are replaced", async ({
            db,
            marchersAndPages,
        }) => {
            void marchersAndPages;
            const b = await beatIds(db);
            await addCameraCut({ db, beatId: b[3]!, cameraId: "a" });
            await transactionWithHistory(db, "replace", async (tx) => {
                await remapCameraCutsOntoReplacementBeatsInTransaction({
                    tx,
                    beatIds: new Set([b[3]!]),
                });
                await tx
                    .delete(schema.beats)
                    .where(sql`id = ${b[3]!}`)
                    .run();
            });
            // Moved to the new beat at its time (here the replacement timeline's), not lost
            const cuts = await getCameraCuts({ db });
            expect(cuts).toHaveLength(1);
            expect(cuts[0]!.beatId).not.toBe(b[3]);
        });
    });
});

describe("planCameraCutCarry", () => {
    const landing =
        (map: Record<number, { to: number; at: number }>) => (beatId: number) =>
            map[beatId] ?? null;

    unit("keeps the latest of several shots landing on one beat", () => {
        expect(
            planCameraCutCarry(
                [
                    { id: 1, sequenceId: 1, beatId: 10 },
                    { id: 2, sequenceId: 1, beatId: 11 },
                ],
                [],
                landing({ 10: { to: 12, at: 0 }, 11: { to: 12, at: 1 } }),
            ),
        ).toEqual({ moved: [{ cutId: 2, toBeatId: 12 }], dropped: [1] });
    });

    unit(
        "keeps a shot already on the beat, and lands shots of other sequences apart",
        () => {
            expect(
                planCameraCutCarry(
                    [
                        { id: 1, sequenceId: 1, beatId: 10 },
                        { id: 2, sequenceId: 2, beatId: 10 },
                    ],
                    [{ sequenceId: 1, beatId: 12 }],
                    landing({ 10: { to: 12, at: 0 } }),
                ),
            ).toEqual({ moved: [{ cutId: 2, toBeatId: 12 }], dropped: [1] });
        },
    );

    unit("drops a shot with nowhere to go", () => {
        expect(
            planCameraCutCarry(
                [{ id: 1, sequenceId: 1, beatId: 10 }],
                [],
                () => null,
            ),
        ).toEqual({ moved: [], dropped: [1] });
    });
});
