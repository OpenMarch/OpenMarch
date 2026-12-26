// @vitest-environment node
import { describe, expect, it } from "vitest";
import { HOLD_STATES, hold, type HoldFamily } from "../../instruments/holds";
import before from "./holds-before.json";

/**
 * Every family's hold in every state, as `hold()` gave it before the guard
 * tables moved out of `holds.ts` (captured from the untouched code). Moving
 * them must change nothing a performer draws. The rifle's rows are the one
 * change on purpose: right flat in every state (owner, 2026-12-12), captured
 * again then and the other rows left as they were. The flag's rows changed
 * on purpose the same way: carry in every state (2026-12-12), where it was
 * presented when up. The swing flags' rows changed on purpose (2026-12-21):
 * down 45 is a place on the swing wheel (`WHEEL` in guard/swing.ts), its
 * elbow soft and its silk flat to the audience.
 */
const FAMILIES: HoldFamily[] = [
    "trumpet",
    "mellophone",
    "baritone",
    "euphonium",
    "trombone",
    "bassTrombone",
    "contra",
    "sousaphone",
    "flute",
    "piccolo",
    "clarinet",
    "bassClarinet",
    "sax",
    "bariSax",
    "snare",
    "tenors",
    "bass",
    "cymbals",
    "flag",
    "swingFlag",
    "doubleSwingFlag",
    "rifle",
    "sabre",
];

describe("hold() is unchanged by the guard split", () => {
    it("covers every captured hold", () => {
        expect(Object.keys(before).length).toBe(
            FAMILIES.length * HOLD_STATES.length,
        );
    });
    for (const family of FAMILIES)
        for (const state of HOLD_STATES)
            it(`${family}:${state}`, () => {
                const now = JSON.parse(JSON.stringify(hold(family, state)));
                expect(now).toEqual(
                    (before as Record<string, unknown>)[`${family}:${state}`],
                );
            });
});
