import { describe, expect, onTestFinished } from "vitest";
import { eq } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    createBeatsInTransaction,
    createPages,
    newNotesTyping,
    onSavePendingTyping,
    performHistoryAction,
    runAgentStep,
    undoAgentStep,
    transactionWithHistory,
    updatePageNotes,
    updatePages,
    updatePagesInTransaction,
} from "@/db-functions";
import { getUndoStackLength, performRedo, performUndo } from "../history";

/** Page notes are saved as they are typed (#1328), as one undo step per stretch of typing */
describeDbTests("updatePageNotes", (it) => {
    const setUp = async (db: DbConnection) => {
        const beats = await transactionWithHistory(db, "beats", (tx) =>
            createBeatsInTransaction({
                tx,
                newBeats: [1, 2, 3].map(() => ({
                    duration: 0.5,
                    include_in_measure: true,
                })),
            }),
        );
        const [one, two] = await createPages({
            db,
            newPages: beats
                .slice(1)
                .map(({ id }) => ({ start_beat: id, is_subset: false })),
        });
        await updatePages({
            db,
            modifiedPages: [{ id: one.id, notes: "before" }],
        });
        return { one: one.id, two: two.id };
    };
    const notesOf = async (db: DbConnection, id: number) =>
        (
            await db
                .select({ notes: schema.pages.notes })
                .from(schema.pages)
                .where(eq(schema.pages.id, id))
                .get()
        )?.notes;

    it("undoes every save of one stretch of typing at once, and redoes them", async ({
        db,
    }) => {
        const { one } = await setUp(db);
        const typing = newNotesTyping(one);
        for (const notes of ["a", "ab", "abc"])
            await updatePageNotes({ db, notes, typing });
        await performUndo(db);
        expect(await notesOf(db, one)).toBe("before");
        await performRedo(db);
        expect(await notesOf(db, one)).toBe("abc");
        // Still the same step, so typing on joins it
        await updatePageNotes({ db, notes: "abcd", typing });
        await performUndo(db);
        expect(await notesOf(db, one)).toBe("before");
    });

    it("joins a save asked for while the first one is still running", async ({
        db,
    }) => {
        const { one } = await setUp(db);
        const typing = newNotesTyping(one);
        const length = await getUndoStackLength(db);
        await Promise.all(
            ["a", "ab"].map((notes) => updatePageNotes({ db, notes, typing })),
        );
        expect(await notesOf(db, one)).toBe("ab");
        expect(await getUndoStackLength(db)).toBe(length + 1);
    });

    it("makes a new step after another edit, and leaves that edit alone", async ({
        db,
    }) => {
        const { one, two } = await setUp(db);
        const typing = newNotesTyping(one);
        await updatePageNotes({ db, notes: "a", typing });
        await updatePageNotes({
            db,
            notes: "two",
            typing: newNotesTyping(two),
        });
        for (const notes of ["ab", "abc"])
            await updatePageNotes({ db, notes, typing });
        await performUndo(db);
        expect(await notesOf(db, one)).toBe("a");
        expect(await notesOf(db, two)).toBe("two");
        await performUndo(db);
        expect(await notesOf(db, two)).toBe(null);
        await performUndo(db);
        expect(await notesOf(db, one)).toBe("before");
    });

    it("keeps the newest text when an older save can't join its step any more", async ({
        db,
    }) => {
        const { one, two } = await setUp(db);
        const typing = newNotesTyping(one);
        await updatePageNotes({ db, notes: "a", typing });
        await updatePages({ db, modifiedPages: [{ id: two, notes: "two" }] });
        // The box left and typed in again before the first of these is in
        await Promise.all([
            updatePageNotes({ db, notes: "ab", typing }),
            updatePageNotes({ db, notes: "abc", typing: newNotesTyping(one) }),
        ]);
        expect(await notesOf(db, one)).toBe("abc");
        await performUndo(db);
        expect(await notesOf(db, one)).toBe("ab");
    });

    describe("with typing not saved yet", () => {
        /** The notes box: `text` is saved when asked for, and once */
        const typed = (db: DbConnection, id: number, text: string) => {
            let pending = true;
            const stop = onSavePendingTyping(() => {
                if (!pending) return null;
                pending = false;
                return updatePageNotes({
                    db,
                    notes: text,
                    typing: newNotesTyping(id),
                });
            });
            onTestFinished(stop);
        };

        it("doesn't hold up later edits when what follows the save never ends", async ({
            db,
        }) => {
            const { one, two } = await setUp(db);
            let pending = true;
            onTestFinished(
                onSavePendingTyping(() => {
                    if (!pending) return null;
                    pending = false;
                    // A failed read of the pages waits for the window to show again
                    return updatePageNotes({
                        db,
                        notes: "typed",
                        typing: newNotesTyping(one),
                    }).then(() => new Promise(() => {}));
                }),
            );
            const undo = performHistoryAction("undo", db);
            await updatePages({
                db,
                modifiedPages: [{ id: two, notes: "later edit" }],
            });
            await undo;
            expect(await notesOf(db, one)).toBe("before");
            expect(await notesOf(db, two)).toBe("later edit");
        });

        const agentNotes = (db: DbConnection, id: number) =>
            runAgentStep(
                db,
                "agentNotes",
                (tx) =>
                    updatePagesInTransaction({
                        modifiedPages: [{ id, notes: "agent" }],
                        tx,
                    }),
                { agent: "Claude Desktop", label: "Write the notes" },
            );

        it("undoes the typing, not the edit before it, and can redo it", async ({
            db,
        }) => {
            const { one } = await setUp(db);
            typed(db, one, "typed");
            await performHistoryAction("undo", db);
            expect(await notesOf(db, one)).toBe("before");
            await performHistoryAction("redo", db);
            expect(await notesOf(db, one)).toBe("typed");
        });

        it("redoes nothing over the typing", async ({ db }) => {
            const { one } = await setUp(db);
            await performHistoryAction("undo", db);
            typed(db, one, "typed");
            const { nothingToDo } = await performHistoryAction("redo", db);
            expect(nothingToDo).toBe(true);
            expect(await notesOf(db, one)).toBe("typed");
        });

        it("undoes the typing, not an edit made right after the undo", async ({
            db,
        }) => {
            const { one, two } = await setUp(db);
            typed(db, one, "typed");
            const undo = performHistoryAction("undo", db);
            const edit = updatePages({
                db,
                modifiedPages: [{ id: two, notes: "later edit" }],
            });
            await Promise.all([undo, edit]);
            expect(await notesOf(db, one)).toBe("before");
            expect(await notesOf(db, two)).toBe("later edit");
        });

        it("undoes the edit before the typing when the typing can't be saved", async ({
            db,
        }) => {
            const { one, two } = await setUp(db);
            typed(db, -1, "typed");
            const undo = performHistoryAction("undo", db);
            const edit = updatePages({
                db,
                modifiedPages: [{ id: two, notes: "later edit" }],
            });
            await Promise.all([undo, edit]);
            expect(await notesOf(db, one)).toBe(null);
            expect(await notesOf(db, two)).toBe("later edit");
        });

        it("undoes an agent's step, not refusing it for an edit made right after", async ({
            db,
        }) => {
            const { one, two } = await setUp(db);
            const { step } = await agentNotes(db, two);
            typed(db, -1, "typed");
            const undo = undoAgentStep(db, step);
            const edit = updatePages({
                db,
                modifiedPages: [{ id: one, notes: "later edit" }],
            });
            expect(await undo).toMatchObject({ ok: true });
            await edit;
            expect(await notesOf(db, two)).toBe(null);
            expect(await notesOf(db, one)).toBe("later edit");
        });

        it("doesn't save the typing for an agent's undo of a step that isn't there", async ({
            db,
        }) => {
            const { one } = await setUp(db);
            typed(db, one, "typed");
            expect(await undoAgentStep(db, "no such step")).toEqual({
                ok: false,
                code: "unknown_step",
            });
            expect(await notesOf(db, one)).toBe("before");
        });

        it("refuses an agent's undo of a step the typing came after", async ({
            db,
        }) => {
            const { one, two } = await setUp(db);
            const { step } = await agentNotes(db, two);
            typed(db, one, "typed");
            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "not_newest_step",
            });
            expect(await notesOf(db, one)).toBe("typed");
            expect(await notesOf(db, two)).toBe("agent");
        });
    });

    it("makes a new step for what is typed after an undo", async ({ db }) => {
        const { one } = await setUp(db);
        const typing = newNotesTyping(one);
        await updatePageNotes({ db, notes: "a", typing });
        await performUndo(db);
        await updatePageNotes({ db, notes: "ab", typing });
        await updatePageNotes({ db, notes: "abc", typing });
        expect(await notesOf(db, one)).toBe("abc");
        await performUndo(db);
        expect(await notesOf(db, one)).toBe("before");
    });

    it("saves the next time when the first save failed", async ({ db }) => {
        const { one } = await setUp(db);
        const typing = newNotesTyping(-1);
        await expect(
            updatePageNotes({ db, notes: "a", typing }),
        ).rejects.toThrow();
        const retry = { ...typing, pageId: one };
        await updatePageNotes({ db, notes: "ab", typing: retry });
        expect(await notesOf(db, one)).toBe("ab");
        await performUndo(db);
        expect(await notesOf(db, one)).toBe("before");
    });
});
