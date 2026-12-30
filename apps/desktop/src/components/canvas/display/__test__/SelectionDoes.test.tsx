import { cleanup, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { VISIBLE_OFF, type CueInput } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { compileShowCues } from "@/cues/showCues";
import type { CueCommands } from "@/cues/useCueCommands";
import { DoesEntries } from "../SelectionDoes";

/** Trumpets 1–4, Tubas 5–8 and a Color Guard 9–12 over 48 counts */
const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);
const TRUMPETS = range(1, 4);
const TUBAS = range(5, 8);
const GUARD = range(9, 12);
const EVERYONE = [...TRUMPETS, ...TUBAS, ...GUARD];
const MARCHERS = EVERYONE.map((id) => ({
    id,
    type: "marcher",
    section: id <= 4 ? "Trumpet" : id <= 8 ? "Tuba" : "Color Guard",
}));
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 48 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];

let nextId = 1;
const cue = (
    type: CueInput["type"],
    count: number,
    value: string,
    marcherIds: number[],
    extra: Partial<CueInput> = {},
): CueInput => ({
    id: nextId++,
    type,
    beatId: 100 + count,
    value: value.includes(":") ? value : `builtin:${type}.${value}`,
    marcherIds,
    ...extra,
});

/** The readout's entries for `selectedIds` on `count`, as text by kind */
const entries = (
    cues: readonly CueInput[],
    selectedIds: readonly number[],
    count = 8,
) => {
    // One readout at a time: a test may read several
    cleanup();
    const commands = {
        show: {
            ...compileShowCues(MARCHERS, BEATS, cues),
            cues,
            marchers: MARCHERS,
            propIds: new Set<number>(),
            flags: [],
            values: [],
        },
        count,
        selectedIds,
        facingIds: selectedIds,
    } as unknown as CueCommands;
    const { queryByTestId } = render(
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={new QueryClient()}>
                <DoesEntries commands={commands} />
            </QueryClientProvider>
        </TolgeeProvider>,
    );
    const entry = (kind: string) => queryByTestId(`selection-does-${kind}`);
    return {
        equipment: entry("equipment")?.textContent ?? null,
        facing: entry("facing")?.textContent ?? null,
        visible: entry("visible")?.textContent ?? null,
        entry,
    };
};

describe("the readout words a split (UI-35)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(cleanup);

    it("still names the one thing they all have", () => {
        const cues = [cue("equipment", 0, "rifle", TRUMPETS)];
        expect(entries(cues, TRUMPETS).equipment).toBe("Rifle");
        expect(entries([], TRUMPETS).equipment).toBeNull();
    });

    it("names two values and how many have each, the larger first", () => {
        const cues = [
            cue("equipment", 0, "flag", [1, 2, 3]),
            cue("equipment", 0, "rifle", [4]),
        ];
        const read = entries(cues, TRUMPETS);
        expect(read.equipment).toBe("Flag 3 · Rifle 1");
        expect(read.entry("equipment")?.getAttribute("data-state")).toBe(
            "mixed",
        );
    });

    it("names those with no cue as on their own instrument", () => {
        const cues = [cue("equipment", 0, "rifle", [1])];
        expect(entries(cues, TRUMPETS).equipment).toBe(
            "Own instrument 3 · Rifle 1",
        );
    });

    it("says nothing held as No equipment", () => {
        const cues = [
            cue("equipment", 0, "none", [1, 2]),
            cue("equipment", 0, "rifle", [3, 4]),
        ];
        expect(entries(cues, TRUMPETS).equipment).toBe(
            "No equipment 2 · Rifle 2",
        );
    });

    it("counts the values when there are three or more", () => {
        const cues = [
            cue("equipment", 0, "flag", [1, 2, 5]),
            cue("equipment", 0, "rifle", [3]),
            cue("equipment", 0, "sabre", [4]),
            cue("equipment", 0, "none", [6]),
        ];
        expect(entries(cues, [...TRUMPETS, ...TUBAS]).equipment).toBe(
            "Equipment: 5 different",
        );
        // Its tooltip names each of them
        const three = entries(cues, [1, 3, 4]);
        expect(three.equipment).toBe("Equipment: 3 different");
        expect(three.entry("equipment")?.getAttribute("data-tip-hint")).toBe(
            "Flag 1, Rifle 1, Sabre 1",
        );
    });

    it("names the one value when some have it from a cue and the rest as their own", () => {
        // A guard holds a flag anyway; the trumpet is handed one
        const cues = [cue("equipment", 0, "flag", [1, 9])];
        expect(entries(cues, [1, 9]).equipment).toBe("Flag");
    });

    it("splits Facing by direction and Visible by on and off the field", () => {
        const cues = [
            cue("facing", 0, "back", [1, 2, 3]),
            cue("visible", 0, VISIBLE_OFF, [1]),
        ];
        const read = entries(cues, TRUMPETS);
        expect(read.facing).toBe("Back 3 · Front 1");
        expect(read.visible).toBe("Visible 3 · Hidden 1");
    });

    it("counts three ways of facing", () => {
        const cues = [
            cue("facing", 0, "back", [1]),
            cue("facing", 0, "side1", [2]),
        ];
        expect(entries(cues, TRUMPETS).facing).toBe("Facing: 3 different");
    });
});
