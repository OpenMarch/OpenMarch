import { describe, expect, it } from "vitest";
import { deleteReach, deleteWords } from "../deleteReach";

const GUARD = [1, 2, 3, 4];

describe("who Delete reaches on the picked cue (UI-43)", () => {
    it("with Only on, takes the selected out and never deletes the cue", () => {
        expect(
            deleteReach({
                picked: 1,
                cueIds: GUARD,
                selectedIds: [1],
                part: [1],
                scope: "only",
            }),
        ).toEqual({ kind: "part", ids: [1] });
    });

    it("with All on, deletes the cue and says for how many", () => {
        expect(
            deleteReach({
                picked: 1,
                cueIds: GUARD,
                selectedIds: [1],
                part: [1],
                scope: "all",
            }),
        ).toEqual({ kind: "all", count: 4 });
    });

    it("says for how many too when some of it are selected and the playhead is off the cue, where there is no switch", () => {
        expect(
            deleteReach({
                picked: 1,
                cueIds: GUARD,
                selectedIds: [1, 9],
                part: null,
                scope: "only",
            }),
        ).toEqual({ kind: "all", count: 4 });
    });

    it.each([
        ["the whole cue is selected", GUARD],
        ["more than the cue is selected", [...GUARD, 9]],
        ["nobody is selected", []],
        ["nobody of it is selected", [9]],
    ])("is a plain delete when %s", (_, selectedIds) => {
        expect(
            deleteReach({
                picked: 1,
                cueIds: GUARD,
                selectedIds,
                part: null,
                scope: "only",
            }),
        ).toEqual({ kind: "cue" });
    });

    it("is a plain delete for a cue of one performer", () => {
        expect(
            deleteReach({
                picked: 1,
                cueIds: [1],
                selectedIds: [1],
                part: null,
                scope: "only",
            }),
        ).toEqual({ kind: "cue" });
    });

    it("with several cues picked deletes them all, whoever is selected", () => {
        expect(
            deleteReach({
                picked: 3,
                cueIds: GUARD,
                selectedIds: [1],
                part: [1],
                scope: "only",
            }),
        ).toEqual({ kind: "several", count: 3 });
    });
});

describe("what Delete is called (UI-43)", () => {
    const words = (
        reach: ReturnType<typeof deleteReach> | null,
        removes = true,
    ) =>
        deleteWords({
            reach,
            removes,
            cueCount: 16,
            named: (ids) => `G${ids.join(",")}`,
            t: (key, params) =>
                `${key.replace("actions.cues.", "")}:${params?.who ?? params?.count}`,
        });

    it("says who it takes out, how many it deletes for, or how many cues", () => {
        expect(words({ kind: "part", ids: [1] })).toBe("removeWho:G1");
        expect(words({ kind: "all", count: 16 })).toBe("deleteForAll:16");
        expect(words({ kind: "several", count: 3 })).toBe("deleteCues:3");
    });
    it("is the action's own name for a plain delete, and with no cue picked", () => {
        expect(words({ kind: "cue" })).toBeUndefined();
        expect(words(null)).toBeUndefined();
    });
    it("never says it takes someone out when it cannot: the cue is then deleted for all", () => {
        expect(words({ kind: "part", ids: [1] }, false)).toBe(
            "deleteForAll:16",
        );
    });
});
