// @vitest-environment node
import { describe, expect, it } from "vitest";
import { EQUIPMENT_NONE, type CueInput } from "@openmarch/core";
import { compileShowCues } from "@/cues/showCues";
import type { ShowAsset } from "@/db-functions/showAssets";
import { flagCueValues, showFlags, type ShowFlag } from "@/showAssets/flags";
import { sectionUniform } from "@/view3d/core/marchers/looks";
import { carryForModel } from "@/view3d/core/instruments/catalog";
import { figureChannelOfKey, figureCueKeyOf } from "../figures/figureCues";
import {
    figureAt,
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

/** The figure looks for `cues`, as the field works them out. */
const cuesOf = (
    show: ReturnType<typeof compileShowCues>,
    flags: readonly { value: string; shape: ShowFlag["shape"] }[] = [],
) => ({
    compiled: show.compiled,
    flags,
    secondsPerCount: () => 0.5,
});
const looksFor = (cues: CueInput[], flags: readonly ShowFlag[] = []) => {
    const show = compileShowCues(MARCHERS, BEATS, cues, flagCueValues(flags));
    const performers: FigurePerformer[] = MARCHERS;
    const key = figureCueKeyOf(performers, cuesOf(show, flags));
    return showFigureLooks(performers, null, figureChannelOfKey(key!));
};
/** The figure a performer draws at count `t`, settled (no fade under way) */
const settled = (events: readonly FigureEvent[], t: number) => {
    const pick = figureAt(events, t);
    expect(pick.from).toBe(pick.to);
    return pick.to;
};

describe("figures follow the equipment in hand (#1368)", () => {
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

    it("a show flag is the 6 ft flag in its silk shape; its design stays out of the look (#1385)", () => {
        const asset: ShowAsset = {
            id: "opener",
            versionHash: "a".repeat(64),
            kind: "flag",
            name: "Opener silk",
            parts: { artwork: "c".repeat(64), thumbnail: "c".repeat(64) },
            sidecar: { shape: "swing", width: 1200, height: 800 },
            credits: {},
            createdAt: "2026-11-25 12:00:00",
        };
        const flags = showFlags([asset]);
        const figures = looksFor([cue(8, flags[0].value, [1])], flags);
        const carry = figures.looks.get(settled(figures.timeline.get(1)!, 8))!
            .options.carry;
        expect(carry?.model).toBe("flag6");
        expect(carry?.options).toMatchObject({ silkShape: "swing" });
        expect(carry).not.toHaveProperty("artwork");
    });

    it("the key leaves out everyone no Equipment cue reaches", () => {
        const show = compileShowCues(MARCHERS, BEATS, [
            cue(8, builtin("rifle"), [1]),
        ]);
        const key = figureCueKeyOf(MARCHERS, cuesOf(show))!;
        expect(
            (JSON.parse(key) as { rows: [number][] }).rows.map((r) => r[0]),
        ).toEqual([1]);
    });

    it("the key is empty without Equipment cues", () => {
        const show = compileShowCues(MARCHERS, BEATS, []);
        expect(figureCueKeyOf(MARCHERS, cuesOf(show))).toBe("");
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
});
