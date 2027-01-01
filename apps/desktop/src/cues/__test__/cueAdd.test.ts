// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cueLibraryValue } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import {
    addEntries,
    addLanding,
    markedSpot,
    planAdd,
    TOSS_KEY,
    typedEntries,
    writtenValue,
    type AddCandidate,
    type AddEntry,
    type AddSpot,
    type AddWrite,
} from "../cueAdd";
import type { CueChoice } from "../cueChoice";
import { cuesAfterEdit } from "../cuePreview";
import { libraryGroups, offeredValues, valueKey } from "../libraryCues";
import { compileShowCues } from "../showCues";

/** Trumpets 1–2 and guard 3–8, who hold flags until a cue hands them something else */
const marchers = [
    { id: 1, section: "Trumpet" },
    { id: 2, section: "Trumpet" },
    ...[3, 4, 5, 6, 7, 8].map((id) => ({ id, section: "Color Guard" })),
];
/** Beat `n` is count `n - 1`, and the show has 32 counts */
const beats = Array.from({ length: 33 }, (_, i) => ({
    id: i,
    position: i,
    duration: i === 0 ? 0 : 0.5,
}));
const beatOf = (count: number) => count + 1;
let nextId = 1;
const cue = (over: Partial<DatabaseCue>): DatabaseCue => ({
    id: nextId++,
    type: "position",
    beatId: 9,
    value: "builtin:flag.toss1",
    settings: {},
    length: 2,
    transition: null,
    marcherIds: [3, 4],
    label: null,
    notes: null,
    createdAt: "a",
    updatedAt: "a",
    ...over,
});
/** From count 4: guard 5 and 6 hold rifles, 7 a sabre, and 8 nothing */
const HANDED = [
    cue({
        type: "equipment",
        beatId: 5,
        value: "builtin:equipment.rifle",
        length: null,
        marcherIds: [5, 6],
    }),
    cue({
        type: "equipment",
        beatId: 5,
        value: "builtin:equipment.sabre",
        length: null,
        marcherIds: [7],
    }),
    cue({
        type: "equipment",
        beatId: 5,
        value: "builtin:equipment.none",
        length: null,
        marcherIds: [8],
    }),
];
const showOf = (cues: DatabaseCue[]) => ({
    cues,
    ...compileShowCues(marchers, beats, cues),
});
const SHOW = showOf(HANDED);
const GUARD = [3, 4, 5, 6, 7, 8];
const RIFLES = [5, 6];
const names = (ids: readonly number[]) => ids.join("+");

const pose = (id: string): CueChoice => ({
    kind: "position",
    value: `builtin:${id}`,
});
/** The Position tab's candidates: every offered value under the group that holds it */
const POSITION: AddCandidate[] = libraryGroups("position").flatMap((group) =>
    group.values
        .filter((value) => offeredValues("position").includes(value))
        .map((value) => ({
            key: valueKey(value.id),
            group: group.key,
            choice: { kind: "position" as const, value: value.id },
        })),
);
const FACING: AddCandidate[] = (
    ["front", "back", "side1", "side2"] as const
).map((kind) => ({
    key: kind,
    group: null,
    choice: { kind: "facing", choice: { kind } },
}));
const HIDE: AddCandidate = {
    key: "off",
    group: null,
    choice: { kind: "visible", on: false },
};
const RIFLE_ITEM: AddCandidate = {
    key: "rifle",
    group: "Guard",
    choice: { kind: "equipment", choice: "rifle" },
};
const entriesFor = (
    ids: readonly number[],
    count: number,
    candidates = POSITION,
    merge?: boolean,
) => addEntries({ show: SHOW, ids, count, candidates, merge });
const keys = (entries: readonly AddEntry[]) => entries.map((e) => e.key);
const entry = (entries: readonly AddEntry[], key: string) =>
    entries.find((e) => e.key === key)!;

describe("what the add menu holds (UI-40)", () => {
    it("lists what one group can do, with no heading and the one toss", () => {
        const rifles = entriesFor(RIFLES, 8);
        expect(keys(rifles)).toContain("rifleToss1");
        expect(keys(rifles)).toContain("rifleDropSpin");
        // The old double is never offered when adding
        expect(keys(rifles)).not.toContain("rifleToss2");
        expect(keys(rifles).every((key) => key.startsWith("rifle"))).toBe(true);
        expect(rifles.every((e) => e.group === null && !e.merged)).toBe(true);
        expect(entry(rifles, "rifleToss1").writes).toEqual([
            { choice: pose("rifle.toss1"), ids: RIFLES },
        ]);
    });

    it("gives people holding different things one Toss that writes each group its own", () => {
        const guard = entriesFor(GUARD, 8);
        expect(guard[0]).toEqual({
            key: TOSS_KEY,
            group: null,
            merged: true,
            writes: [
                { choice: pose("flag.toss1"), ids: [3, 4] },
                { choice: pose("rifle.toss1"), ids: [5, 6] },
                { choice: pose("sabre.toss1"), ids: [7] },
            ],
        });
        // Each group's own toss is that one line, not three more
        expect(keys(guard)).not.toContain("flagToss1");
        expect(keys(guard)).not.toContain("rifleToss1");
        expect(keys(guard)).not.toContain("sabreToss1");
        // The rest stays under what is held, each written for who holds it
        expect(entry(guard, "flagDropSpin")).toMatchObject({
            group: "flag",
            writes: [{ ids: [3, 4] }],
        });
        expect(entry(guard, "rifleDropSpin")).toMatchObject({
            group: "rifle",
            writes: [{ ids: [5, 6] }],
        });
        expect(entry(guard, "sabreSet")).toMatchObject({
            group: "sabre",
            writes: [{ ids: [7] }],
        });
        // Guard 8 holds nothing: nothing is written for them
        expect(
            guard.flatMap((e) => e.writes.flatMap((w) => w.ids)),
        ).not.toContain(8);
    });

    it("reads what they hold on the first marked count", () => {
        // Before the hand-out the whole guard has flags: one group, its own toss
        const early = entriesFor(GUARD, 2);
        expect(keys(early)).toContain("flagToss1");
        expect(keys(early)).not.toContain(TOSS_KEY);
        expect(early.every((e) => e.group === null)).toBe(true);
        expect(entry(early, "flagToss1").writes[0]!.ids).toEqual(GUARD);
    });

    it("has nothing for people who hold nothing with a position", () => {
        expect(entriesFor([8], 8)).toEqual([]);
        expect(entriesFor([], 8)).toEqual([]);
    });

    it("keeps each group's own toss where one cue is changed, not added", () => {
        const guard = entriesFor(GUARD, 8, POSITION, false);
        expect(keys(guard)).not.toContain(TOSS_KEY);
        expect(entry(guard, "rifleToss1")).toMatchObject({
            group: "rifle",
            writes: [{ ids: [5, 6] }],
        });
    });

    it("offers the other kinds to everyone, under their own headings", () => {
        const others = entriesFor(GUARD, 8, [...FACING, HIDE, RIFLE_ITEM]);
        expect(keys(others)).toEqual([
            "front",
            "back",
            "side1",
            "side2",
            "off",
            "rifle",
        ]);
        expect(others.every((e) => e.writes[0]!.ids === GUARD)).toBe(true);
        expect(entry(others, "rifle").group).toBe("Guard");
    });
});

/** What each line can be typed as: its name, then a short form */
const WORDS: Record<string, readonly string[]> = {
    [TOSS_KEY]: ["Toss"],
    flagToss1: ["Toss"],
    rifleToss1: ["Toss"],
    flagDropSpin: ["Drop spin", "spin"],
    rifleDropSpin: ["Drop spin", "spin"],
    hornDown: ["Horns down", "down"],
    hornUp: ["Horns up", "up"],
    front: ["Front"],
    back: ["Back"],
    side1: ["Side 1"],
    side2: ["Side 2"],
    off: ["Hide"],
    rifle: ["Rifle"],
};
const typed = (entries: readonly AddEntry[], text: string) =>
    typedEntries({
        entries,
        wordsOf: (e) => WORDS[e.key] ?? [e.key],
        text,
    });

describe("what is typed in the add menu's box (UI-40)", () => {
    const guard = entriesFor(GUARD, 8);
    const rifles = entriesFor(RIFLES, 8);
    const trumpets = entriesFor([1, 2], 8);

    it("leaves every line as it is while nothing is typed", () => {
        expect(typed(guard, "")).toEqual(
            guard.map((e) => ({
                entry: e,
                writes: e.writes,
                times: 1,
                noCounts: false,
            })),
        );
    });

    it("narrows the lines by name, the best match first", () => {
        expect(keys(typed(rifles, "toss").map((t) => t.entry))).toEqual([
            "rifleToss1",
        ]);
        // A start fits; a word inside a name fits after the names that start with it
        expect(keys(typed(rifles, "dr").map((t) => t.entry))).toEqual([
            "rifleDropSpin",
        ]);
        expect(typed(rifles, "banana")).toEqual([]);
    });

    it("reads 'toss 6x' as six rotations for every group, and 'toss 6' as six counts", () => {
        const [turns, ...rest] = typed(guard, "toss 6x");
        expect(rest).toEqual([]);
        expect(turns).toMatchObject({ times: 1, noCounts: false });
        expect(turns!.entry.key).toBe(TOSS_KEY);
        expect(turns!.writes.map((w) => [w.choice, w.ids])).toEqual([
            [{ ...pose("flag.toss1"), settings: { rotations: 6 } }, [3, 4]],
            [{ ...pose("rifle.toss1"), settings: { rotations: 6 } }, [5, 6]],
            [{ ...pose("sabre.toss1"), settings: { rotations: 6 } }, [7]],
        ]);
        const [counts] = typed(guard, "toss 6");
        expect(counts!.writes.map((w) => w.choice)).toEqual([
            { ...pose("flag.toss1"), length: 6 },
            { ...pose("rifle.toss1"), length: 6 },
            { ...pose("sabre.toss1"), length: 6 },
        ]);
        // Both: six rotations over eight counts, either way round
        const over = {
            ...pose("rifle.toss1"),
            length: 8,
            settings: { rotations: 6 },
        };
        expect(typed(rifles, "toss 6x 8")[0]!.writes[0]!.choice).toEqual(over);
        expect(typed(rifles, "6x toss 8")[0]!.writes[0]!.choice).toEqual(over);
    });

    it("leaves only tosses for rotations, and only tosses and spins for a repeat", () => {
        expect(typed(rifles, "spin 2x")).toEqual([]);
        expect(typed(trumpets, "down 2x")).toEqual([]);
        expect(typed(trumpets, "down x4")).toEqual([]);
        const spins = typed(guard, "spin 2 x4");
        expect(keys(spins.map((t) => t.entry))).toEqual([
            "flagDropSpin",
            "rifleDropSpin",
        ]);
        expect(spins.every((t) => t.times === 4)).toBe(true);
        expect(spins[0]!.writes[0]!.choice).toEqual({
            ...pose("flag.dropSpin"),
            length: 2,
        });
    });

    it("reads the counts a value is held for, and a turn takes (UI-41)", () => {
        // "down 2" is Horns down for 2 counts, then back: counts, and no change into it
        const down = typed(trumpets, "down 2")[0]!;
        expect(down).toMatchObject({
            entry: { key: "hornDown" },
            writes: [{ choice: { ...pose("horn.down"), length: 2 } }],
        });
        expect(down.writes[0]!.choice).not.toHaveProperty("transition");
        const facing = entriesFor(GUARD, 8, FACING);
        expect(typed(facing, "back 4")[0]!.writes[0]!.choice).toEqual({
            kind: "facing",
            choice: { kind: "back" },
            transition: 5,
        });
    });

    it("keeps a number that is part of a name", () => {
        const facing = entriesFor(GUARD, 8, FACING);
        // "side 1" is a side, not sides over one count
        const one = typed(facing, "side 1");
        expect(one[0]!.entry.key).toBe("side1");
        expect(one[0]!.writes[0]!.choice).not.toHaveProperty("transition");
        expect(typed(facing, "side 2 8")[0]).toMatchObject({
            entry: { key: "side2" },
            writes: [{ choice: { transition: 9 } }],
        });
    });

    it("reads hiding for a number of counts too: nothing takes none (UI-41)", () => {
        const visible = entriesFor(GUARD, 8, [HIDE]);
        expect(typed(visible, "hide")[0]).toMatchObject({ noCounts: false });
        const four = typed(visible, "hide 4")[0]!;
        expect(four.noCounts).toBe(false);
        expect(four.writes[0]!.choice).toEqual({
            kind: "visible",
            on: false,
            length: 4,
        });
    });

    it("reads equipment for a number of counts", () => {
        const items = entriesFor(GUARD, 8, [RIFLE_ITEM]);
        expect(typed(items, "rifle 8")[0]!.writes[0]!.choice).toEqual({
            kind: "equipment",
            choice: "rifle",
            length: 8,
        });
    });
});

const spot = (count: number, length: number, ids = RIFLES): AddSpot => ({
    ids,
    count,
    length,
});
const write = (
    choice: CueChoice,
    ids: readonly number[] = RIFLES,
): AddWrite => ({
    choice,
    ids,
});

describe("where a pick lands on the marked counts (UI-40, UI-41)", () => {
    const land = (
        at: AddSpot,
        choice: CueChoice,
        ids: readonly number[] = at.ids,
        show = SHOW,
    ) => addLanding(show, at, write(choice, ids));

    it("gives a toss or a spin the marked counts", () => {
        expect(land(spot(8, 10), pose("rifle.toss1"))).toEqual({
            choice: { ...pose("rifle.toss1"), length: 10 },
            ids: RIFLES,
            count: 8,
            counts: 10,
            how: "for",
            cutFrom: null,
        });
        expect(land(spot(8, 4), pose("rifle.dropSpin"))).toMatchObject({
            count: 8,
            counts: 4,
            how: "for",
        });
        // One count marked is where it starts: it takes its own counts, as a chip's does
        expect(land(spot(8, 1), pose("rifle.toss1"))).toMatchObject({
            count: 8,
            counts: 2,
            how: "for",
            choice: { length: 2 },
        });
        expect(land(spot(8, 1), pose("rifle.dropSpin"))).toMatchObject({
            counts: 2,
        });
    });

    it("follows the menu's two-way choice over how many counts were marked (UI-43)", () => {
        // "For 1 count, then back": held for the one count, not from there on
        expect(
            land({ ...spot(8, 1), held: true }, pose("rifle.present")),
        ).toMatchObject({
            counts: 1,
            how: "back",
            choice: { length: 1 },
        });
        expect(
            land({ ...spot(8, 1), held: true }, pose("rifle.toss1")),
        ).toMatchObject({ counts: 1, how: "for", choice: { length: 1 } });
        // "From here on" after a drag: from the first count, whatever was marked
        expect(
            land({ ...spot(8, 6), held: false }, pose("rifle.present")),
        ).toMatchObject({ count: 8, counts: null, how: "from" });
        // A toss has no from here on: its own counts
        expect(
            land({ ...spot(8, 6), held: false }, pose("rifle.toss1")),
        ).toMatchObject({ counts: 2, how: "for" });
        // A facing has no such choice: its counts are its turn's
        expect(
            land(
                { ...spot(8, 4), held: false },
                { kind: "facing", choice: { kind: "back" } },
                [1, 2],
            ),
        ).toMatchObject({ count: 12, counts: 4, how: "over" });
    });

    it("reads the choice from the marked counts: a click is from here on, a drag for its counts", () => {
        const at = { ids: RIFLES, count: 8 };
        expect(markedSpot("position", { length: 1 }, at)).toEqual({
            ...at,
            length: 1,
            held: false,
        });
        expect(markedSpot("position", { length: 6 }, at)).toEqual({
            ...at,
            length: 6,
            held: true,
        });
        expect(markedSpot("position", { length: 6, how: "from" }, at)).toEqual({
            ...at,
            length: 1,
            held: false,
        });
        expect(markedSpot("position", { length: 1, how: "for" }, at)).toEqual({
            ...at,
            length: 1,
            held: true,
        });
        expect(markedSpot("facing", { length: 4, how: "from" }, at)).toEqual({
            ...at,
            length: 4,
        });
    });

    it("uses the counts typed in place of the marked ones", () => {
        expect(
            land(spot(8, 10), { ...pose("rifle.toss1"), length: 4 }),
        ).toMatchObject({ counts: 4, choice: { length: 4 } });
        // "toss 6x" on one count is a 6-count toss: it turns once a count
        expect(
            land(spot(8, 1), {
                ...pose("rifle.toss1"),
                settings: { rotations: 6 },
            }),
        ).toMatchObject({ counts: 6, choice: { length: 6 } });
        // Over marked counts its rotations are only its rotations
        expect(
            land(spot(8, 8), {
                ...pose("rifle.toss1"),
                settings: { rotations: 6 },
            }),
        ).toMatchObject({ counts: 8 });
    });

    it("never runs past the end of the show", () => {
        expect(land(spot(30, 10), pose("rifle.toss1"))).toMatchObject({
            count: 30,
            counts: 2,
        });
    });

    it("holds a value that can last for the marked counts, then back: no change into it (UI-41)", () => {
        // Counts 9–12 marked: Horns down on exactly those, on the first of them
        expect(land(spot(8, 4, [1, 2]), pose("horn.down"))).toEqual({
            choice: { ...pose("horn.down"), length: 4 },
            ids: [1, 2],
            count: 8,
            counts: 4,
            how: "back",
            cutFrom: null,
        });
        // A posture the same, whatever its own change is
        expect(
            land(spot(8, 2, [1, 2]), {
                kind: "posture",
                value: "builtin:posture.kneel",
            }),
        ).toMatchObject({
            count: 8,
            counts: 2,
            how: "back",
            choice: { length: 2 },
        });
    });

    it("uses the counts typed for a held value in place of the marked ones", () => {
        // "down 2" on six marked counts, and on one
        const typed = { ...pose("horn.down"), length: 2 };
        expect(land(spot(8, 6, [1, 2]), typed)).toMatchObject({
            count: 8,
            counts: 2,
            how: "back",
        });
        expect(land(spot(8, 1, [1, 2]), typed)).toMatchObject({
            count: 8,
            counts: 2,
            how: "back",
        });
        // Never past the end of the show
        expect(land(spot(30, 1, [1, 2]), typed)).toMatchObject({ counts: 2 });
        expect(
            land(spot(31, 1, [1, 2]), { ...typed, length: 8 }),
        ).toMatchObject({ counts: 1 });
    });

    it("lands a held value on one marked count lasting, with its own change, as a chip does", () => {
        const own = land(spot(8, 1, [1, 2]), pose("horn.down"))!;
        expect(own.count).toBe(8);
        // Written as the choice is: no transition stored where it is the value's own
        expect(own.choice).toEqual(pose("horn.down"));
        expect(own).toMatchObject({ how: "from", counts: null, cutFrom: null });
        // A kneel changes over the two counts before it
        expect(
            land(spot(8, 1, [1, 2]), {
                kind: "posture",
                value: "builtin:posture.kneel",
            }),
        ).toMatchObject({ count: 8, how: "over", counts: 2, cutFrom: null });
    });

    it("cuts a lasting value's own change short where their cue before it leaves less room", () => {
        // They stand up on count 7: a kneel on count 8 has one count to change over, not two
        const show = showOf([
            ...HANDED,
            cue({
                type: "posture",
                value: "builtin:posture.neutral",
                beatId: beatOf(7),
                length: null,
                marcherIds: [1, 2],
            }),
        ]);
        expect(
            land(
                spot(8, 1, [1, 2]),
                { kind: "posture", value: "builtin:posture.kneel" },
                [1, 2],
                show,
            ),
        ).toMatchObject({
            count: 8,
            counts: 1,
            how: "over",
            cutFrom: 2,
            choice: { transition: 2 },
        });
    });

    it("holds equipment for the marked counts, or until their next change for one", () => {
        const rifle: CueChoice = { kind: "equipment", choice: "rifle" };
        expect(land(spot(8, 4, [3, 4]), rifle)).toMatchObject({
            count: 8,
            counts: 4,
            how: "back",
            choice: { length: 4 },
        });
        expect(land(spot(8, 1, [3, 4]), rifle)).toMatchObject({
            counts: null,
            how: "from",
            choice: { length: null },
        });
    });

    it("turns over the marked counts, or at once on one", () => {
        const back: CueChoice = { kind: "facing", choice: { kind: "back" } };
        expect(land(spot(8, 4, [1, 2]), back)).toMatchObject({
            count: 12,
            counts: 4,
            how: "over",
            choice: { transition: 5 },
        });
        expect(land(spot(8, 1, [1, 2]), back)).toMatchObject({
            count: 8,
            counts: 0,
            how: "instant",
        });
    });

    it("hides for the marked counts, or from one count on (UI-41)", () => {
        const hide: CueChoice = { kind: "visible", on: false };
        expect(land(spot(8, 4, [1, 2]), hide)).toMatchObject({
            count: 8,
            counts: 4,
            how: "back",
            choice: { length: 4 },
        });
        expect(land(spot(8, 1, [1, 2]), hide)).toMatchObject({
            count: 8,
            counts: null,
            how: "from",
            choice: { length: null },
        });
    });

    it("lands nothing for nobody", () => {
        expect(land(spot(8, 4, []), pose("rifle.toss1"), [])).toBeNull();
    });
});

describe("what a pick writes (planAdd, UI-40)", () => {
    const add = (
        cues: DatabaseCue[],
        at: AddSpot,
        writes: readonly AddWrite[],
        times?: number,
    ) =>
        planAdd({
            show: showOf(cues),
            spot: at,
            writes,
            times,
            labelFor: () => names,
            relabelFor: names,
        });
    /** The Position cues after a plan, as [count, value, length, settings, who] in count order */
    const after = (cues: DatabaseCue[], plan: ReturnType<typeof add>) =>
        cuesAfterEdit(cues, plan.edit)
            .filter((c) => c.type === "position")
            .map((c) => [
                c.beatId - 1,
                c.value,
                c.length,
                c.settings,
                c.marcherIds.join(),
            ])
            .sort(
                (a, b) =>
                    Number(a[0]) - Number(b[0]) ||
                    String(a[1]).localeCompare(String(b[1])),
            );

    it("writes a 10-count rifle toss as one cue, a 10×, in one write", () => {
        const plan = add(HANDED, spot(8, 10), [write(pose("rifle.toss1"))]);
        expect(plan.edit?.deletedCueIds).toEqual([]);
        expect(plan.edit?.modifiedCues).toEqual([]);
        expect(plan.edit?.newCues).toHaveLength(1);
        expect(plan.edit?.newCues[0]).toMatchObject({
            type: "position",
            beatId: beatOf(8),
            value: "builtin:rifle.toss1",
            length: 10,
            settings: { rotations: 10 },
            marcherIds: RIFLES,
            label: "5+6",
        });
        expect(plan).toMatchObject({ times: 1, stoppedBy: null });
        expect(plan.made).toMatchObject([{ count: 8, counts: 10 }]);
    });

    it("writes each group of a Color Guard row its own toss, each up to what its thing takes", () => {
        const guard = addEntries({
            show: SHOW,
            ids: GUARD,
            count: 8,
            candidates: POSITION,
        });
        const plan = add(HANDED, spot(8, 10, GUARD), guard[0]!.writes);
        expect(after(HANDED, plan)).toEqual([
            [8, "builtin:flag.toss1", 10, { rotations: 4 }, "3,4"],
            [8, "builtin:rifle.toss1", 10, { rotations: 10 }, "5,6"],
            [8, "builtin:sabre.toss1", 10, { rotations: 6 }, "7"],
        ]);
        expect(plan.made).toHaveLength(3);
    });

    it("writes the rotations typed, over the counts marked", () => {
        const plan = add(HANDED, spot(8, 8), [
            write({ ...pose("rifle.toss1"), settings: { rotations: 6 } }),
        ]);
        expect(after(HANDED, plan)).toEqual([
            [8, "builtin:rifle.toss1", 8, { rotations: 6 }, "5,6"],
        ]);
    });

    it("writes a held value over marked counts as a cue of that length on the first, with no lead-in (UI-41)", () => {
        const plan = add(HANDED, spot(8, 4, [1, 2]), [
            write(pose("horn.down"), [1, 2]),
        ]);
        expect(plan.edit?.newCues).toHaveLength(1);
        expect(plan.edit?.newCues[0]).toMatchObject({
            beatId: beatOf(8),
            value: "builtin:horn.down",
            length: 4,
            marcherIds: [1, 2],
        });
        expect(plan.edit?.newCues[0]?.transition ?? null).toBeNull();
        // After it they are as they were: horns up again on count 12
        const { compiled } = showOf(cuesAfterEdit(HANDED, plan.edit));
        const held = (count: number) =>
            compiled
                .segments(1, "position")
                .find((seg) => seg.from <= count && count < seg.to)?.value;
        expect(held(7)).toBe("builtin:horn.up");
        expect(held(8)).toBe("builtin:horn.down");
        expect(held(11)).toBe("builtin:horn.down");
        expect(held(12)).toBe("builtin:horn.up");
    });

    it("writes a kneel over marked counts as a snap, so the counts marked are when it shows", () => {
        const kneel: CueChoice = {
            kind: "posture",
            value: "builtin:posture.kneel",
        };
        const plan = add(HANDED, spot(8, 2, [1, 2]), [write(kneel, [1, 2])]);
        // Its own change takes counts before it: stored as a snap instead
        expect(plan.edit?.newCues[0]).toMatchObject({
            type: "posture",
            beatId: beatOf(8),
            length: 2,
            transition: 1,
        });
        const { compiled } = showOf(cuesAfterEdit(HANDED, plan.edit));
        const kinds = compiled
            .segments(1, "posture")
            .filter((seg) => seg.value === "builtin:posture.kneel")
            .map((seg) => [seg.kind, seg.from, seg.to]);
        expect(kinds.filter(([kind]) => kind === "momentary")).toEqual([
            ["momentary", 8, 10],
        ]);
        // Nothing of it before count 8 but the snap on the count itself
        expect(kinds.every(([, from]) => (from as number) >= 8)).toBe(true);
    });

    it("writes a held value on one count lasting, as before", () => {
        const plan = add(HANDED, spot(8, 1, [1, 2]), [
            write(pose("horn.down"), [1, 2]),
        ]);
        expect(plan.edit?.newCues[0]).toMatchObject({
            beatId: beatOf(8),
            value: "builtin:horn.down",
        });
        expect(plan.edit?.newCues[0]?.length ?? null).toBeNull();
    });

    it("hides for marked counts as a cue of that length, and they are back after it", () => {
        const plan = add(HANDED, spot(8, 4, [1, 2]), [
            write({ kind: "visible", on: false }, [1, 2]),
        ]);
        expect(plan.edit?.newCues[0]).toMatchObject({
            type: "visible",
            beatId: beatOf(8),
            length: 4,
        });
    });

    it("writes a toss or spin several times back to back, as many as fit", () => {
        const spin = write(pose("flag.dropSpin"), [3, 4]);
        const four = add(HANDED, spot(8, 2, [3, 4]), [spin], 4);
        expect(four).toMatchObject({ times: 4, stoppedBy: null });
        expect(after(HANDED, four).map((c) => [c[0], c[2]])).toEqual([
            [8, 2],
            [10, 2],
            [12, 2],
            [14, 2],
        ]);
        // Their next cue on count 13 leaves room for two; the show's end stops the rest
        const next = cue({
            value: "builtin:flag.port",
            beatId: beatOf(13),
            length: null,
        });
        const stopped = add([...HANDED, next], spot(8, 2, [3, 4]), [spin], 4);
        expect(stopped).toMatchObject({ times: 2, stoppedBy: "next" });
        expect(add(HANDED, spot(26, 2, [3, 4]), [spin], 8)).toMatchObject({
            times: 3,
            stoppedBy: "end",
        });
    });

    it("lands as every cue write does: they leave the toss they had on that count", () => {
        const old = cue({
            value: "builtin:rifle.dropSpin",
            marcherIds: RIFLES,
        });
        const cues = [...HANDED, old];
        const plan = add(cues, spot(8, 6), [write(pose("rifle.toss1"))]);
        expect(plan.edit?.deletedCueIds).toEqual([old.id]);
        expect(after(cues, plan)).toEqual([
            [8, "builtin:rifle.toss1", 6, { rotations: 6 }, "5,6"],
        ]);
    });

    it("writes the first on the marked count's own beat, where one is given", () => {
        // The playhead past the stored counts: its beat is written as it is
        const plan = add(HANDED, { ...spot(8, 2), beatId: 999 }, [
            write(pose("rifle.toss1")),
        ]);
        expect(plan.edit?.newCues[0]?.beatId).toBe(999);
    });

    it("writes nothing for nobody", () => {
        expect(
            add(HANDED, spot(8, 2, []), [write(pose("rifle.toss1"), [])]),
        ).toEqual({
            edit: null,
            made: [],
            times: 1,
            stoppedBy: null,
        });
    });
});

describe("the value a pick is found again by", () => {
    it("is the one toss for an old double, and nothing for the other kinds", () => {
        expect(writtenValue(pose("rifle.toss2"))).toBe("builtin:rifle.toss1");
        expect(writtenValue(pose("rifle.toss1"))).toBe("builtin:rifle.toss1");
        expect(writtenValue(pose("horn.down"))).toBe("builtin:horn.down");
        expect(writtenValue({ kind: "visible", on: true })).toBeNull();
        expect(cueLibraryValue("builtin:rifle.toss2")).toBeDefined();
    });
});
