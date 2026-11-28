// @vitest-environment node
import { describe, expect, it } from "vitest";
import { EQUIPMENT_NONE, type CueInput } from "@openmarch/core";
import { compileShowCues } from "@/cues/showCues";
import type { ShowAsset } from "@/db-functions/showAssets";
import { flagCueValues, showFlags, type ShowFlag } from "@/showAssets/flags";
import { sectionUniform } from "@/view3d/core/marchers/looks";
import { carryForModel } from "@/view3d/core/instruments/catalog";
import { equipmentKeyOf, equipmentOfKey } from "../figures/figureEquipment";
import {
    figureAtCount,
    showFigureLooks,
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
const cue = (count: number, value: string, marcherIds: number[]): CueInput => ({
    id: nextId++,
    type: "equipment",
    beatId: 100 + count,
    value,
    marcherIds,
});
const builtin = (item: string) => `builtin:equipment.${item}`;

/** The figure looks for `cues`, as the field works them out. */
const looksFor = (cues: CueInput[], flags: readonly ShowFlag[] = []) => {
    const show = compileShowCues(MARCHERS, BEATS, cues, flagCueValues(flags));
    const performers: FigurePerformer[] = MARCHERS;
    const key = equipmentKeyOf(performers, { compiled: show.compiled, flags });
    return showFigureLooks(performers, null, equipmentOfKey(key!));
};

describe("figures follow the equipment in hand (#1368)", () => {
    it("without Equipment cues, everyone keeps their own figure all show", () => {
        const { spans, looks } = looksFor([]);
        expect(spans.size).toBe(0);
        expect(looks.size).toBe(3);
    });

    it("a trumpet handed a rifle draws a rifle from that count, and their own figure before", () => {
        const figures = looksFor([cue(8, builtin("rifle"), [1])]);
        const s = figures.spans.get(1)!;
        expect(s).toBeDefined();
        const own = figures.byPerformer.get(1)!;
        expect(figureAtCount(s, 0)).toBe(own);
        expect(figureAtCount(s, 7)).toBe(own);
        const rifle = figureAtCount(s, 8);
        expect(rifle).not.toBe(own);
        // the same uniform carrying the rifle, as the 3D View dresses it
        const look = figures.looks.get(rifle)!;
        expect(look.options.carry?.model).toBe(carryForModel("rifle")!.model);
        expect(look.colors).toEqual(sectionUniform("Trumpet").colors);
        // the other trumpet keeps theirs
        expect(figures.spans.has(2)).toBe(false);
    });

    it("empty hands draw the performer holding nothing", () => {
        const figures = looksFor([cue(4, EQUIPMENT_NONE, [4])]);
        const nothing = figures.looks.get(
            figureAtCount(figures.spans.get(4)!, 4),
        )!;
        expect(nothing.options.carry ?? null).toBeNull();
    });

    it("hands a piece back on a later cue, and shares one figure for everyone holding the same", () => {
        const figures = looksFor([
            cue(8, builtin("rifle"), [1, 2]),
            cue(16, builtin("trumpet"), [1]),
        ]);
        const one = figures.spans.get(1)!;
        const two = figures.spans.get(2)!;
        expect(figureAtCount(one, 8)).toBe(figureAtCount(two, 8));
        expect(figureAtCount(one, 16)).toBe(figures.byPerformer.get(1));
        expect(figureAtCount(two, 16)).toBe(figureAtCount(two, 8));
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
        const carry = figures.looks.get(
            figureAtCount(figures.spans.get(1)!, 8),
        )!.options.carry;
        expect(carry?.model).toBe("flag6");
        expect(carry?.options).toMatchObject({ silkShape: "swing" });
        expect(carry).not.toHaveProperty("artwork");
    });

    it("the key leaves out everyone no Equipment cue reaches", () => {
        const show = compileShowCues(MARCHERS, BEATS, [
            cue(8, builtin("rifle"), [1]),
        ]);
        const key = equipmentKeyOf(MARCHERS, {
            compiled: show.compiled,
            flags: [],
        })!;
        expect(
            (JSON.parse(key) as { rows: [number][] }).rows.map((r) => r[0]),
        ).toEqual([1]);
    });

    it("the key is empty without Equipment cues", () => {
        const show = compileShowCues(MARCHERS, BEATS, []);
        expect(
            equipmentKeyOf(MARCHERS, { compiled: show.compiled, flags: [] }),
        ).toBe("");
    });
});
