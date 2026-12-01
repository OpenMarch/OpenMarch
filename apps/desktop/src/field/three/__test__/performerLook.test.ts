// @vitest-environment node
import { describe, expect, it } from "vitest";
import { EQUIPMENT_NONE, type CueInput } from "@openmarch/core";
import { compileShowCues } from "@/cues/showCues";
import type { ShowAsset } from "@/db-functions/showAssets";
import { flagCueValues, showFlags, type ShowFlag } from "@/showAssets/flags";
import { sectionUniform } from "@/view3d/core/marchers/looks";
import { carryForModel } from "@/view3d/core/instruments/catalog";
import {
    dressOptions,
    performerLook,
} from "@/view3d/window/performers/performerChannel";
import { showFlagOf } from "@/view3d/core/marchers/equipmentSpans";
import {
    figureAt,
    figureFingerprint,
    figuresKey,
    showFigureLooks,
    type FigureEvent,
    type FigurePerformer,
} from "../figures/figureLooks";

/** Two trumpets, a Color Guard flag and a snare over 32 counts (beat ids 100–131). */
const MARCHERS = [
    { id: 1, section: "Trumpet" },
    { id: 2, section: "Trumpet" },
    { id: 3, section: "Color Guard" },
    { id: 4, section: "Snare" },
];
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 32 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
let nextId = 1;
const cue = (
    count: number,
    value: string,
    marcherIds: number[],
    extra: Partial<CueInput> = {},
): CueInput => ({
    id: nextId++,
    type: "equipment",
    beatId: 100 + count,
    value,
    marcherIds,
    ...extra,
});
const builtin = (item: string) => `builtin:equipment.${item}`;
/** A show flag (fork #985) whose Artwork's hash is `c` repeated */
const flagAsset = (id: string, c: string, shape = "rectangle"): ShowAsset => ({
    id,
    versionHash: "a".repeat(64),
    kind: "flag",
    name: id,
    parts: { artwork: c.repeat(64), thumbnail: c.repeat(64) },
    sidecar: { shape, width: 1200, height: 800 },
    credits: {},
    createdAt: "2026-11-25 12:00:00",
});

/** The figure looks for `cues`, as the field works them out from the shared `performerLook`. */
const looksFor = (cues: CueInput[], flags: readonly ShowFlag[] = []) => {
    const show = compileShowCues(MARCHERS, BEATS, cues, flagCueValues(flags));
    const flagOf = showFlagOf(flags);
    const performers: FigurePerformer[] = MARCHERS;
    return showFigureLooks(performers, null, (id, base) =>
        performerLook(show.compiled, id, base, {
            secondsPerCount: () => 0.5,
            flagOf,
        }),
    );
};
/** The figure a performer draws at count `t`, settled (no fade under way) */
const settled = (events: readonly FigureEvent[], t: number) => {
    const pick = figureAt(events, t);
    expect(pick.from).toBe(pick.to);
    return pick.to;
};

describe("figures follow what the cues do to how a performer looks (#1368)", () => {
    it("without Equipment cues, everyone keeps their own figure all show", () => {
        const { timeline, looks } = looksFor([]);
        expect(timeline.size).toBe(0);
        expect(looks.size).toBe(3);
    });

    it("a trumpet handed a rifle draws a rifle from that count, and their own figure before", () => {
        const figures = looksFor([cue(8, builtin("rifle"), [1])]);
        const s = figures.timeline.get(1)!;
        expect(s).toBeDefined();
        const own = figures.byPerformer.get(1)!;
        expect(settled(s, 0)).toBe(own);
        expect(settled(s, 7)).toBe(own);
        const rifle = settled(s, 8);
        expect(rifle).not.toBe(own);
        // the same uniform carrying the rifle, as the 3D View dresses it
        const look = figures.looks.get(rifle)!;
        expect(look.options.carry?.model).toBe(carryForModel("rifle")!.model);
        expect(look.colors).toEqual(sectionUniform("Trumpet").colors);
        // the other trumpet keeps theirs
        expect(figures.timeline.has(2)).toBe(false);
    });

    it("empty hands draw the performer holding nothing", () => {
        const figures = looksFor([cue(4, EQUIPMENT_NONE, [4])]);
        const nothing = figures.looks.get(
            settled(figures.timeline.get(4)!, 4),
        )!;
        expect(nothing.options.carry ?? null).toBeNull();
    });

    it("hands a piece back on a later cue, and shares one figure for everyone holding the same", () => {
        const figures = looksFor([
            cue(8, builtin("rifle"), [1, 2]),
            cue(16, builtin("trumpet"), [1]),
        ]);
        const one = figures.timeline.get(1)!;
        const two = figures.timeline.get(2)!;
        expect(settled(one, 8)).toBe(settled(two, 8));
        expect(settled(one, 16)).toBe(figures.byPerformer.get(1));
        expect(settled(two, 16)).toBe(settled(two, 8));
    });

    it("a show flag is the 6 ft flag in its silk shape, painted with its design (#1385)", () => {
        const flags = showFlags([flagAsset("opener", "c", "swing")]);
        const figures = looksFor([cue(8, flags[0].value, [1])], flags);
        const carry = figures.looks.get(settled(figures.timeline.get(1)!, 8))!
            .options.carry;
        expect(carry?.model).toBe("flag6");
        expect(carry?.options).toMatchObject({ silkShape: "swing" });
        // the design by its Artwork's hash: what the bake paints, and part of the fingerprint
        expect(carry?.artwork).toBe("c".repeat(64));
    });

    it("editing a flag's design changes only its holders' figures (#1385)", () => {
        const opener = flagAsset("opener", "c");
        const ballad = flagAsset("ballad", "d");
        const cues = (flags: readonly ShowFlag[]) => [
            cue(8, flags[0].value, [1]),
            cue(8, flags[1].value, [3]),
        ];
        const before = showFlags([opener, ballad]);
        const a = looksFor(cues(before), before);
        // the opener painted again: its Artwork's hash changes, the cues still hand it out
        const edited = showFlags([
            { ...opener, parts: { ...opener.parts, artwork: "e".repeat(64) } },
            ballad,
        ]);
        const b = looksFor(cues(edited), edited);
        // the opener's holder gets a new figure from count 8, and keeps their own before it
        expect(settled(b.timeline.get(1)!, 8)).not.toBe(
            settled(a.timeline.get(1)!, 8),
        );
        expect(settled(b.timeline.get(1)!, 0)).toBe(
            settled(a.timeline.get(1)!, 0),
        );
        // the ballad's holder and everyone's own figures are unchanged
        expect(settled(b.timeline.get(3)!, 8)).toBe(
            settled(a.timeline.get(3)!, 8),
        );
        expect(b.byPerformer).toEqual(a.byPerformer);
        // so only one look is new
        const added = [...b.looks.keys()].filter((f) => !a.looks.has(f));
        expect(added).toEqual([settled(b.timeline.get(1)!, 8)]);
        // and a flag added to the show changes no one's figure
        const more = showFlags([flagAsset("closer", "f"), opener, ballad]);
        const c = looksFor(cues(more.slice(1)), more);
        expect(figuresKey(c)).toBe(figuresKey(a));
    });

    it("the guard's swing flag and sabre are figures of their own, as the 3D View draws them (#1367)", () => {
        const figures = looksFor([
            cue(4, builtin("swingFlag"), [3]),
            cue(8, builtin("sabre"), [3]),
            cue(12, builtin("doubleSwingFlag"), [3]),
        ]);
        const events = figures.timeline.get(3)!;
        const own = figures.byPerformer.get(3)!;
        const at = [0, 4, 8, 12].map((c) => settled(events, c));
        expect(at[0]).toBe(own);
        // four pieces, four figures
        expect(new Set(at).size).toBe(4);
        expect(
            at.map((f) => figures.looks.get(f)!.options.carry?.model),
        ).toEqual(["flag6", "swingFlag", "sabre", "doubleSwingFlag"]);
        // each in the guard's uniform and hold, as the 3D View dresses the same dress
        const show = compileShowCues(MARCHERS, BEATS, [
            cue(4, builtin("swingFlag"), [3]),
            cue(8, builtin("sabre"), [3]),
            cue(12, builtin("doubleSwingFlag"), [3]),
        ]);
        const look = performerLook(
            show.compiled,
            3,
            sectionUniform("Color Guard").options.carry,
            { secondsPerCount: () => 0.5 },
        );
        expect(look.dresses.map((d) => d.carry?.model)).toEqual([
            "flag6",
            "swingFlag",
            "sabre",
            "doubleSwingFlag",
        ]);
        look.dresses.forEach((dress, k) =>
            expect(figures.looks.get(at[k])!).toEqual(
                sectionUniform(
                    "Color Guard",
                    "up",
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    { ...dressOptions(dress) },
                ),
            ),
        );
        // and its own fingerprint: a sabre and a swing flag never share one with the flag
        const fingerprints = at.map((f) =>
            figureFingerprint(figures.looks.get(f)!),
        );
        expect(fingerprints).toEqual(at);
    });

    it("a cue that changes nobody's look adds no figures (facing turns the picture)", () => {
        const figures = looksFor([
            cue(8, "builtin:facing.back", [1, 2], { type: "facing" }),
        ]);
        expect(figures.timeline.size).toBe(0);
        expect(figures.looks.size).toBe(3);
    });

    it("horns down on a cue: the same trumpet held down from its count", () => {
        const figures = looksFor([
            cue(8, "builtin:horn.down", [1], {
                type: "position",
                transition: 1,
            }),
        ]);
        const events = figures.timeline.get(1)!;
        const own = figures.byPerformer.get(1)!;
        expect(settled(events, 0)).toBe(own);
        const down = settled(events, 8);
        expect(down).not.toBe(own);
        const look = figures.looks.get(down)!;
        expect(look.options.hold).toBe("carry");
        expect(look.options.carry?.model).toBe(
            figures.looks.get(own)!.options.carry?.model,
        );
    });

    it("fades across a transition as the 3D View moves it: 4 counts landing on 8 run from 5 to 8", () => {
        const figures = looksFor([
            cue(8, "builtin:horn.down", [1, 2], {
                type: "position",
                transition: 4,
            }),
        ]);
        const events = figures.timeline.get(1)!;
        const own = figures.byPerformer.get(1)!;
        const mid = figureAt(events, 6.5);
        expect(mid.from).toBe(own);
        expect(figures.looks.get(mid.to)!.options.hold).toBe("carry");
        expect(mid.mix).toBeCloseTo(0.5, 5);
        expect(figureAt(events, 5)).toMatchObject({ from: own, mix: 0 });
        expect(figureAt(events, 8)).toEqual({
            from: mid.to,
            to: mid.to,
            mix: 1,
        });
        // both trumpets share the held-down figure
        expect(settled(figures.timeline.get(2)!, 8)).toBe(mid.to);
    });

    it("a new piece starts on its default hold, then follows the horn cues on it", () => {
        const figures = looksFor([
            cue(4, "builtin:horn.down", [1], {
                type: "position",
                transition: 1,
            }),
            cue(8, builtin("mellophone"), [1]),
        ]);
        const events = figures.timeline.get(1)!;
        const atMello = figures.looks.get(settled(events, 8))!;
        expect(atMello.options.carry?.model).toBe("mellophone");
        expect(atMello.options.hold).toBe("up");
    });

    it("empty hands hold nothing however the cues would hold it", () => {
        const figures = looksFor([
            cue(2, "builtin:horn.down", [1], {
                type: "position",
                transition: 1,
            }),
            cue(4, EQUIPMENT_NONE, [1]),
        ]);
        const look = figures.looks.get(settled(figures.timeline.get(1)!, 4))!;
        expect(look.options.carry ?? null).toBeNull();
        expect(look.options.hold).toBe("up");
    });
    it("the 3D View's meshes and poses come from the same look the figures bake", () => {
        const show = compileShowCues(MARCHERS, BEATS, [
            cue(8, builtin("mellophone"), [1]),
            cue(16, "builtin:horn.down", [1], {
                type: "position",
                transition: 1,
            }),
        ]);
        const trumpet = sectionUniform("Trumpet").options.carry;
        const look = performerLook(show.compiled, 1, trumpet, {
            secondsPerCount: () => 0.5,
        });
        // one mesh per dress: their own trumpet, then the mellophone
        expect(look.dresses.map((d) => d.carry?.model)).toEqual([
            trumpet?.model,
            "mellophone",
        ]);
        // the poses say which dress draws, and how it's held
        const at = (c: number) =>
            [...look.poses].reverse().find((e) => e.from <= c)!;
        expect(at(4)).toMatchObject({ held: 0, state: "up" });
        expect(at(8)).toMatchObject({ held: 1 });
        expect(at(16)).toMatchObject({ held: 1, state: "carry" });
        // and each whole look is one figure
        expect(look.looks).toEqual([
            { carry: trumpet, hold: "up" },
            { carry: look.dresses[1].carry, hold: "up" },
            { carry: look.dresses[1].carry, hold: "carry" },
        ]);
    });
    it("the figures' key is equal while nothing drawn changes, and changes when a figure does", () => {
        const rifle = cue(8, builtin("rifle"), [1]);
        const a = figuresKey(looksFor([rifle]));
        expect(figuresKey(looksFor([rifle]))).toBe(a);
        // a cue that changes no one's look keeps it
        expect(
            figuresKey(
                looksFor([
                    rifle,
                    cue(4, "builtin:facing.back", [2], { type: "facing" }),
                ]),
            ),
        ).toBe(a);
        // the same piece on another count, or another piece, changes it
        expect(figuresKey(looksFor([cue(9, builtin("rifle"), [1])]))).not.toBe(
            a,
        );
        expect(figuresKey(looksFor([cue(8, builtin("sabre"), [1])]))).not.toBe(
            a,
        );
    });
});
