import { describe, expect, it } from "vitest";
import { copyChange, planCopy } from "../copyLooks";
import { defaultPerformerBody } from "../looks";
import { patchPerson, type PersonPicks } from "../person";

const here = (id: number, drillNumber: string, picks: PersonPicks = {}) => ({
    id,
    drillNumber,
    picks,
});
const there = (id: number, drillNumber: string, picks?: PersonPicks) => ({
    id,
    drillNumber,
    picks: picks ? JSON.stringify(picks) : null,
});
/** What a performer's picks are after `planCopy`'s change is stored. */
const copied = (
    mine: ReturnType<typeof here>,
    theirs: ReturnType<typeof there>,
) => {
    const [change] = copyChange(planCopy([mine], [theirs]).changes);
    return patchPerson(mine.picks, change.patch);
};

describe("copying looks", () => {
    it("draws the same person under another marcher ID", () => {
        for (let id = 1; id <= 200; id++) {
            const picks: PersonPicks = id % 3 ? {} : { hairStyle: "highPony" };
            const mine = here(id + 1000, `G${id}`, { build: "slim" });
            const after = copied(mine, there(id, `G${id}`, picks));
            const look = { varyHeight: true };
            expect(
                defaultPerformerBody(mine.id, { ...look, picks: after }),
            ).toEqual(defaultPerformerBody(id, { ...look, picks }));
        }
    });

    it("copies a shuffled look, and drops a roll that isn't needed", () => {
        expect(copied(here(5, "G1"), there(9, "G1", { seed: 77 }))).toEqual({
            seed: 77,
        });
        expect(copied(here(5, "G1", { seed: 3 }), there(5, "G1"))).toEqual({});
    });

    it("matches by drill number, and says who is the same or not there", () => {
        const plan = planCopy(
            [
                here(1, "G1"),
                here(2, "G2", { seed: 8 }),
                here(3, "G3"),
                here(4, "G4", { build: "full" }),
            ],
            [there(1, "G1"), there(8, "G2"), there(6, "G4"), there(3, "T3")],
        );
        expect(plan.same).toEqual([1, 2]);
        expect(plan.missing).toEqual([3]);
        expect(plan.changes).toEqual([
            { id: 4, after: { seed: 6 }, edited: true },
        ]);
    });

    it("reads picks it can't use as automatic", () => {
        const [row] = planCopy(
            [here(1, "G1")],
            [{ id: 2, drillNumber: "G1", picks: '{"build":"giant"' }],
        ).changes;
        expect(row.after).toEqual({ seed: 2 });
    });
});
