import { describe, expect, it } from "vitest";
import { HAIR_COLORS } from "../hair";
import { SKIN_TONES, defaultPerformerBody } from "../looks";
import {
    PERSON_TONES,
    RESET_PERSON,
    isPicked,
    parsePersonJson,
    patchPerson,
} from "../person";

const ids = Array.from({ length: 200 }, (_, i) => i + 1);
const body = (id: number, picks = {}) =>
    defaultPerformerBody(id, { varyHeight: true, picks });

describe("a performer's picks", () => {
    it("take the place of what the marcher ID gives", () => {
        for (const id of ids) {
            const own = body(id);
            const picked = body(id, {
                hairStyle: "locsDown",
                hairColor: "copper",
                skinTone: 5,
                frame: "masculine",
                build: "full",
                height: 110,
            });
            expect(picked.bodyType).toBe("masculine-full");
            expect(picked.skinTone).toBe(SKIN_TONES[5]);
            expect(picked.heightClass).toBe(1.1);
            expect(picked.hair).toMatchObject({
                style: "locsDown",
                color: HAIR_COLORS.copper,
                length: own.hair!.length,
            });
        }
    });

    it("leave the rest as it was", () => {
        for (const id of ids) {
            const own = body(id);
            expect(body(id, {})).toEqual(own);
            expect(body(id, { height: 90 })).toEqual({
                ...own,
                heightClass: 0.9,
            });
            expect(body(id, { hairStyle: "puff" })).toEqual({
                ...own,
                hair: { ...own.hair, style: "puff" },
            });
        }
    });

    it("win over the group's hair", () => {
        const { hair } = defaultPerformerBody(3, {
            hair: "up",
            picks: { hairStyle: "loose" },
        });
        expect(hair?.style).toBe("loose");
    });

    it("keep everyone one height at low quality", () => {
        expect(
            defaultPerformerBody(3, { picks: { height: 110 } }).heightClass,
        ).toBe(1);
    });

    it("stay through a shuffle, which changes the rest", () => {
        const looks = new Set(
            ids.map((seed) => {
                const b = body(1, { seed, skinTone: 2 });
                expect(b.skinTone).toBe(SKIN_TONES[2]);
                return JSON.stringify(b);
            }),
        );
        expect(looks.size).toBeGreaterThan(150);
    });

    it("cover every skin tone", () => {
        expect(PERSON_TONES).toHaveLength(SKIN_TONES.length);
    });
});

describe("stored picks", () => {
    it("lose only what this build can't read", () => {
        expect(
            parsePersonJson('{"hairStyle":"mohawk","build":"slim","hat":1}'),
        ).toEqual({ build: "slim" });
        expect(parsePersonJson("{")).toEqual({});
        expect(parsePersonJson("[]")).toEqual({});
    });

    it("take a patch: null clears, absent keeps", () => {
        const picks = { build: "slim", height: 95, seed: 4 } as const;
        expect(patchPerson(picks, { height: null, skinTone: 1 })).toEqual({
            build: "slim",
            skinTone: 1,
            seed: 4,
        });
        expect(patchPerson(picks, RESET_PERSON)).toEqual({});
    });

    it("a shuffled performer isn't an edited one", () => {
        expect(isPicked({ seed: 3 })).toBe(false);
        expect(isPicked({ seed: 3, skinTone: 0 })).toBe(true);
        expect(isPicked(undefined)).toBe(false);
    });
});
