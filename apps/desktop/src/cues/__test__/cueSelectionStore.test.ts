// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import {
    pickedCueIn,
    pickedCuesIn,
    useCueSelectionStore,
} from "../cueSelectionStore";

const cue = (id: number, createdAt: string) => ({ id, createdAt });

describe("the picked cue (#992)", () => {
    afterEach(() => useCueSelectionStore.getState().pick(null));

    it("is the cue with its id and creation time", () => {
        useCueSelectionStore.getState().pick(cue(3, "2026-11-20 10:00:00"));
        const pick = useCueSelectionStore.getState();
        expect(
            pickedCueIn(
                [cue(2, "2026-11-20 09:00:00"), cue(3, "2026-11-20 10:00:00")],
                pick,
            ),
        ).toEqual(cue(3, "2026-11-20 10:00:00"));
    });

    // Ids are per file: another show's cue 3 isn't the one that was picked
    it("is none in another show whose cue has the same id", () => {
        useCueSelectionStore.getState().pick(cue(3, "2026-11-20 10:00:00"));
        const pick = useCueSelectionStore.getState();
        expect(pickedCueIn([cue(3, "2026-11-22 16:30:00")], pick)).toBeNull();
    });

    it("is none once the cue is gone (deleted or undone)", () => {
        useCueSelectionStore.getState().pick(cue(3, "2026-11-20 10:00:00"));
        expect(
            pickedCueIn([cue(1, "x")], useCueSelectionStore.getState()),
        ).toBeNull();
    });

    it("is none when nothing is picked", () => {
        expect(
            pickedCueIn([cue(1, "x")], useCueSelectionStore.getState()),
        ).toBeNull();
    });
});

describe("who a change to the picked cue is for (UI-30)", () => {
    afterEach(() => useCueSelectionStore.getState().pick(null));
    const { pick, setScope } = useCueSelectionStore.getState();
    const scope = () => useCueSelectionStore.getState().scope;

    it("starts on only the selected", () => {
        pick(cue(3, "a"));
        expect(scope()).toBe("only");
    });

    it("keeps the choice while the same cue stays picked", () => {
        pick(cue(3, "a"));
        setScope("all");
        pick(cue(3, "a"));
        expect(scope()).toBe("all");
    });

    it("goes back to only the selected with each newly picked cue, and with none", () => {
        pick(cue(3, "a"));
        setScope("all");
        pick(cue(4, "a"));
        expect(scope()).toBe("only");
        setScope("all");
        // Another show's cue with the same id is another cue
        pick(cue(4, "b"));
        expect(scope()).toBe("only");
        setScope("all");
        pick(null);
        expect(scope()).toBe("only");
    });
});

describe("several cues picked at once (UI-32)", () => {
    afterEach(() => useCueSelectionStore.getState().pick(null));
    const { pick, pickAlike, keepAlike, setScope } =
        useCueSelectionStore.getState();
    const state = () => useCueSelectionStore.getState();
    const show = [cue(1, "a"), cue(2, "a"), cue(3, "a"), cue(4, "a")];
    const ids = () => pickedCuesIn(show, state()).map((c) => c.id);

    it("keeps the cue picked first as the lead, and the others with it", () => {
        pickAlike(cue(3, "a"), [cue(1, "a"), cue(4, "a")]);
        expect(state().cueId).toBe(3);
        expect(state().alike).toEqual([cue(1, "a"), cue(4, "a")]);
        // The lead first, then the others in the show's order
        expect(ids()).toEqual([3, 1, 4]);
        // The lead alone is still the picked cue everything else reads
        expect(pickedCueIn(show, state())).toEqual(cue(3, "a"));
    });

    it("never counts the lead twice, or another cue twice", () => {
        pickAlike(cue(3, "a"), [cue(3, "a"), cue(1, "a"), cue(1, "a")]);
        expect(state().alike).toEqual([cue(1, "a")]);
        expect(ids()).toEqual([3, 1]);
    });

    it("is one cue when there are no others", () => {
        pickAlike(cue(3, "a"), []);
        expect(state().alike).toEqual([]);
        expect(ids()).toEqual([3]);
    });

    it("is cleared by any new single pick, the same cue's included, and by Done", () => {
        pickAlike(cue(3, "a"), [cue(1, "a")]);
        pick(cue(2, "a"));
        expect(state().alike).toEqual([]);
        expect(ids()).toEqual([2]);
        pickAlike(cue(3, "a"), [cue(1, "a")]);
        pick(cue(3, "a"));
        expect(ids()).toEqual([3]);
        pickAlike(cue(3, "a"), [cue(1, "a")]);
        pick(null);
        expect(state().alike).toEqual([]);
        expect(ids()).toEqual([]);
    });

    it("is none once the lead is gone, whoever else was picked", () => {
        pickAlike(cue(9, "a"), [cue(1, "a"), cue(2, "a")]);
        expect(ids()).toEqual([]);
    });

    it("leaves out a cue that is gone, or another show's with the same id", () => {
        pickAlike(cue(3, "a"), [cue(1, "a"), cue(2, "b"), cue(8, "a")]);
        expect(ids()).toEqual([3, 1]);
    });

    it("drops the others that are no longer in the show, and keeps the rest", () => {
        pickAlike(cue(3, "a"), [cue(1, "a"), cue(2, "a")]);
        keepAlike([cue(2, "a"), cue(3, "a")]);
        expect(state().alike).toEqual([cue(2, "a")]);
        expect(state().cueId).toBe(3);
        // Nothing gone: the same list, so nothing draws again
        const before = state().alike;
        keepAlike(show);
        expect(state().alike).toBe(before);
        keepAlike([cue(3, "a")]);
        expect(state().alike).toEqual([]);
    });

    it("keeps who a change is for while the lead stays, and starts over with a new lead", () => {
        pick(cue(3, "a"));
        setScope("all");
        pickAlike(cue(3, "a"), [cue(1, "a")]);
        expect(state().scope).toBe("all");
        pickAlike(cue(1, "a"), [cue(3, "a")]);
        expect(state().scope).toBe("only");
    });
});
