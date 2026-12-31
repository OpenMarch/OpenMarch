import { describe, expect, it } from "vitest";
import { CUE_LIBRARY } from "../library";
import { values as flagValues } from "../library/guardFlag";
import { values as rifleValues } from "../library/guardRifle";
import { values as sabreValues } from "../library/guardSabre";
import { values as swingValues } from "../library/guardSwing";

/**
 * `CUE_LIBRARY`'s ids, in order, around the guard families' Position
 * values. Each family's own ids are pinned in a test of its own
 * (`guardFlag.test.ts`, `guardRifle.test.ts`, `guardSabre.test.ts`,
 * `guardSwing.test.ts`), so a family that adds a value edits only that
 * file.
 */
const IDS_BEFORE_GUARD = [
    "builtin:equipment.flag",
    "builtin:equipment.swingFlag",
    "builtin:equipment.doubleSwingFlag",
    "builtin:equipment.rifle",
    "builtin:equipment.sabre",
    "builtin:equipment.trumpet",
    "builtin:equipment.mellophone",
    "builtin:equipment.baritone",
    "builtin:equipment.euphonium",
    "builtin:equipment.trombone",
    "builtin:equipment.bassTrombone",
    "builtin:equipment.tuba",
    "builtin:equipment.sousaphone",
    "builtin:equipment.piccolo",
    "builtin:equipment.flute",
    "builtin:equipment.clarinet",
    "builtin:equipment.bassClarinet",
    "builtin:equipment.sopranoSax",
    "builtin:equipment.altoSax",
    "builtin:equipment.tenorSax",
    "builtin:equipment.bariSax",
    "builtin:equipment.snare",
    "builtin:equipment.tenors",
    "builtin:equipment.bassDrum",
    "builtin:equipment.cymbals",
    "builtin:equipment.none",
    "builtin:equipment.usual",
    "builtin:equipment.winds",
    "builtin:equipment.battery",
    "builtin:horn.up",
    "builtin:horn.down",
    "builtin:horn.trail",
    "builtin:battery.playing",
    "builtin:battery.sticksIn",
    "builtin:battery.sticksDown",
];
const IDS_AFTER_GUARD = [
    "builtin:silk.plain",
    "builtin:look.band",
    "builtin:look.guard",
    "builtin:facing.front",
    "builtin:facing.back",
    "builtin:facing.side1",
    "builtin:facing.side2",
    "builtin:facing.turnLeft",
    "builtin:facing.turnRight",
    "builtin:facing.travel",
    "builtin:facing.angle",
    "builtin:facing.point",
    "builtin:posture.neutral",
    "builtin:posture.position",
    "builtin:posture.plie",
    "builtin:posture.kneel",
    "builtin:posture.lunge",
    "builtin:posture.barLunge",
    "builtin:posture.rondDeJambe",
    "builtin:visible.on",
    "builtin:visible.off",
];

describe("the cue library", () => {
    it("keeps the same ids in the same order, the guard families' between them: flag, rifle, sabre, swing", () => {
        const ids = (values: readonly { id: string }[]) =>
            values.map((v) => v.id);
        expect(ids(CUE_LIBRARY)).toEqual([
            ...IDS_BEFORE_GUARD,
            ...ids(flagValues),
            ...ids(rifleValues),
            ...ids(sabreValues),
            ...ids(swingValues),
            ...IDS_AFTER_GUARD,
        ]);
    });

    it("has no id twice", () => {
        const ids = CUE_LIBRARY.map((v) => v.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it("takes each guard family's values from its own file", () => {
        for (const [family, values] of [
            ["flag", flagValues],
            ["rifle", rifleValues],
            ["sabre", sabreValues],
            ["swing", swingValues],
        ] as const) {
            expect(values.length).toBeGreaterThan(0);
            for (const v of values) {
                expect(v.id.startsWith(`builtin:${family}.`)).toBe(true);
                expect(v.fits).toEqual([family]);
                expect(CUE_LIBRARY).toContain(v);
            }
        }
    });
});
