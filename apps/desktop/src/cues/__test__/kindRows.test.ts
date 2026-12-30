// @vitest-environment node
import { describe, expect, it } from "vitest";
import { VISIBLE_OFF, type CueInput } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "../showCues";
import { facingLane } from "../facing";
import {
    changeCounts,
    changeFrom,
    countToSpecBeat,
    cueReach,
    keyRow,
    type KeyRow,
} from "../kindRows";

/**
 * A band of 20 over 96 counts: Trumpets 1–8, Mellophones 9–12 and Tubas 13–16 (the Brass saved
 * group), and a Color Guard 17–20.
 */
const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);
const TRUMPETS = range(1, 8);
const MELLOPHONES = range(9, 12);
const TUBAS = range(13, 16);
const GUARD = range(17, 20);
const BRASS = [...TRUMPETS, ...MELLOPHONES, ...TUBAS];
const EVERYONE = [...BRASS, ...GUARD];
const sectionOf = (id: number) =>
    id <= 8
        ? "Trumpet"
        : id <= 12
          ? "Mellophone"
          : id <= 16
            ? "Tuba"
            : "Color Guard";
const MARCHERS = EVERYONE.map((id) => ({ id, section: sectionOf(id) }));
/** Beat 0 is the fixed zero-length first beat; beats 1–96 are the counts (ids 100–195). */
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 96 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const beatOf = (count: number) => 100 + count;

let nextId = 1;
const cue = (
    count: number,
    value: string,
    marcherIds: number[],
    extra: Partial<CueInput> = {},
): CueInput & { label?: string | null } => ({
    id: nextId++,
    type: "equipment",
    beatId: beatOf(count),
    value: value.includes(".") ? value : `builtin:equipment.${value}`,
    marcherIds,
    ...extra,
});
const stored = (cues: readonly CueInput[]): DatabaseCue[] =>
    cues.map((c) => ({
        ...c,
        settings: {},
        length: c.length ?? null,
        transition: null,
        marcherIds: [...c.marcherIds],
        label: null,
        notes: null,
        createdAt: "",
        updatedAt: "",
    }));

describe("countToSpecBeat", () => {
    it("turns counts into spec beats", () => {
        const ids = BEATS.slice(1).map((b) => b.id);
        const specOf = new Map(BEATS.map((b, i) => [b.id, i]));
        expect(countToSpecBeat(0, ids, specOf)).toBe(1);
        expect(countToSpecBeat(24, ids, specOf)).toBe(25);
        expect(countToSpecBeat(96, ids, specOf)).toBe(97);
    });
});

describe("cueReach", () => {
    const subject = new Set(TRUMPETS);
    it("says how a cue's performers meet the subject", () => {
        expect(cueReach(TRUMPETS, subject)).toBe("exact");
        expect(cueReach(BRASS, subject)).toBe("wider");
        expect(cueReach([1, 2], subject)).toBe("part");
        // Some of them and others too is still only part of them
        expect(cueReach([1, 2, 17], subject)).toBe("part");
        expect(cueReach(GUARD, subject)).toBeNull();
        expect(cueReach([], subject)).toBeNull();
    });
});

/** A Facing cue on `count` */
const turn = (count: number, to: string, marcherIds: number[]) =>
    cue(count, `builtin:facing.${to}`, marcherIds, { type: "facing" });

/** The Facing lane's one row for a selection, from the lane's own keyframes */
const keysOf = (
    cues: readonly CueInput[],
    selectedIds: readonly number[] = [],
): KeyRow => {
    const show = compileShowCues(MARCHERS, BEATS, cues);
    const lane = facingLane({
        compiled: show.compiled,
        cues: stored(cues),
        marcherIds: EVERYONE,
    });
    return keyRow({
        keys: lane.keys,
        cues: stored(cues),
        takers: EVERYONE,
        selectedIds,
    });
};
/** A row's keyframes as [count, cue ids, quiet] */
const diamonds = (row: KeyRow) =>
    row.keys.map((k) => [k.count, k.cueIds, k.quiet]);

describe("keyRow: the Facing lane's one row", () => {
    it("draws a change made for exactly the selected performers as its own diamond", () => {
        const back = turn(8, "back", TRUMPETS);
        const row = keysOf([back], TRUMPETS);
        expect(row.selected).toBe(true);
        expect(row.subject).toEqual(TRUMPETS);
        expect(diamonds(row)).toEqual([[8, [back.id], false]]);
        expect(row.keys[0]!.marcherIds).toEqual(TRUMPETS);
        expect(row.marks).toEqual([]);
    });

    it("draws a change made for more performers quiet, and says who it changes", () => {
        const back = turn(8, "back", BRASS);
        const row = keysOf([back], TRUMPETS);
        expect(diamonds(row)).toEqual([[8, [back.id], true]]);
        expect(row.keys[0]!.marcherIds).toEqual(BRASS);
    });

    it("marks a change for part of them, with no diamond", () => {
        const solo = turn(16, "back", [1, 2]);
        const row = keysOf([solo], TRUMPETS);
        expect(row.keys).toEqual([]);
        expect(row.marks).toEqual([{ count: 16, cueIds: [solo.id] }]);
    });

    it("leaves out changes that reach none of them", () => {
        const row = keysOf([turn(8, "back", GUARD)], TRUMPETS);
        expect(row.keys).toEqual([]);
        expect(row.marks).toEqual([]);
    });

    it("keeps a diamond and a mark apart on one count", () => {
        const tubas = turn(8, "back", TUBAS);
        const some = turn(8, "side1", [1, 13]);
        // Tubas 14-16 and one of the trumpets selected: the tubas' cue reaches part of them, as
        // does the pair's
        const part = keysOf([tubas, some], [2, 14, 15, 16]);
        expect(part.keys).toEqual([]);
        expect(part.marks).toEqual([{ count: 8, cueIds: [tubas.id] }]);
        // The mellophones' own change, and the pair's which reaches none of them
        const horns = turn(8, "front", MELLOPHONES);
        const row = keysOf([tubas, some, horns], MELLOPHONES);
        expect(diamonds(row)).toEqual([[8, [horns.id], false]]);
        expect(row.marks).toEqual([]);
    });

    it("leaves out selected performers who take no cue of this kind", () => {
        const back = turn(8, "back", TRUMPETS);
        const row = keysOf([back], [...TRUMPETS, 999]);
        expect(row.subject).toEqual(TRUMPETS);
        expect(diamonds(row)).toEqual([[8, [back.id], false]]);
    });

    it("draws one diamond where several cues together change all of them", () => {
        const trumpets = turn(8, "back", TRUMPETS);
        const tubas = turn(8, "side1", TUBAS);
        // Each cue reaches part of them; on the one count they change everyone selected
        const row = keysOf([trumpets, tubas], [...TRUMPETS, ...TUBAS]);
        expect(diamonds(row)).toEqual([[8, [trumpets.id, tubas.id], false]]);
        expect(row.keys[0]!.marcherIds).toEqual([...TRUMPETS, ...TUBAS]);
        expect(row.marks).toEqual([]);
        // Quiet once they change someone else too
        const wider = keysOf([trumpets, tubas], [1, 13]);
        expect(diamonds(wider)).toEqual([[8, [trumpets.id, tubas.id], true]]);
    });

    it("with nobody selected keeps every keyframe, stacked where cues share a count", () => {
        const brass = turn(8, "back", BRASS);
        const guard = turn(8, "side1", GUARD);
        const solo = turn(24, "front", [1]);
        const row = keysOf([brass, guard, solo]);
        expect(row.selected).toBe(false);
        // Everyone who turns
        expect(row.subject).toEqual([...BRASS, ...GUARD]);
        expect(diamonds(row)).toEqual([
            [8, [brass.id, guard.id], false],
            [24, [solo.id], false],
        ]);
        expect(row.keys[0]!.marcherIds).toEqual([...BRASS, ...GUARD]);
        expect(row.marks).toEqual([]);
    });
});

describe("changeCounts and changeFrom: previous and next change", () => {
    const show = compileShowCues(MARCHERS, BEATS, []);
    const cues = stored([
        cue(8, "rifle", TRUMPETS),
        turn(8, "back", BRASS),
        cue(24, VISIBLE_OFF, GUARD, { type: "visible" }),
        turn(40, "front", [1]),
    ]);
    const countsFor = (selectedIds: readonly number[]) =>
        changeCounts({ cues, countOfBeat: show.countOfBeat, selectedIds });

    it("lists where the selection's cues start, of any kind, each count once", () => {
        expect(countsFor(TRUMPETS)).toEqual([8, 40]);
        expect(countsFor(GUARD)).toEqual([24]);
        // A cue that reaches any of them counts
        expect(countsFor([1, 17])).toEqual([8, 24, 40]);
    });

    it("lists every cue with nobody selected", () => {
        expect(countsFor([])).toEqual([8, 24, 40]);
    });

    it("has no changes for performers with no cues, or a cue on a beat without a count", () => {
        expect(countsFor([999])).toEqual([]);
        expect(
            changeCounts({
                cues: [{ beatId: 1, marcherIds: [1] }],
                countOfBeat: show.countOfBeat,
                selectedIds: [],
            }),
        ).toEqual([]);
    });

    it("steps to the change before or after a count", () => {
        const counts = [8, 24, 40];
        expect(changeFrom(counts, 0, 1)).toBe(8);
        expect(changeFrom(counts, 8, 1)).toBe(24);
        expect(changeFrom(counts, 30, 1)).toBe(40);
        expect(changeFrom(counts, 30, -1)).toBe(24);
        expect(changeFrom(counts, 24, -1)).toBe(8);
    });

    it("has nowhere to go past the first and the last change", () => {
        const counts = [8, 24, 40];
        expect(changeFrom(counts, 40, 1)).toBeNull();
        expect(changeFrom(counts, 96, 1)).toBeNull();
        expect(changeFrom(counts, 8, -1)).toBeNull();
        expect(changeFrom(counts, 0, -1)).toBeNull();
        expect(changeFrom([], 12, 1)).toBeNull();
        expect(changeFrom([], 12, -1)).toBeNull();
    });
});
