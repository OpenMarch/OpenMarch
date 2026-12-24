import { describe, expect } from "vitest";
import { inArray } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { RESET_PERSON } from "@/view3d/core/marchers/person";
import { performRedo, performUndo } from "../history";
import { createMarchers, deleteMarchers } from "../marcher";
import { getPeople, updatePeople } from "../view3dPeople";

const guards = async (db: DbConnection) =>
    (
        await createMarchers({
            db,
            newMarchers: [901, 902].map((drill_order) => ({
                section: "Color Guard",
                drill_prefix: "ZZ",
                drill_order,
            })),
        })
    ).map((m) => m.id);

describeDbTests("view3dPeople", (it) => {
    describe("updatePeople", () => {
        it("keeps what was picked, for each performer", async ({ db }) => {
            const [a, b] = await guards(db);
            await updatePeople({
                db,
                change: [
                    { marcherId: a, patch: { hairStyle: "braid" } },
                    { marcherId: b, patch: { seed: 7 } },
                ],
            });
            await updatePeople({
                db,
                change: [{ marcherId: a, patch: { skinTone: 4 } }],
            });
            expect(await getPeople({ db })).toEqual({
                [a]: { hairStyle: "braid", skinTone: 4 },
                [b]: { seed: 7 },
            });
        });

        it("leaves no row once everything is automatic again", async ({
            db,
        }) => {
            const [a] = await guards(db);
            await updatePeople({
                db,
                change: [{ marcherId: a, patch: { height: 90, seed: 3 } }],
            });
            await updatePeople({
                db,
                change: [{ marcherId: a, patch: RESET_PERSON }],
            });
            expect(await getPeople({ db })).toEqual({});
        });

        it("keeps what a later build stored", async ({ db }) => {
            const [a] = await guards(db);
            await db.insert(schema.view3d_people).values({
                marcher_id: a,
                json_data: '{"glasses":"round","hairStyle":"mohawk"}',
            });
            await updatePeople({
                db,
                change: [{ marcherId: a, patch: { build: "slim" } }],
            });
            expect(await getPeople({ db })).toEqual({ [a]: { build: "slim" } });
            const row = await db
                .select()
                .from(schema.view3d_people)
                .where(inArray(schema.view3d_people.marcher_id, [a]))
                .get();
            expect(JSON.parse(row!.json_data).glasses).toBe("round");
        });

        it("skips performers who are gone, and refuses a bad pick", async ({
            db,
        }) => {
            await updatePeople({
                db,
                change: [{ marcherId: 99_999, patch: { height: 95 } }],
            });
            expect(await getPeople({ db })).toEqual({});
            await expect(
                updatePeople({
                    db,
                    change: [{ marcherId: 1, patch: { height: 300 } }],
                }),
            ).rejects.toThrow();
        });
    });

    describe("history", () => {
        it("undoes one change for many performers at once", async ({ db }) => {
            const [a, b] = await guards(db);
            await updatePeople({
                db,
                change: [a, b].map((marcherId) => ({
                    marcherId,
                    patch: { hairStyle: "lowBun" as const },
                })),
            });
            await performUndo(db);
            expect(await getPeople({ db })).toEqual({});
            await performRedo(db);
            expect(Object.keys(await getPeople({ db }))).toHaveLength(2);
        });

        it("a deleted performer's picks go, and undo brings both back", async ({
            db,
        }) => {
            const [a] = await guards(db);
            await updatePeople({
                db,
                change: [{ marcherId: a, patch: { hairColor: "copper" } }],
            });
            await deleteMarchers({ db, marcherIds: new Set([a]) });
            expect(await getPeople({ db })).toEqual({});
            await performUndo(db);
            expect(await getPeople({ db })).toEqual({
                [a]: { hairColor: "copper" },
            });
        });
    });
});
