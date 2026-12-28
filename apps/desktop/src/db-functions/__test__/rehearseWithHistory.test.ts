import { expect } from "vitest";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { getTestWithHistory } from "@/test/history";
import {
    afterHistoryCommit,
    calculateHistorySize,
    rehearseWithHistory,
} from "../history";
import type { DbTransaction } from "../types";

const props = (db: DbConnection | DbTransaction) =>
    db.select().from(schema.utility).all();

/** An edit: a page length that isn't the default */
const write = (tx: DbTransaction) =>
    tx
        .insert(schema.utility)
        .values({ id: 0, last_page_counts: 13 })
        .onConflictDoUpdate({
            target: schema.utility.id,
            set: { last_page_counts: 13 },
        })
        .run();

describeDbTests("rehearseWithHistory", (baseIt) => {
    const it = getTestWithHistory(baseIt, [schema.utility]);

    it("returns what the edit returns, and keeps nothing of it", async ({
        db,
    }) => {
        const before = await props(db);
        const size = await calculateHistorySize(db);
        let committed = 0;
        const result = await rehearseWithHistory(db, "test", async (tx) => {
            afterHistoryCommit(() => committed++);
            await write(tx);
            return (await props(tx))[0]?.last_page_counts;
        });
        expect(result).toBe(13);
        expect(await props(db)).toEqual(before);
        expect(await calculateHistorySize(db)).toEqual(size);
        expect(committed).toBe(0);
    });

    it("throws what the edit throws, and when it's canceled", async ({
        db,
    }) => {
        await expect(
            rehearseWithHistory(db, "test", async () => {
                throw new Error("refused");
            }),
        ).rejects.toThrow("refused");
        const cancel = new AbortController();
        await expect(
            rehearseWithHistory(
                db,
                "test",
                async (tx) => {
                    await write(tx);
                    cancel.abort(new Error("hung up"));
                },
                { signal: cancel.signal },
            ),
        ).rejects.toThrow("hung up");
    });
});
