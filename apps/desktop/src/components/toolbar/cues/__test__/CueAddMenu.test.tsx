// cspell:ignore armsover Presentover Frontover Backover armsfor Presentfor Presentfrom armssince (a line's name and its quiet text, read together)
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import type { DatabaseCue } from "@/db-functions/cues";
import { planAdd, type AddSpot, type AddWrite } from "@/cues/cueAdd";
import { useCueAddStore, type AddAt } from "@/cues/cueAddStore";
import type { CueKind } from "@/cues/cueChoice";
import { compileShowCues } from "@/cues/showCues";
import type { CueCommands } from "@/cues/useCueCommands";
import { whoName } from "@/cues/whoName";
import CueAddMenu from "../CueAddMenu";
import { useCueWords } from "../useCueWords";

/** Two trumpets and a guard of six: flags 3–4, rifles 5–6, a sabre 7, and 8 with nothing */
const MARCHERS = [
    { id: 1, section: "Trumpet", drill_prefix: "T", drill_order: 1 },
    { id: 2, section: "Trumpet", drill_prefix: "T", drill_order: 2 },
    ...[3, 4, 5, 6, 7, 8].map((id) => ({
        id,
        section: "Color Guard",
        drill_prefix: "G",
        drill_order: id - 2,
    })),
];
vi.mock("@/cues/useWhoNamer", () => ({
    useWhoNamer: () => (ids: readonly number[], label?: string | null) =>
        whoName({
            ids,
            marchers: MARCHERS,
            tags: [{ id: 1, name: "Rifles", ids: [5, 6] }],
            label,
            words: { performers: (count) => `${count} performers` },
        }),
}));

/** Beat `n` is count `n - 1`, and the show has 32 counts */
const BEATS = Array.from({ length: 33 }, (_, i) => ({
    id: i,
    position: i,
    duration: i === 0 ? 0 : 0.5,
}));
let nextId = 1;
const cue = (over: Partial<DatabaseCue>): DatabaseCue => ({
    id: nextId++,
    type: "equipment",
    beatId: 1,
    value: "builtin:equipment.rifle",
    settings: {},
    length: null,
    transition: null,
    marcherIds: [5, 6],
    label: null,
    notes: null,
    createdAt: "a",
    updatedAt: "a",
    ...over,
});
const HANDED = [
    cue({}),
    cue({ value: "builtin:equipment.sabre", marcherIds: [7] }),
    cue({ value: "builtin:equipment.none", marcherIds: [8] }),
];
const SHOW = {
    marchers: MARCHERS,
    cues: HANDED,
    ...compileShowCues(MARCHERS, BEATS, HANDED),
};
const GUARD = [3, 4, 5, 6, 7, 8];
const names = (ids: readonly number[]) => ids.join("+");

/** The commands the menu reads, with what it adds kept for the test */
const commandsWith = (over: Partial<CueCommands> = {}) => {
    const add = vi.fn();
    const repeat = vi.fn();
    const commands = {
        show: SHOW,
        // The selection is the trumpets, and the playhead is on count 4
        spotFor: (_kind: CueKind, at: AddAt): AddSpot => ({
            ids: at.ids ?? [1, 2],
            count: at.count ?? 4,
            length: at.length,
        }),
        addPlan: (spot: AddSpot, writes: readonly AddWrite[], times = 1) =>
            planAdd({
                show: SHOW as never,
                spot,
                writes,
                times,
                labelFor: () => names,
                relabelFor: names,
            }),
        add,
        repeat,
        repeatRoom: () => null,
        tail: null,
        ...over,
    } as unknown as CueCommands;
    return { commands, add, repeat };
};

function Menu({ kind, commands }: { kind: CueKind; commands: CueCommands }) {
    const words = useCueWords(undefined);
    return (
        <CueAddMenu
            kind={kind}
            commands={commands}
            words={words}
            button={{ current: null }}
        />
    );
}

const at = (over: Partial<AddAt>): AddAt => ({
    kind: "position",
    ids: [5, 6],
    rowKey: "rifles",
    count: 8,
    length: 10,
    anchor: { x: 100, y: 100, width: 200, height: 28 },
    again: false,
    ...over,
});
const open = (marked: AddAt, over: Partial<CueCommands> = {}) => {
    const made = commandsWith(over);
    const view = render(
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={new QueryClient()}>
                <Menu kind={marked.kind} commands={made.commands} />
            </QueryClientProvider>
        </TolgeeProvider>,
    );
    act(() => {
        useCueAddStore.getState().open(marked);
    });
    return { ...view, ...made };
};
const q = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.querySelector<T>(`[data-testid="${id}"]`);
/** The menu's lines as [test id, what they say] */
const lines = () =>
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((el) => [
        el.getAttribute("data-testid"),
        el.textContent,
    ]);
const headings = () =>
    [
        ...document.querySelectorAll<HTMLElement>(
            '[data-testid="cue-add-heading"]',
        ),
    ].map((el) => el.textContent);
const type = (text: string) =>
    fireEvent.change(q("cue-add-filter")!, { target: { value: text } });

describe("the add menu (UI-40)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => {
        cleanup();
        act(() => {
            useCueAddStore.getState().close();
        });
    });

    it("is closed until counts are marked, and only for its own tab", () => {
        const { commands } = commandsWith();
        render(
            <TolgeeProvider tolgee={tolgee}>
                <QueryClientProvider client={new QueryClient()}>
                    <Menu kind="posture" commands={commands} />
                </QueryClientProvider>
            </TolgeeProvider>,
        );
        expect(q("cue-add-menu")).toBeNull();
        act(() => {
            useCueAddStore.getState().open(at({}));
        });
        // Position counts: the Posture tab's menu stays shut
        expect(q("cue-add-menu")).toBeNull();
    });

    it("says who and which counts, and names the toss by the counts marked", () => {
        open(at({}));
        expect(q("cue-add-who")?.textContent).toBe("Rifles 2");
        expect(q("cue-add-range")?.textContent).toBe("Counts 9–18 · 10 counts");
        expect(q("cue-add-range")?.getAttribute("data-count")).toBe("8");
        // Each line says exactly what it writes (UI-41). Ten counts is a 10× for a rifle; a
        // spin has the counts and no rotations; a value that can last is held for them
        expect(lines()).toEqual([
            ["cue-add-riflePortArms", "Port armsfor 10 counts, then back"],
            ["cue-add-riflePresent", "Presentfor 10 counts, then back"],
            ["cue-add-rifleDropSpin", "Rifle drop spin10 counts"],
            ["cue-add-rifleToss1", "Toss 10×10 counts"],
        ]);
        expect(headings()).toEqual([]);
        // The filter box has the keyboard
        expect(document.activeElement).toBe(q("cue-add-filter"));
    });

    it("picks a line with a click: writes it on the marked counts and closes", () => {
        const { add } = open(at({}));
        fireEvent.click(q("cue-add-rifleToss1")!);
        expect(add).toHaveBeenCalledTimes(1);
        expect(add).toHaveBeenCalledWith(
            { ids: [5, 6], count: 8, length: 10 },
            [
                {
                    choice: { kind: "position", value: "builtin:rifle.toss1" },
                    ids: [5, 6],
                },
            ],
            1,
        );
        expect(useCueAddStore.getState().at).toBeNull();
        expect(q("cue-add-menu")).toBeNull();
    });

    it("marks more or fewer counts from its stepper, and the lines follow", () => {
        open(at({ length: 2 }));
        expect(q("cue-add-rifleToss1")?.textContent).toBe("Toss 2×2 counts");
        fireEvent.click(q("cue-add-more")!);
        expect(q("cue-add-range")?.textContent).toBe("Counts 9–11 · 3 counts");
        expect(q("cue-add-rifleToss1")?.textContent).toBe("Toss 3×3 counts");
        fireEvent.click(q("cue-add-fewer")!);
        fireEvent.click(q("cue-add-fewer")!);
        expect(q("cue-add-range")?.textContent).toBe("Count 9 · 1 count");
        expect(q<HTMLButtonElement>("cue-add-fewer")?.disabled).toBe(true);
        // One count is where it starts: a toss takes its own two counts, and a value that
        // can last is written from there on
        expect(q("cue-add-rifleToss1")?.textContent).toBe("Toss 2×2 counts");
        expect(q("cue-add-riflePresent")?.textContent).toBe(
            "Presentfrom here on",
        );
    });

    it("follows the counts typed in its box: the heading, the stepper and the row's outline (UI-41)", () => {
        open(at({ length: 6 }));
        expect(q("cue-add-range")?.textContent).toBe("Counts 9–14 · 6 counts");
        type("spin 8");
        expect(lines()).toEqual([
            ["cue-add-rifleDropSpin", "Rifle drop spin8 counts"],
        ]);
        expect(q("cue-add-range")?.textContent).toBe("Counts 9–16 · 8 counts");
        expect(q("cue-add-range")?.getAttribute("data-length")).toBe("8");
        expect(useCueAddStore.getState().at).toMatchObject({
            length: 6,
            typed: 8,
        });
        // The stepper marks counts, and typed counts are in charge of them
        expect(q<HTMLButtonElement>("cue-add-more")?.disabled).toBe(true);
        // A repeat is as long as all of it
        type("spin 2 x4");
        expect(q("cue-add-range")?.textContent).toBe("Counts 9–16 · 8 counts");
        // A name alone gives the marked counts back
        type("spin");
        expect(q("cue-add-range")?.textContent).toBe("Counts 9–14 · 6 counts");
        expect(useCueAddStore.getState().at?.typed ?? null).toBeNull();
        expect(q<HTMLButtonElement>("cue-add-more")?.disabled).toBe(false);
        // "present 2" is Present for two counts, then back
        type("present 2");
        expect(lines()).toEqual([
            ["cue-add-riflePresent", "Presentfor 2 counts, then back"],
        ]);
        expect(q("cue-add-range")?.textContent).toBe("Counts 9–10 · 2 counts");
    });

    it("offers what the row's people hold first, when one count was clicked on it (UI-41)", () => {
        const pickCues = vi.fn();
        const { add } = open(
            at({
                length: 1,
                covered: { cueIds: [41], name: "Port arms", since: 3 },
            }),
            { pickCues } as Partial<CueCommands>,
        );
        expect(lines()[0]).toEqual(["cue-add-held", "Port armssince Count 4"]);
        // Typing leaves it out: the box finds what to add
        type("toss");
        expect(lines().map((line) => line[0])).not.toContain("cue-add-held");
        type("");
        fireEvent.click(q("cue-add-held")!);
        expect(pickCues).toHaveBeenCalledWith([41]);
        expect(add).not.toHaveBeenCalled();
        expect(useCueAddStore.getState().at).toBeNull();
    });

    it("lets go of what they hold once more counts are marked", () => {
        open(
            at({
                length: 1,
                covered: { cueIds: [41], name: "Port arms", since: 3 },
            }),
        );
        fireEvent.click(q("cue-add-more")!);
        expect(lines().map((line) => line[0])).not.toContain("cue-add-held");
    });

    it("gives a Color Guard row one Toss, then each group's own under its heading", () => {
        const { add } = open(at({ ids: GUARD, rowKey: "guard", length: 6 }));
        expect(q("cue-add-who")?.textContent).toBe("Color Guard 6");
        const all = lines();
        // The one toss is first; each group turns as often as its thing takes, so it has no
        // one number to its name
        expect(all[0]).toEqual(["cue-add-toss", "Toss6 counts"]);
        expect(all.map((line) => line[0])).not.toContain("cue-add-rifleToss1");
        expect(all.map((line) => line[0])).not.toContain("cue-add-flagToss1");
        expect(headings()).toEqual(["Flag", "Rifle", "Sabre"]);
        fireEvent.click(q("cue-add-toss")!);
        expect(add.mock.calls[0]![1]).toEqual([
            {
                choice: { kind: "position", value: "builtin:flag.toss1" },
                ids: [3, 4],
            },
            {
                choice: { kind: "position", value: "builtin:rifle.toss1" },
                ids: [5, 6],
            },
            {
                choice: { kind: "position", value: "builtin:sabre.toss1" },
                ids: [7],
            },
        ]);
    });

    it("narrows as its box is typed in, and reads counts and rotations with a name", () => {
        const { add } = open(at({ length: 1 }));
        type("toss 6x");
        expect(lines()).toEqual([["cue-add-rifleToss1", "Toss 6×6 counts"]]);
        type("toss 6x 8");
        expect(lines()).toEqual([["cue-add-rifleToss1", "Toss 6×8 counts"]]);
        type("spin 2 x4");
        expect(lines()).toEqual([
            ["cue-add-rifleDropSpin", "Rifle drop spin2 counts ×4"],
        ]);
        fireEvent.keyDown(q("cue-add-filter")!, { key: "Enter" });
        expect(add).toHaveBeenCalledWith(
            { ids: [5, 6], count: 8, length: 1 },
            [
                {
                    choice: {
                        kind: "position",
                        value: "builtin:rifle.dropSpin",
                        length: 2,
                    },
                    ids: [5, 6],
                },
            ],
            4,
        );
    });

    it("says so when nothing matches, or nobody there can do anything of the kind", () => {
        open(at({ length: 1 }));
        type("banana");
        expect(lines()).toEqual([]);
        expect(q("cue-add-empty")?.textContent).toBe(
            "Nothing they can do matches",
        );
        cleanup();
        act(() => {
            useCueAddStore.getState().close();
        });
        // Guard 8 holds nothing: no position to take
        open(at({ ids: [8], length: 1 }));
        expect(q("cue-add-empty")?.textContent).toBeTruthy();
        expect(q("cue-add-empty")?.textContent).not.toBe(
            "Nothing they can do matches",
        );
    });

    it("moves through its lines with the arrow keys, and Enter picks the one in hand", () => {
        const { add } = open(at({}));
        const box = q("cue-add-filter")!;
        const inHand = () =>
            document
                .querySelector('[role="option"][aria-selected="true"]')
                ?.getAttribute("data-testid");
        expect(inHand()).toBe("cue-add-riflePortArms");
        fireEvent.keyDown(box, { key: "ArrowDown" });
        expect(inHand()).toBe("cue-add-riflePresent");
        // Up from the first is the last
        fireEvent.keyDown(box, { key: "ArrowUp" });
        fireEvent.keyDown(box, { key: "ArrowUp" });
        expect(inHand()).toBe("cue-add-rifleToss1");
        fireEvent.keyDown(box, { key: "Enter" });
        expect(add.mock.calls[0]![1][0].choice.value).toBe(
            "builtin:rifle.toss1",
        );
    });

    it("closes on Escape and lets go of the counts, writing nothing", () => {
        const { add } = open(at({}));
        fireEvent.keyDown(q("cue-add-filter")!, { key: "Escape" });
        expect(useCueAddStore.getState().at).toBeNull();
        expect(q("cue-add-menu")).toBeNull();
        expect(add).not.toHaveBeenCalled();
    });

    it("opens for the selection at the playhead from the toolbar: one count", () => {
        open(
            at({
                ids: null,
                rowKey: null,
                count: null,
                length: 1,
                anchor: null,
            }),
        );
        expect(q("cue-add-who")?.textContent).toBe("Trumpet 2");
        expect(q("cue-add-range")?.textContent).toBe("Count 5 · 1 count");
        expect(lines().map((line) => line[0])).toEqual([
            "cue-add-hornUp",
            "cue-add-hornDown",
            "cue-add-hornTrail",
        ]);
    });

    it("starts with Same again when opened from the + after a picked toss", () => {
        const toss = cue({
            type: "position",
            beatId: 9,
            value: "builtin:rifle.toss1",
            settings: { rotations: 10 },
            length: 10,
        });
        const { repeat, add } = open(at({ count: 18, again: true }), {
            tail: { cues: [toss], end: 18, length: 10, runs: 1 },
            repeatRoom: () => ({ copies: 1, stoppedBy: "end", until: 32 }),
        });
        expect(lines()[0]![0]).toBe("cue-add-again");
        expect(q("cue-add-again")?.textContent).toContain("Same again");
        expect(q("cue-add-again")?.textContent).toContain("Toss 10×");
        expect(q("cue-add-range")?.textContent).toBe(
            "Counts 19–28 · 10 counts",
        );
        // It is the line in hand: Enter writes the picked toss once more
        fireEvent.keyDown(q("cue-add-filter")!, { key: "Enter" });
        expect(repeat).toHaveBeenCalledWith(2);
        expect(add).not.toHaveBeenCalled();
    });

    it("grays Same again out with why where there is no room, and typing leaves it out", () => {
        const toss = cue({
            type: "position",
            beatId: 9,
            value: "builtin:rifle.toss1",
            length: 10,
        });
        const { repeat } = open(at({ count: 18, again: true }), {
            tail: { cues: [toss], end: 18, length: 10, runs: 1 },
            repeatRoom: () => ({ copies: 0, stoppedBy: "end", until: 32 }),
        });
        const again = q("cue-add-again")!;
        expect(again.getAttribute("aria-disabled")).toBe("true");
        expect(
            again.querySelector('[data-testid="cue-add-note"]'),
        ).toBeTruthy();
        fireEvent.click(again);
        expect(repeat).not.toHaveBeenCalled();
        expect(useCueAddStore.getState().at).not.toBeNull();
        type("spin");
        expect(q("cue-add-again")).toBeNull();
    });

    it("lists the other kinds: directions for Facing, things to hold for Equipment", () => {
        open(at({ kind: "facing", ids: [1, 2], length: 4 }));
        expect(lines().slice(0, 2)).toEqual([
            ["cue-add-front", "Frontover 4 counts"],
            ["cue-add-back", "Backover 4 counts"],
        ]);
        // An angle is typed, not listed
        type("45");
        expect(lines().at(-1)).toEqual(["cue-add-angle", "45°over 4 counts"]);
        // Counts typed after it are the counts the turn takes
        type("90 8");
        expect(lines()).toEqual([["cue-add-angle", "90°over 8 counts"]]);
    });
});
