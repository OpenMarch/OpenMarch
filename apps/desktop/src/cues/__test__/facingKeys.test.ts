import { describe, expect, it } from "vitest";
import {
    cuesToMove,
    keyIsSelected,
    keyTargetIn,
    keyWithCues,
    nudgedCount,
    parseMoveCount,
    rovingIndex,
    useFacingKeyStore,
} from "../facingKeys";
import { useCueSelectionStore } from "../cueSelectionStore";

describe("the keyframe row's roving focus (#1381)", () => {
    it("steps with the arrows, jumps with Home and End, and stops at the ends", () => {
        expect(rovingIndex("ArrowRight", 1, 4)).toBe(2);
        expect(rovingIndex("ArrowLeft", 1, 4)).toBe(0);
        expect(rovingIndex("ArrowLeft", 0, 4)).toBe(0);
        expect(rovingIndex("ArrowRight", 3, 4)).toBe(3);
        expect(rovingIndex("Home", 2, 4)).toBe(0);
        expect(rovingIndex("End", 0, 4)).toBe(3);
    });

    it("leaves other keys alone, and has nowhere to go in an empty row", () => {
        expect(rovingIndex("Enter", 1, 4)).toBeNull();
        expect(rovingIndex("ArrowUp", 1, 4)).toBeNull();
        expect(rovingIndex("ArrowRight", 0, 0)).toBeNull();
    });
});

describe("a diamond's selected state", () => {
    it("is selected when everyone who changes there is, and never with nobody selected", () => {
        const key = { marcherIds: [1, 2] };
        expect(keyIsSelected(key, new Set([1, 2, 3]))).toBe(true);
        expect(keyIsSelected(key, new Set([1]))).toBe(false);
        expect(keyIsSelected(key, new Set())).toBe(false);
    });
});

describe("the diamond a keyframe's cues are on", () => {
    const keys = [
        { count: 12, cueIds: [1, 2] },
        { count: 20, cueIds: [3] },
    ];
    it("finds it by any of its cues, wherever it moved", () => {
        expect(keyWithCues(keys, [2])?.count).toBe(12);
        expect(keyWithCues(keys, [3, 9])?.count).toBe(20);
        expect(keyWithCues(keys, [9])).toBeUndefined();
        expect(keyWithCues(keys, null)).toBeUndefined();
    });
});

describe("what a typed count names (Move to count…)", () => {
    // Page 3 runs counts 17 to 24
    const pageCount = (page: string, count: number) =>
        page === "3" && count >= 1 && count <= 8 ? 16 + count : null;
    const read = (text: string) =>
        parseMoveCount(text, { from: 20, last: 48, pageCount });

    it("reads a bare number as a count of the show", () => {
        expect(read("35")).toBe(35);
        expect(read(" 7 ")).toBe(7);
    });

    it("reads + and − as counts later or earlier than now", () => {
        expect(read("+2")).toBe(22);
        expect(read("-3")).toBe(17);
        expect(read("−1")).toBe(19);
        expect(read("+ 2")).toBe(22);
    });

    it("reads a page and its count in the forms people type", () => {
        expect(read("3.2")).toBe(18);
        expect(read("3:2")).toBe(18);
        expect(read("p3 c2")).toBe(18);
        expect(read("Page 3 count 2")).toBe(18);
        expect(read("page 3, count 8")).toBe(24);
    });

    it("names nothing outside the show, or what isn't a count", () => {
        expect(read("0")).toBeNull();
        expect(read("49")).toBeNull();
        expect(read("+40")).toBeNull();
        expect(read("-20")).toBeNull();
        expect(read("3.9")).toBeNull();
        expect(read("2.5x")).toBeNull();
        expect(read("")).toBeNull();
        expect(read("soon")).toBeNull();
    });
});

describe("a nudge's count", () => {
    it("moves by the step, but never off the show", () => {
        expect(nudgedCount(10, 1, 48)).toBe(11);
        expect(nudgedCount(1, -1, 48)).toBe(1);
        expect(nudgedCount(48, 1, 48)).toBe(48);
    });
});

describe("what a diamond's keyboard edits move", () => {
    const trumpets = { id: 1, marcherIds: [1, 2, 3] };
    const mellophones = { id: 2, marcherIds: [4, 5] };
    const ids = (cues: readonly { id: number }[]) => cues.map((c) => c.id);
    it("moves only the groups selected whole when some are", () => {
        expect(
            ids(cuesToMove([trumpets, mellophones], new Set([1, 2, 3]))),
        ).toEqual([1]);
    });
    it("moves everyone on it with nobody, everyone or only part of a group selected", () => {
        expect(ids(cuesToMove([trumpets, mellophones], new Set()))).toEqual([
            1, 2,
        ]);
        expect(
            ids(cuesToMove([trumpets, mellophones], new Set([1, 2, 3, 4, 5]))),
        ).toEqual([1, 2]);
        expect(ids(cuesToMove([trumpets, mellophones], new Set([1])))).toEqual([
            1, 2,
        ]);
    });
});

describe("the keyframe target (#1381 review)", () => {
    const a = { id: 1, createdAt: "2026-11-24 10:00:01" };
    const b = { id: 2, createdAt: "2026-11-24 10:00:02" };
    const reset = () => {
        useCueSelectionStore.getState().pick(null);
        useFacingKeyStore.getState().target(null);
    };

    it("names only cues of the open show, by id and creation time", () => {
        expect(keyTargetIn([a, b], [a, b])).toEqual([1, 2]);
        expect(keyTargetIn([b], [a, b])).toEqual([2]);
        // Another show: the same id, made at another time
        expect(
            keyTargetIn([{ id: 1, createdAt: "2026-12-01 09:00:00" }], [a]),
        ).toBeNull();
        expect(keyTargetIn(undefined, [a])).toBeNull();
        expect(keyTargetIn([a], null)).toBeNull();
    });

    it("lets go when a cue that isn't on it is picked in any lane", () => {
        reset();
        useFacingKeyStore.getState().target([a, b]);
        useCueSelectionStore.getState().pick(b);
        expect(useFacingKeyStore.getState().cueIds).toEqual([1, 2]);
        useCueSelectionStore.getState().pick({ id: 9, createdAt: "x" });
        expect(useFacingKeyStore.getState().cueIds).toBeNull();
        expect(useFacingKeyStore.getState().refs).toBeNull();
    });

    it("lets go of a cue with its id but from another show", () => {
        reset();
        useFacingKeyStore.getState().target([a]);
        useCueSelectionStore
            .getState()
            .pick({ id: 1, createdAt: "2026-12-01 09:00:00" });
        expect(useFacingKeyStore.getState().refs).toBeNull();
    });
});
