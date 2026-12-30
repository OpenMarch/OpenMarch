// @vitest-environment node
import { describe, expect, it } from "vitest";
import { VISIBLE_OFF, VISIBLE_ON, type CueInput } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "../showCues";
import { facingLane } from "../facing";
import { POSITION_GROUPS, sharedCarry } from "../libraryCues";
import {
    changeCounts,
    changeFrom,
    countToSpecBeat,
    cueHistory,
    cueReach,
    keyRow,
    kindRows,
    type KeyRow,
    type KindRows,
    type RowGroup,
    type RowTag,
} from "../kindRows";

/**
 * A band of 20 over 96 counts: Trumpets 1–8, Mellophones 9–12 and Tubas 13–16 (the Brass saved
 * group), and a Color Guard 17–20. Soloists (1 and 9) is a saved group across two sections.
 */
const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);
const TRUMPETS = range(1, 8);
const MELLOPHONES = range(9, 12);
const TUBAS = range(13, 16);
const GUARD = range(17, 20);
const BRASS = [...TRUMPETS, ...MELLOPHONES, ...TUBAS];
const EVERYONE = [...BRASS, ...GUARD];
const SOLOISTS = [1, 9];
const sectionOf = (id: number) =>
    id <= 8
        ? "Trumpet"
        : id <= 12
          ? "Mellophone"
          : id <= 16
            ? "Tuba"
            : "Color Guard";
const MARCHERS = EVERYONE.map((id) => ({ id, section: sectionOf(id) }));
const SECTIONS: RowGroup[] = [
    { name: "Trumpet", ids: TRUMPETS },
    { name: "Mellophone", ids: MELLOPHONES },
    { name: "Tuba", ids: TUBAS },
    { name: "Color Guard", ids: GUARD },
];
const TAGS: RowTag[] = [
    { id: 1, name: "Brass", ids: BRASS },
    { id: 2, name: "Soloists", ids: SOLOISTS },
];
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

const rowsOf = (
    cues: readonly CueInput[],
    selectedIds: readonly number[] = [],
    type: "equipment" | "visible" = "equipment",
): KindRows => {
    const show = compileShowCues(MARCHERS, BEATS, cues);
    return kindRows({
        type,
        cues: stored(cues),
        history: cueHistory({
            type,
            compiled: show.compiled,
            usual:
                type === "visible"
                    ? new Map(EVERYONE.map((id) => [id, "on" as const]))
                    : show.usual,
        }),
        countOfBeat: show.countOfBeat,
        selectedIds,
        sections: SECTIONS,
        tags: TAGS,
    });
};
/** A row's bars as [from, to, cue id] */
const bars = (pieces: KindRows["main"]) =>
    pieces.map((p) => [p.from, p.to, p.cueId]);

describe("kindRows: the main row is about the selection", () => {
    it("draws a cue made for exactly the selected performers as its own bar", () => {
        const trumpets = cue(8, "rifle", TRUMPETS);
        const later = cue(40, "flag", TRUMPETS);
        const rows = rowsOf([trumpets, later], TRUMPETS);
        expect(rows.subject).toEqual(TRUMPETS);
        expect(rows.selected).toBe(true);
        expect(bars(rows.main)).toEqual([
            [8, 40, trumpets.id],
            [40, 96, later.id],
        ]);
        expect(rows.main.every((p) => !p.quiet)).toBe(true);
        expect(rows.main.map((p) => p.holds)).toEqual(["rifle", "flag"]);
        expect(rows.marks).toEqual([]);
        expect(rows.parts).toEqual([]);
    });

    it("draws a cue made for more performers quiet", () => {
        const brass = cue(8, "rifle", BRASS);
        const rows = rowsOf([brass], TRUMPETS);
        expect(rows.main).toMatchObject([
            { from: 8, to: 96, cueId: brass.id, quiet: true },
        ]);
        // Seen from everyone it was made for, it is their own
        expect(rowsOf([brass], BRASS).main[0]!.quiet).toBe(false);
    });

    it("ends a wider cue's bar where the selection's own cue takes over", () => {
        const brass = cue(8, "rifle", BRASS);
        const trumpets = cue(32, "flag", TRUMPETS);
        const rows = rowsOf([brass, trumpets], TRUMPETS);
        expect(rows.main).toMatchObject([
            { from: 8, to: 32, cueId: brass.id, quiet: true },
            { from: 32, to: 96, cueId: trumpets.id, quiet: false },
        ]);
    });

    it("draws nothing where everyone is on their usual", () => {
        const rows = rowsOf([cue(8, "rifle", GUARD)], TRUMPETS);
        expect(rows.main).toEqual([]);
        expect(rows.marks).toEqual([]);
        expect(rows.parts).toEqual([]);
    });

    it("draws a momentary cue for its own counts, and the lasting one again after it", () => {
        const lasting = cue(8, "rifle", TRUMPETS);
        const toss = cue(16, "flag", TRUMPETS, { length: 4 });
        const rows = rowsOf([lasting, toss], TRUMPETS);
        expect(rows.main.map((p) => [p.from, p.to, p.cueId, p.kind])).toEqual([
            [8, 16, lasting.id, "lasting"],
            [16, 20, toss.id, "momentary"],
            [20, 96, lasting.id, "lasting"],
        ]);
    });

    it("leaves out selected performers who take no cue of this kind", () => {
        const trumpets = cue(8, "rifle", TRUMPETS);
        const rows = rowsOf([trumpets], [...TRUMPETS, 999]);
        expect(rows.subject).toEqual(TRUMPETS);
        expect(rows.main[0]!.quiet).toBe(false);
    });
});

describe("kindRows: cues for part of the selection", () => {
    it("marks where a cue for part of them starts, and keeps the bar for the rest", () => {
        const trumpets = cue(8, "rifle", TRUMPETS);
        const solo = cue(24, "flag", [1]);
        const rows = rowsOf([trumpets, solo], TRUMPETS);
        // The trumpets' bar runs on: seven of them still hold it
        expect(bars(rows.main)).toEqual([[8, 96, trumpets.id]]);
        expect(rows.marks).toEqual([{ count: 24, cueIds: [solo.id] }]);
    });

    it("shares one mark between the cues on a count", () => {
        const a = cue(24, "flag", [1]);
        const b = cue(24, "sabre", [2, 3]);
        const c = cue(40, "flag", [4]);
        const rows = rowsOf([a, b, c], TRUMPETS);
        expect(rows.main).toEqual([]);
        expect(rows.marks).toEqual([
            { count: 24, cueIds: [a.id, b.id] },
            { count: 40, cueIds: [c.id] },
        ]);
    });

    it("gives a section or a saved group whose members a cue was made for its own row", () => {
        const all = cue(0, "rifle", EVERYONE);
        const soloists = cue(24, "flag", SOLOISTS);
        const guard = cue(32, "sabre", GUARD);
        const guardAgain = cue(64, "flag", GUARD);
        const rows = rowsOf([all, soloists, guard, guardAgain], BRASS);
        // The guard is outside the selection: its cues aren't drawn
        expect(rows.parts.map((r) => [r.key, r.group, r.inSubject])).toEqual([
            ["tag:2", { kind: "tag", id: 2, name: "Soloists" }, 2],
        ]);
        expect(rows.parts[0]!.marcherIds).toEqual(SOLOISTS);
        expect(bars(rows.parts[0]!.pieces)).toEqual([[24, 96, soloists.id]]);
        expect(rows.parts[0]!.pieces[0]!.quiet).toBe(false);
    });

    it("counts how many of the selection are in a part that reaches past it", () => {
        const soloists = cue(24, "flag", SOLOISTS);
        const rows = rowsOf([soloists], TRUMPETS);
        expect(rows.parts).toHaveLength(1);
        expect(rows.parts[0]).toMatchObject({
            key: "tag:2",
            marcherIds: SOLOISTS,
            inSubject: 1,
        });
    });

    it("lists section rows, then saved groups, then hand-picked rows", () => {
        const rows = rowsOf([
            cue(8, "flag", [3, 4, 17]),
            cue(16, "rifle", SOLOISTS),
            cue(24, "rifle", GUARD),
            cue(32, "rifle", TRUMPETS),
        ]);
        expect(rows.parts.map((r) => r.key)).toEqual([
            "section:Trumpet",
            "section:Color Guard",
            "tag:2",
            "picked:0",
        ]);
    });

    it("names a row by the section when a saved group has the same members", () => {
        const show = compileShowCues(MARCHERS, BEATS, [
            cue(8, "rifle", TRUMPETS),
        ]);
        const cues = stored([cue(8, "rifle", TRUMPETS)]);
        const rows = kindRows({
            type: "equipment",
            cues,
            history: cueHistory({
                type: "equipment",
                compiled: compileShowCues(MARCHERS, BEATS, cues).compiled,
                usual: show.usual,
            }),
            countOfBeat: show.countOfBeat,
            selectedIds: [],
            sections: SECTIONS,
            tags: [{ id: 9, name: "High brass", ids: TRUMPETS }],
        });
        expect(rows.parts.map((r) => r.key)).toEqual(["section:Trumpet"]);
    });

    it("packs hand-picked cues onto the first row where they don't overlap in time", () => {
        const a = cue(8, "flag", [1, 2], { length: 8 });
        const b = cue(12, "rifle", [3, 4], { length: 8 });
        const c = cue(16, "sabre", [5, 6], { length: 4 });
        const d = cue(40, "flag", [2, 3]);
        const rows = rowsOf([a, b, c, d], TRUMPETS);
        expect(rows.parts.map((r) => [r.key, r.group])).toEqual([
            ["picked:0", null],
            ["picked:1", null],
        ]);
        // a ends on 16, where c starts: they share the first row, and so does d later
        expect(bars(rows.parts[0]!.pieces)).toEqual([
            [8, 16, a.id],
            [16, 20, c.id],
            [40, 96, d.id],
        ]);
        expect(bars(rows.parts[1]!.pieces)).toEqual([[12, 20, b.id]]);
        expect(rows.parts[0]!.marcherIds).toEqual([1, 2, 3, 5, 6]);
    });

    it("runs a part's bar until the last of its performers moves on", () => {
        const pair = cue(8, "flag", [1, 2]);
        const one = cue(24, "rifle", [1]);
        const rows = rowsOf([pair, one], TRUMPETS);
        const bar = rows.parts
            .flatMap((r) => r.pieces)
            .find((p) => p.cueId === pair.id);
        expect(bar).toMatchObject({ from: 8, to: 96 });
    });
});

describe("kindRows: nobody selected", () => {
    it("is about everyone: a cue for the whole band is a bar, the rest are marks and parts", () => {
        const all = cue(0, "rifle", EVERYONE);
        const brass = cue(16, "flag", BRASS);
        const trumpets = cue(32, "sabre", TRUMPETS);
        const solo = cue(48, "rifle", [5]);
        const rows = rowsOf([all, brass, trumpets, solo]);
        expect(rows.selected).toBe(false);
        expect(rows.subject).toEqual(EVERYONE);
        // The guard holds the whole band's cue to the end
        expect(rows.main).toMatchObject([
            { from: 0, to: 96, cueId: all.id, quiet: false },
        ]);
        expect(rows.marks.map((m) => m.count)).toEqual([16, 32, 48]);
        expect(rows.parts.map((r) => [r.key, r.inSubject])).toEqual([
            ["section:Trumpet", 8],
            ["tag:1", 16],
            ["picked:0", 1],
        ]);
    });

    it("has every cue that reaches the subject as a bar or a mark", () => {
        const cues = [
            cue(0, "rifle", EVERYONE),
            cue(16, "flag", BRASS),
            cue(16, "sabre", GUARD),
            cue(40, "rifle", [1, 17]),
        ];
        const rows = rowsOf(cues);
        const shown = new Set([
            ...rows.main.map((p) => p.cueId),
            ...rows.marks.flatMap((m) => m.cueIds),
        ]);
        expect([...shown].sort((a, b) => a - b)).toEqual(cues.map((c) => c.id));
    });
});

describe("kindRows: Visible", () => {
    it("draws who is off the field, and on again, in the lane's tones", () => {
        const off = cue(8, VISIBLE_OFF, GUARD, { type: "visible" });
        const on = cue(40, VISIBLE_ON, GUARD, { type: "visible" });
        const rows = rowsOf([off, on], GUARD, "visible");
        expect(rows.main.map((p) => [p.from, p.to, p.holds])).toEqual([
            [8, 40, "off"],
            [40, 96, "on"],
        ]);
        // Another kind's cues never show in this lane
        expect(rowsOf([off, on], GUARD, "equipment").main).toEqual([]);
    });
});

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

describe("kindRows: Position and Posture (UI-36)", () => {
    const poseRows = (
        type: "position" | "posture",
        cues: readonly CueInput[],
        selectedIds: readonly number[],
    ): KindRows => {
        const show = compileShowCues(MARCHERS, BEATS, cues);
        return kindRows({
            type,
            cues: stored(cues),
            history: cueHistory({
                type,
                compiled: show.compiled,
                usual: show.usual,
            }),
            countOfBeat: show.countOfBeat,
            selectedIds,
            sections: SECTIONS,
            tags: TAGS,
        });
    };
    const DOWN = "builtin:horn.down";
    const UP = "builtin:horn.up";
    const KNEEL = "builtin:posture.kneel";

    it("draws a bar in the value's own color, and nothing for the default", () => {
        const down = cue(8, DOWN, TRUMPETS, { type: "position" });
        const up = cue(24, UP, TRUMPETS, { type: "position" });
        const rows = poseRows("position", [down, up], TRUMPETS);
        expect(
            rows.main.map((p) => [p.from, p.to, p.cueId, p.holds, p.lead]),
        ).toEqual([
            [8, 24, down.id, "pose1", undefined],
            // A cue that sets the default again is still a cue: a plain bar
            [24, 96, up.id, "pose0", undefined],
        ]);
        expect(poseRows("position", [], TRUMPETS).main).toEqual([]);
    });

    it("gives a bar the counts its change takes as a lead-in, not as bar", () => {
        // A kneel's own change is three counts landing on its count: two before it
        const kneel = cue(16, KNEEL, TRUMPETS, { type: "posture" });
        expect(poseRows("posture", [kneel], TRUMPETS).main).toMatchObject([
            { from: 16, to: 96, cueId: kneel.id, lead: 2, kind: "lasting" },
        ]);
        const slow = cue(16, DOWN, TRUMPETS, {
            type: "position",
            transition: 5,
        });
        expect(poseRows("position", [slow], TRUMPETS).main).toMatchObject([
            { from: 16, to: 96, lead: 4 },
        ]);
        // A snap has none
        const snap = cue(16, KNEEL, TRUMPETS, {
            type: "posture",
            transition: 1,
        });
        expect(
            poseRows("posture", [snap], TRUMPETS).main[0],
        ).not.toHaveProperty("lead");
    });

    it("draws a toss for its own counts over the lasting bar, which shows again after", () => {
        const port = cue(8, "builtin:flag.port", GUARD, { type: "position" });
        const toss = cue(16, "builtin:flag.toss1", GUARD, {
            type: "position",
            length: 4,
        });
        const rows = poseRows("position", [port, toss], GUARD);
        expect(rows.main.map((p) => [p.from, p.to, p.cueId, p.kind])).toEqual([
            [8, 16, port.id, "lasting"],
            [16, 20, toss.id, "momentary"],
            [20, 96, port.id, "lasting"],
        ]);
        expect(new Set(rows.main.map((p) => p.holds)).size).toBe(2);
    });

    it("gives a cue for part of the selection its own row, with its lead-in", () => {
        const kneel = cue(16, KNEEL, TRUMPETS, { type: "posture" });
        const rows = poseRows("posture", [kneel], BRASS);
        expect(rows.main).toEqual([]);
        expect(rows.parts).toHaveLength(1);
        expect(rows.parts[0]!.pieces).toMatchObject([
            { from: 16, to: 96, cueId: kneel.id, lead: 2 },
        ]);
    });
});

describe("kindRows: hand-picked rows by what is held (UI-38)", () => {
    // Guard 17 and 18 hold flags; 19 and 20 take rifles on count 4
    const rifles = cue(4, "rifle", [19, 20]);
    const pose = (
        count: number,
        value: string,
        marcherIds: number[],
        extra: Partial<CueInput> = {},
    ) =>
        cue(count, `builtin:${value}`, marcherIds, {
            type: "position",
            ...extra,
        });
    const heldRows = (cues: readonly CueInput[], byHeld: boolean) => {
        const show = compileShowCues(MARCHERS, BEATS, cues);
        return kindRows({
            type: "position",
            cues: stored(cues),
            history: cueHistory({
                type: "position",
                compiled: show.compiled,
                usual: show.usual,
            }),
            countOfBeat: show.countOfBeat,
            selectedIds: GUARD,
            sections: SECTIONS,
            tags: TAGS,
            byHeld: byHeld
                ? {
                      order: POSITION_GROUPS,
                      of: (one, ids) =>
                          sharedCarry(
                              show.compiled,
                              ids,
                              show.countOfBeat.get(one.beatId),
                          ),
                  }
                : undefined,
        }).parts;
    };

    it("keeps each thing's tosses on a row of its own, in the Position tab's order", () => {
        // A toss for the whole guard is two cues, back to back three times: rifles' made first
        const cues = [
            rifles,
            ...[8, 10, 12].flatMap((count) => [
                pose(count, "rifle.toss1", [19, 20], { length: 2 }),
                pose(count, "flag.toss1", [17, 18], { length: 2 }),
            ]),
        ];
        const parts = heldRows(cues, true);
        expect(
            parts.map((r) => [r.key, r.held, r.marcherIds, r.pieces.length]),
        ).toEqual([
            ["picked:flag:0", "flag", [17, 18], 3],
            ["picked:rifle:0", "rifle", [19, 20], 3],
        ]);
        expect(parts.every((r) => r.group === null)).toBe(true);
    });

    it("gives a row everyone its cues are for, whichever of them each cue has", () => {
        const parts = heldRows(
            [
                rifles,
                pose(8, "flag.toss1", [17], { length: 2 }),
                pose(12, "flag.toss1", [18], { length: 2 }),
            ],
            true,
        );
        expect(parts.map((r) => [r.held, r.marcherIds])).toEqual([
            ["flag", [17, 18]],
        ]);
    });

    it("leaves a cue for people holding different things, or nothing listed, on a row with no name of its own", () => {
        const down = cue(20, "none", [17]);
        const parts = heldRows(
            [
                rifles,
                down,
                // One with a flag and one with a rifle: no value fits both, but a cue may hold both
                pose(8, "flag.toss1", [18, 19], { length: 2 }),
                // 17 holds nothing from count 20
                pose(24, "flag.toss1", [17], { length: 2 }),
                pose(30, "rifle.toss1", [19, 20], { length: 2 }),
            ],
            true,
        );
        expect(parts.map((r) => [r.key, r.held])).toEqual([
            ["picked:rifle:0", "rifle"],
            ["picked:0", undefined],
        ]);
    });

    it("packs them together as before where the lane doesn't ask", () => {
        const parts = heldRows(
            [
                rifles,
                pose(8, "rifle.toss1", [19, 20], { length: 2 }),
                pose(8, "flag.toss1", [17, 18], { length: 2 }),
                pose(10, "flag.toss1", [17, 18], { length: 2 }),
            ],
            false,
        );
        expect(parts.map((r) => [r.key, r.held])).toEqual([
            ["picked:0", undefined],
            ["picked:1", undefined],
        ]);
    });
});
