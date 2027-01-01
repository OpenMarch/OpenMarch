import { describe, expect, it } from "vitest";
import type { TravelPath } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import type Marcher from "@/global/classes/Marcher";
import { LOWER_BODY_KEYS } from "@/shortcuts/definitions";
import en from "../../../i18n/en.json";
import {
    LOWER_BODY_STANDING,
    LOWER_BODY_VALUES,
    directionsFor,
    keyOfShape,
    lowerBodyAlready,
    lowerBodyAt,
    lowerBodyLength,
    lowerBodyValueName,
    marchesThrough,
    planLowerBodyChange,
    planLowerBodySet,
    shapeChoices,
    shapeFrom,
    shapeOfKey,
    type LowerBodyShape,
} from "../lowerBody";
import { lowerBodyShapeName } from "../lowerBodyNames";
import { lowerBodyLane } from "../equipmentLane";
import { compileShowCues } from "../showCues";

const beats = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 32 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const marchers = [1, 2].map(
    (id) =>
        ({
            id,
            section: id === 1 ? "Rifle" : "Trumpet",
            drill_prefix: "R",
            drill_order: id,
            name: "",
            type: "marcher",
        }) as unknown as Marcher,
);
const value = (name: string) => `builtin:posture.${name}`;
const cue = (
    id: number,
    count: number,
    name: string,
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id,
    type: "posture",
    beatId: 100 + count,
    value: value(name),
    settings: {},
    length: null,
    transition: null,
    marcherIds: [1, 2],
    label: null,
    notes: null,
    createdAt: `2026-12-31 10:00:0${id}`,
    updatedAt: "",
    ...extra,
});
const shape = (
    name: string,
    settings: LowerBodyShape["settings"] = {},
): LowerBodyShape => ({ value: value(name), settings });
const compiledOf = (cues: DatabaseCue[]) =>
    compileShowCues(marchers, beats, cues).compiled;

/** The English text, by its dotted key */
const t = (key: string, params: Record<string, string | number> = {}) => {
    const text = key
        .split(".")
        .reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], en);
    if (typeof text !== "string") throw new Error(`no text for ${key}`);
    return text.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k]));
};
const nameOf = (s: LowerBodyShape, short = false) =>
    lowerBodyShapeName(s, t, short);

describe("a lower body shape's name", () => {
    it("every choice is named, by its own words, with a short form that is no longer", () => {
        const names = LOWER_BODY_KEYS.map((key) => {
            const own = shapeOfKey(key);
            expect(keyOfShape(own, LOWER_BODY_KEYS)).toBe(key);
            expect(nameOf(own, true).length).toBeLessThanOrEqual(
                nameOf(own).length,
            );
            t(`cues.lowerBodyMenu.${key}`);
            return nameOf(own);
        });
        expect(new Set(names).size).toBe(LOWER_BODY_KEYS.length);
    });

    it("says the angle or the position no choice has, and leaves the foot out", () => {
        expect(nameOf(shape("lunge", { direction: 90 }))).toBe("Lunge left");
        expect(nameOf(shape("lunge", { direction: 90, foot: "right" }))).toBe(
            "Lunge left",
        );
        expect(nameOf(shape("lunge", { direction: 30 }))).toBe("Lunge 30°");
        expect(nameOf(shape("plie", { position: "2" }))).toBe("Plié in 2nd");
        expect(nameOf(shape("plie", { position: "4", depth: "grand" }))).toBe(
            "Grand plié in 4th",
        );
        expect(nameOf(shape("position", { position: "5" }), true)).toBe("5th");
    });

    it("every setting a shape offers has words", () => {
        for (const id of LOWER_BODY_VALUES) {
            const own = { value: id, settings: { position: "4" } };
            t(`cues.lowerBodyValue.${lowerBodyValueName(id)}`);
            for (const f of shapeChoices(own, "foot")?.options ?? [])
                t(`cues.lane.foot.${f}`);
            for (const d of shapeChoices(own, "depth")?.options ?? [])
                t(`cues.lowerBodyMenu.${d}Plie`);
            for (const h of shapeChoices(own, "height")?.options ?? [])
                t(`cues.lane.rondHeights.${h}`);
            for (const p of shapeChoices(own, "position")?.options ?? [])
                if (p !== "standing") t(`cues.lowerBodyMenu.position${p}`);
        }
        expect(shapeChoices(shape("rondDeJambe"), "way")?.options).toEqual([
            "outward",
            "inward",
        ]);
    });
});

describe("what a choice sets", () => {
    it("a plié bends in the dance position they stand in; a position keeps the foot in front", () => {
        const fourth = shape("position", { position: "4", foot: "right" });
        expect(shapeFrom("grandPlie", fourth)).toEqual(
            shape("plie", { position: "4", foot: "right", depth: "grand" }),
        );
        expect(shapeFrom("position5", fourth).settings).toEqual({
            position: "5",
            foot: "right",
        });
        expect(shapeFrom("demiPlie", shape("lunge")).settings).toEqual({
            depth: "demi",
        });
        expect(shapeFrom("lungeLeft", fourth).settings).toEqual({
            direction: 90,
        });
    });

    it("a kneel goes no further round than a hip opens; a lunge goes all eight ways", () => {
        expect(directionsFor(value("lunge"))).toHaveLength(8);
        expect(directionsFor(value("kneel"))).toEqual([
            "Forward",
            "ForwardLeft",
            "Left",
            "Right",
            "ForwardRight",
        ]);
    });

    it("they are in it already on its counts, not while still on the way in", () => {
        const compiled = compiledOf([
            cue(1, 8, "lunge", { settings: { direction: 90 } }),
        ]);
        const already = (key: "stand" | "lungeLeft", count: number) =>
            lowerBodyAlready({ compiled, key, marcherIds: [1, 2], count });
        expect(already("stand", 0)).toBe(true);
        expect(lowerBodyAt(compiled, 1, 7).value).toBe(LOWER_BODY_STANDING);
        expect(already("lungeLeft", 8)).toBe(true);
        expect(already("stand", 8)).toBe(false);
    });

    it("only a rond de jambe has a length, no longer than the room", () => {
        expect(lowerBodyLength(value("lunge"), 8)).toBeNull();
        const own = lowerBodyLength(value("rondDeJambe"), 99)!;
        expect(own).toBeGreaterThan(1);
        expect(lowerBodyLength(value("rondDeJambe"), 1)).toBe(1);
    });
});

describe("setting and changing", () => {
    const set = (cues: DatabaseCue[], own: LowerBodyShape, ids: number[]) =>
        planLowerBodySet({
            cues,
            groups: [{ shape: own, length: null, marcherIds: ids }],
            beatId: 108,
            labelFor: () => null,
        });

    it("makes a cue, joins the one there that does the same, and leaves another", () => {
        const left = shape("lunge", { direction: 90 });
        expect(set([], left, [1, 2]).newCues).toMatchObject([
            { type: "posture", beatId: 108, marcherIds: [1, 2] },
        ]);
        const same = cue(1, 8, "lunge", {
            settings: { direction: 90 },
            marcherIds: [1],
        });
        const joined = set([same], left, [2]);
        expect(joined.newCues).toEqual([]);
        expect(joined.modifiedCues).toMatchObject([
            { id: 1, marcherIds: [1, 2] },
        ]);
        const other = cue(1, 8, "kneel", { marcherIds: [1, 2] });
        const taken = set([other], left, [2]);
        expect(taken.modifiedCues).toMatchObject([{ id: 1, marcherIds: [1] }]);
        expect(taken.newCues).toMatchObject([{ marcherIds: [2] }]);
    });

    const change = (
        c: DatabaseCue,
        to: { value?: string; settings?: Record<string, unknown> },
    ) =>
        planLowerBodyChange({
            cues: [c],
            cueId: c.id,
            room: 8,
            relabelFor: () => null,
            ...to,
        }).modifiedCues[0];

    it("Change to keeps the settings the new shape takes", () => {
        const back = cue(1, 8, "lunge", { settings: { direction: 180 } });
        expect(change(back, { value: value("barLunge") })).toMatchObject({
            value: value("barLunge"),
            settings: { direction: 180 },
        });
        // a kneel can't go back: it faces ahead
        expect(change(back, { value: value("kneel") })?.settings).toEqual({});
        expect(change(back, { settings: { direction: 180 } })).toBeUndefined();
    });

    it("into a rond de jambe it gets a length and no change; out of one it lasts", () => {
        const lunge = cue(1, 8, "lunge", { transition: 3 });
        const rond = change(lunge, { value: value("rondDeJambe") })!;
        expect(rond.length).toBeGreaterThan(0);
        expect(rond.transition).toBeNull();
        expect(
            change(cue(1, 8, "rondDeJambe", { length: 4 }), {
                value: value("lunge"),
            }),
        ).toMatchObject({ length: null });
    });
});

describe("the Lower body lane", () => {
    const path = (moving: (count: number) => boolean): TravelPath => ({
        steps: Array.from({ length: 32 }, (_, c) => (moving(c) ? 0 : null)),
        headingAt: () => 0,
        headingAtEnd: () => 0,
    });

    it("marks a cue its performers march all through, and only that one", () => {
        const through = { from: 8, to: 16, value: value("lunge") };
        expect(
            marchesThrough(
                path(() => true),
                through,
            ),
        ).toBe(true);
        expect(
            marchesThrough(
                path((c) => c < 12),
                through,
            ),
        ).toBe(false);
        expect(
            marchesThrough(
                path(() => true),
                { ...through, value: LOWER_BODY_STANDING },
            ),
        ).toBe(false);
        expect(marchesThrough(undefined, through)).toBe(false);
    });

    it("has one row for performers doing the same, whatever they hold, with the way in drawn apart", () => {
        const cues = [cue(1, 8, "kneel"), cue(2, 16, "neutral")];
        const show = compileShowCues(marchers, beats, cues);
        const lane = lowerBodyLane({
            compiled: show.compiled,
            cues,
            usual: show.usual,
            paths: (id) => path((c) => id === 2 && c >= 8),
        });
        // the second marches through the kneel
        expect(lane.rows).toHaveLength(2);
        const kneels = lane.rows.map((r) =>
            r.pieces.find((p) => p.cueId === 1 && p.kind !== "transition"),
        );
        expect(kneels.map((p) => !!p?.marching)).toEqual([false, true]);
        expect(
            lane.rows[0]!.pieces.some(
                (p) => p.kind === "transition" && p.to === 8,
            ),
        ).toBe(true);
        const alike = lowerBodyLane({
            compiled: show.compiled,
            cues,
            usual: show.usual,
        });
        expect(alike.rows).toHaveLength(1);
    });
});
