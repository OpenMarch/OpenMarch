// cspell:ignore Lastscounts (the line's label and unit around its number field, read together)
import { cleanup, fireEvent, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import type { DatabaseCue } from "@/db-functions/cues";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { transitionForTurn, turnCounts } from "@/cues/cueEdges";
import { compileShowCues } from "@/cues/showCues";
import type { CueCommands } from "@/cues/useCueCommands";
import { whoName } from "@/cues/whoName";
import { registerActionHandler } from "@/shortcuts/registry";
import { CueMenuAt } from "@/components/timeline/cues/CueMenu";
import type { ActionId } from "@/shortcuts/definitions";
import ChipRow from "../ChipRow";
import CueSettings from "../CueSettings";
import { useCueWords } from "../useCueWords";

/** Three trumpets and a tuba; the saved group Brass is all four */
const MARCHERS = [
    { id: 1, section: "Trumpet", drill_prefix: "T", drill_order: 1 },
    { id: 2, section: "Trumpet", drill_prefix: "T", drill_order: 2 },
    { id: 3, section: "Trumpet", drill_prefix: "T", drill_order: 3 },
    { id: 4, section: "Tuba", drill_prefix: "U", drill_order: 1 },
];
vi.mock("@/cues/useWhoNamer", () => ({
    useWhoNamer: () => (ids: readonly number[], label?: string | null) =>
        whoName({
            ids,
            marchers: MARCHERS,
            tags: [{ id: 1, name: "Brass", ids: [1, 2, 3, 4] }],
            label,
            words: { performers: (count) => `${count} performers` },
        }),
}));

const CUE: DatabaseCue = {
    id: 7,
    type: "equipment",
    beatId: 5,
    value: "builtin:equipment.rifle",
    settings: {},
    length: null,
    transition: null,
    marcherIds: [1, 2, 3, 4],
    label: null,
    notes: null,
    createdAt: "a",
    updatedAt: "a",
};

/** Beat `n` is count `n - 1`, and the show has 32 counts */
const BEATS = Array.from({ length: 33 }, (_, i) => ({
    id: i,
    position: i,
    duration: i === 0 ? 0 : 0.5,
}));
/** The show as the editor reads it, with these cues in it */
const showOf = (cues: readonly DatabaseCue[]) => ({
    marchers: MARCHERS,
    cues,
    ...compileShowCues(MARCHERS, BEATS, cues),
});

/** The commands as the cue tab hands them over, with the brass's cue picked */
const commands = (over: Partial<CueCommands>): CueCommands =>
    ({
        show: showOf(over.picked ?? [over.cue ?? CUE]),
        cue: CUE,
        picked: [over.cue ?? CUE],
        editing: CUE,
        part: null,
        scope: "only",
        selectedIds: [],
        facingIds: [],
        // No limit on a change's counts unless a test gives one (UI-36)
        leadRoom: () => null,
        // Nobody to add or take out unless a test says so
        edited: () => null,
        ...over,
    }) as unknown as CueCommands;

type Kind = "equipment" | "facing" | "position" | "posture";

/** The line as the cue tab mounts it: the tab's own words handed down */
function Line({ kind, over }: { kind: Kind; over: Partial<CueCommands> }) {
    const words = useCueWords(undefined);
    return <CueSettings kind={kind} commands={commands(over)} words={words} />;
}

const renderSettings = (over: Partial<CueCommands>, kind: Kind = "equipment") =>
    render(
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={new QueryClient()}>
                <Line kind={kind} over={over} />
            </QueryClientProvider>
        </TolgeeProvider>,
    );

describe("who a change to the picked cue is for (UI-30)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => {
        cleanup();
        useCueSelectionStore.getState().pick(null);
    });

    it("names the selected and everyone in the cue, on Only", () => {
        useCueSelectionStore.getState().pick(CUE);
        const { getByTestId } = renderSettings({
            part: [1, 2, 3],
            selectedIds: [1, 2, 3],
            facingIds: [1, 2, 3],
        });
        const only = getByTestId("cue-scope-only");
        const all = getByTestId("cue-scope-all");
        expect(only.textContent).toBe("Only Trumpet 3");
        // Who they all are is at the line's start: the switch says how many
        expect(all.textContent).toBe("All 4");
        expect(only.getAttribute("aria-checked")).toBe("true");
        expect(all.getAttribute("aria-checked")).toBe("false");
    });

    it("words performers with no name of their own by their count", () => {
        useCueSelectionStore.getState().pick(CUE);
        const { getByTestId } = renderSettings({
            part: [1, 4],
            selectedIds: [1, 4],
            facingIds: [1, 4],
        });
        expect(getByTestId("cue-scope-only").textContent).toBe("Only T1, U1");
    });

    it("runs each choice's own action", () => {
        useCueSelectionStore.getState().pick(CUE);
        const ran: string[] = [];
        const handler = (id: "cueChangeWholeCue" | "cueChangeOnlySelected") =>
            registerActionHandler(id, {
                run: () => {
                    ran.push(id);
                },
                isEnabled: () => true,
            });
        const off = [
            handler("cueChangeWholeCue"),
            handler("cueChangeOnlySelected"),
        ];
        try {
            const { getByTestId, rerender } = renderSettings({
                part: [1, 2, 3],
                selectedIds: [1, 2, 3],
                facingIds: [1, 2, 3],
            });
            fireEvent.click(getByTestId("cue-scope-all"));
            expect(ran).toEqual(["cueChangeWholeCue"]);
            rerender(
                <TolgeeProvider tolgee={tolgee}>
                    <QueryClientProvider client={new QueryClient()}>
                        <Line
                            kind="equipment"
                            over={{
                                part: [1, 2, 3],
                                scope: "all",
                                selectedIds: [1, 2, 3],
                                facingIds: [1, 2, 3],
                            }}
                        />
                    </QueryClientProvider>
                </TolgeeProvider>,
            );
            expect(
                getByTestId("cue-scope-all").getAttribute("aria-checked"),
            ).toBe("true");
            fireEvent.click(getByTestId("cue-scope-only"));
            expect(ran).toEqual(["cueChangeWholeCue", "cueChangeOnlySelected"]);
        } finally {
            off.forEach((unregister) => unregister());
        }
    });

    it("has no switch when the selection is the whole cue, or the cue isn't the one being changed", () => {
        useCueSelectionStore.getState().pick(CUE);
        const whole = renderSettings({
            selectedIds: [1, 2, 3, 4],
            facingIds: [1, 2, 3, 4],
        });
        expect(whole.queryByTestId("cue-scope")).toBeNull();
        cleanup();
        // The playhead moved on: a choice adds a cue, so there is nothing to choose between
        const moved = renderSettings({
            editing: null,
            part: null,
            selectedIds: [1, 2, 3],
            facingIds: [1, 2, 3],
        });
        expect(moved.queryByTestId("cue-scope")).toBeNull();
        expect(moved.getByTestId("cue-settings")).toBeTruthy();
    });
});

describe("one trash, which follows the Only | All switch (UI-43)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    let off: (() => void)[] = [];
    afterEach(() => {
        cleanup();
        off.forEach((unregister) => unregister());
        off = [];
        useCueSelectionStore.getState().pick(null);
    });
    /** The cue commands a real session registers, so their buttons show */
    const register = (ran: string[]) => {
        for (const id of ["cueDelete", "cueRemoveSelected"] as const)
            off.push(
                registerActionHandler(id, {
                    run: () => {
                        ran.push(id);
                    },
                    isEnabled: () => true,
                }),
            );
    };
    const trumpets = {
        part: [1, 2, 3],
        selectedIds: [1, 2, 3],
        facingIds: [1, 2, 3],
    };

    it("the trash is the one button that deletes, whichever way the switch is: its command follows the switch", () => {
        useCueSelectionStore.getState().pick(CUE);
        const ran: string[] = [];
        register(ran);
        for (const scope of ["only", "all"] as const) {
            const { getByTestId } = renderSettings({ ...trumpets, scope });
            const trash = getByTestId("cue-settings-delete");
            expect(trash.hasAttribute("data-removes")).toBe(false);
            fireEvent.click(trash);
            cleanup();
        }
        expect(ran).toEqual(["cueDelete", "cueDelete"]);
    });

    it("the trash says what it reaches: the selected part on Only, all of the cue on All", () => {
        useCueSelectionStore.getState().pick(CUE);
        register([]);
        const removable = {
            ...trumpets,
            edited: (() => ({})) as unknown as CueCommands["edited"],
        };
        const name = (over: Partial<CueCommands>) => {
            const { getByTestId } = renderSettings(over);
            const label = getByTestId("cue-settings-delete").getAttribute(
                "aria-label",
            );
            cleanup();
            return label;
        };
        expect(name({ ...removable, scope: "only" })).toMatch(/^Remove /);
        expect(name({ ...removable, scope: "all" })).toBe(
            `Delete for all ${CUE.marcherIds.length}`,
        );
        // Nobody of it selected, or all of it: the cue, plainly
        expect(name({})).toBe("Delete cue");
        expect(
            name({
                selectedIds: [...CUE.marcherIds],
                facingIds: [...CUE.marcherIds],
            }),
        ).toBe("Delete cue");
    });

    it("has no second button for taking the selected out: that is the trash's, with Only on", () => {
        useCueSelectionStore.getState().pick(CUE);
        register([]);
        for (const scope of ["only", "all"] as const) {
            const { queryByTestId, queryByText } = renderSettings({
                ...trumpets,
                scope,
            });
            expect(queryByTestId("cue-settings-take-out")).toBeNull();
            expect(queryByText(/^Take .* out$/)).toBeNull();
            expect(queryByTestId("cue-settings-delete")).not.toBeNull();
            cleanup();
        }
    });
});

describe("the picked cue's More menu (UI-32)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    let off: (() => void)[] = [];
    afterEach(() => {
        cleanup();
        off.forEach((unregister) => unregister());
        off = [];
        useCueSelectionStore.getState().pick(null);
    });
    /** Cue commands as a session registers them: each can run, or says why it can't */
    const register = (
        ran: string[],
        ids: readonly ActionId[],
        refused: Partial<Record<ActionId, string>> = {},
    ) => {
        for (const id of ids)
            off.push(
                registerActionHandler(id, {
                    run: () => {
                        ran.push(id);
                    },
                    isEnabled: () => !(id in refused),
                    disabledReason: () => refused[id],
                    label:
                        id === "cuePickAlike"
                            ? () => "Pick all 3 like this"
                            : undefined,
                }),
            );
    };
    const COMMANDS: readonly ActionId[] = [
        "cueAddSelected",
        "cueMoveToPlayhead",
        "cueCopyToPlayhead",
        "cueEndAtPlayhead",
        "cueMakeLasting",
        "cueMakeMomentary",
        "cuePickAlike",
        "cueDelete",
    ];
    // The keyboard's way in: jsdom's pointer events carry no button for the menu to read
    const open = (button: HTMLElement) =>
        fireEvent.keyDown(button, { key: "ArrowDown" });
    /** The menu's entries, by their test ids, in order */
    const entries = () =>
        [
            ...document.querySelectorAll(
                '[data-testid="cue-menu"] [role^="menuitem"]',
            ),
        ].map((el) => el.getAttribute("data-testid"));

    it("is a three-dot button named for what it opens", () => {
        useCueSelectionStore.getState().pick(CUE);
        const { getByTestId } = renderSettings({});
        const more = getByTestId("cue-settings-more");
        expect(more.getAttribute("aria-label")).toBe("More cue commands");
        expect(more.getAttribute("aria-haspopup")).toBe("menu");
        expect(document.querySelector('[data-testid="cue-menu"]')).toBeNull();
    });

    it("opens the cue's menu, with Copy to playhead and Pick all like this in it", () => {
        useCueSelectionStore.getState().pick(CUE);
        const ran: string[] = [];
        register(ran, COMMANDS);
        const { getByTestId } = renderSettings({});
        open(getByTestId("cue-settings-more"));
        expect(entries()).toEqual([
            "cue-menu-cueAddSelected",
            "cue-menu-select",
            "cue-menu-cueMoveToPlayhead",
            "cue-menu-cueCopyToPlayhead",
            "cue-menu-cueEndAtPlayhead",
            // It lasts: the ways to hold it for some counts and then go back (UI-41)
            "cue-menu-momentary-2",
            "cue-menu-momentary-4",
            "cue-menu-momentary-8",
            "cue-menu-cuePickAlike",
            "cue-menu-cueDelete",
        ]);
        expect(
            document.querySelector('[data-testid="cue-menu-cueCopyToPlayhead"]')
                ?.textContent,
        ).toBe("Copy to playhead");
        // The command's name as its handler words it now: how many it would pick
        const alike = document.querySelector<HTMLElement>(
            '[data-testid="cue-menu-cuePickAlike"]',
        )!;
        expect(alike.textContent).toBe("Pick all 3 like this");
        fireEvent.click(alike);
        expect(ran).toEqual(["cuePickAlike"]);
    });

    it("is the menu the lane opens on the cue's bar: one list of commands", () => {
        useCueSelectionStore.getState().pick(CUE);
        register([], COMMANDS);
        const lane = render(
            <TolgeeProvider tolgee={tolgee}>
                <CueMenuAt
                    kind="equipment"
                    x={0}
                    y={0}
                    cue={CUE}
                    heading="Rifle · Brass"
                    onClose={() => {}}
                />
            </TolgeeProvider>,
        );
        const fromLane = entries();
        expect(
            document.querySelector('[data-testid="cue-menu-heading"]')
                ?.textContent,
        ).toBe("Rifle · Brass");
        lane.unmount();
        const { getByTestId } = renderSettings({});
        open(getByTestId("cue-settings-more"));
        expect(entries()).toEqual(fromLane);
        expect(fromLane).toContain("cue-menu-cueCopyToPlayhead");
        expect(fromLane).toContain("cue-menu-cuePickAlike");
    });

    it("greys a command out with its reason, and leaves it out without one", () => {
        useCueSelectionStore.getState().pick(CUE);
        const ran: string[] = [];
        register(ran, ["cueCopyToPlayhead", "cuePickAlike", "cueDelete"], {
            cueCopyToPlayhead: "The playhead is already on this cue's count",
            cuePickAlike: "No other cue does this for the same performers",
        });
        const { getByTestId } = renderSettings({});
        open(getByTestId("cue-settings-more"));
        const copy = document.querySelector<HTMLElement>(
            '[data-testid="cue-menu-cueCopyToPlayhead"]',
        )!;
        expect(copy.getAttribute("aria-disabled")).toBe("true");
        fireEvent.click(copy);
        expect(ran).toEqual([]);
        expect(
            document.querySelector(
                '[data-testid="cue-menu-cueCopyToPlayhead-reason"]',
            )?.textContent,
        ).toContain("The playhead is already on this cue's count");
        expect(
            document
                .querySelector('[data-testid="cue-menu-cuePickAlike"]')
                ?.getAttribute("aria-disabled"),
        ).toBe("true");
        // No handler: Move cue to playhead has nothing to say, so it isn't listed
        expect(entries()).not.toContain("cue-menu-cueMoveToPlayhead");
    });

    it("lists a Facing cue's own commands under its own ids", () => {
        const turn: DatabaseCue = { ...CUE, type: "facing", value: "front" };
        useCueSelectionStore.getState().pick(turn);
        register(
            [],
            [
                "cueEditTurn",
                "cueMoveToPlayhead",
                "cueMoveToCount",
                "cueCopyToPlayhead",
                "cueEndAtPlayhead",
                "cueMakeLasting",
                "cuePickAlike",
                "cueDelete",
            ],
        );
        const { getByTestId } = renderSettings(
            { cue: turn, editing: turn },
            "facing",
        );
        open(getByTestId("cue-settings-more"));
        expect(
            [
                ...document.querySelectorAll(
                    '[data-testid="facing-menu"] [role^="menuitem"]',
                ),
            ].map((el) => el.getAttribute("data-testid")),
        ).toEqual([
            "facing-menu-cueEditTurn",
            "facing-menu-select",
            "facing-menu-cueMoveToPlayhead",
            "facing-menu-cueMoveToCount",
            "facing-menu-cueCopyToPlayhead",
            "facing-menu-cueEndAtPlayhead",
            "facing-menu-cuePickAlike",
            "facing-menu-cueDelete",
        ]);
    });
});

describe("several cues picked at once (UI-32)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    let off: (() => void)[] = [];
    afterEach(() => {
        cleanup();
        off.forEach((unregister) => unregister());
        off = [];
        useCueSelectionStore.getState().pick(null);
    });
    const register = (ran: string[], ids: readonly ActionId[]) => {
        for (const id of ids)
            off.push(
                registerActionHandler(id, {
                    run: () => {
                        ran.push(id);
                    },
                    isEnabled: () => true,
                }),
            );
    };
    const THREE = [
        CUE,
        { ...CUE, id: 8, beatId: 9 },
        { ...CUE, id: 9, beatId: 13 },
    ];
    const trumpets = {
        part: [1, 2, 3],
        selectedIds: [1, 2, 3],
        facingIds: [1, 2, 3],
    };

    it("says how many beside who, in place of one cue's count", () => {
        useCueSelectionStore.getState().pickAlike(CUE, THREE.slice(1));
        const { getByTestId } = renderSettings({ picked: THREE });
        const line = getByTestId("cue-settings");
        expect(getByTestId("cue-settings-count").textContent).toBe("3 cues");
        expect(line.getAttribute("data-picked")).toBe("3");
        // Named as the lanes name them, without the count of performers
        expect(getByTestId("cue-settings-who").textContent).toBe(
            "Brass·3 cues",
        );
        expect(line.textContent).not.toContain("Page");
    });

    it("keeps one cue's line as it was", () => {
        useCueSelectionStore.getState().pick(CUE);
        const { getByTestId, queryByTestId } = renderSettings({});
        expect(queryByTestId("cue-settings-count")).toBeNull();
        expect(getByTestId("cue-settings").getAttribute("data-picked")).toBe(
            "1",
        );
    });

    it("hides adding or removing the selection, which act on one cue, and keeps the menu", () => {
        useCueSelectionStore.getState().pickAlike(CUE, THREE.slice(1));
        register([], ["cueAddSelected", "cueRemoveSelected", "cueDelete"]);
        const { queryByTestId, queryByText, getByTestId, getByLabelText } =
            renderSettings({
                picked: THREE,
                part: [1],
                selectedIds: [1],
                facingIds: [1],
            });
        // The menu stays: how long they last is set for all of them there (UI-41)
        expect(queryByTestId("cue-settings-more")).not.toBeNull();
        expect(queryByText("Add selected")).toBeNull();
        // What reaches them all stays too: what they are, the trash and Done
        expect(getByTestId("cue-settings-what")).toBeTruthy();
        expect(getByTestId("cue-settings-delete")).toBeTruthy();
        expect(getByLabelText("Done with this cue")).toBeTruthy();
    });

    it("the trash deletes them all, with or without a selection", () => {
        useCueSelectionStore.getState().pickAlike(CUE, THREE.slice(1));
        const ran: string[] = [];
        register(ran, ["cueDelete"]);
        const all = renderSettings({ picked: THREE });
        fireEvent.click(all.getByTestId("cue-settings-delete"));
        cleanup();
        const only = renderSettings({ picked: THREE, ...trumpets });
        fireEvent.click(only.getByTestId("cue-settings-delete"));
        expect(ran).toEqual(["cueDelete", "cueDelete"]);
    });

    it("keeps the switch: the selected can be split off each cue in the one change", () => {
        useCueSelectionStore.getState().pickAlike(CUE, THREE.slice(1));
        const { getByTestId } = renderSettings({ picked: THREE, ...trumpets });
        expect(getByTestId("cue-scope-only").textContent).toBe(
            "Only Trumpet 3",
        );
        expect(getByTestId("cue-scope-all").textContent).toBe("All 4");
    });

    it("shows the counts they share, and no number where one lasts and another doesn't", () => {
        useCueSelectionStore.getState().pickAlike(CUE, THREE.slice(1));
        const same = renderSettings({
            picked: THREE.map((cue) => ({ ...cue, length: 4 })),
        });
        expect(
            (same.getByTestId("cue-settings-counts") as HTMLInputElement).value,
        ).toBe("4");
        cleanup();
        const differ = renderSettings({
            picked: THREE.map((cue, i) => ({ ...cue, length: 4 + i })),
        });
        const field = differ.getByTestId(
            "cue-settings-counts",
        ) as HTMLInputElement;
        expect(field.value).toBe("");
        expect(field.getAttribute("data-mixed")).toBe("true");
        cleanup();
        // Counts mean nothing for the one that lasts: the line has no number
        const mixed = renderSettings({
            picked: [THREE[0]!, { ...THREE[1]!, length: 4 }, THREE[2]!],
        });
        expect(mixed.queryByTestId("cue-settings-counts")).toBeNull();
    });

    it("gives every turn the counts typed, and leaves them be when nothing is", () => {
        const turn = (id: number, counts: number): DatabaseCue => ({
            ...CUE,
            id,
            type: "facing",
            value: "front",
            transition: transitionForTurn(counts),
        });
        const turns = [turn(7, 2), turn(8, 0), turn(9, 2)];
        useCueSelectionStore.getState().pickAlike(turns[0]!, turns.slice(1));
        const editTurn = vi.fn();
        const { getByTestId, getByLabelText } = renderSettings(
            {
                cue: turns[0]!,
                editing: turns[0]!,
                picked: turns,
                editTurn,
            },
            "facing",
        );
        const field = getByTestId("cue-settings-turn") as HTMLInputElement;
        // They differ: no number, and no stepping from one of them
        expect(field.value).toBe("");
        expect(field.getAttribute("data-mixed")).toBe("true");
        expect(
            (getByLabelText("One count shorter") as HTMLButtonElement).disabled,
        ).toBe(true);
        expect(
            (getByLabelText("One count longer") as HTMLButtonElement).disabled,
        ).toBe(true);
        fireEvent.focus(field);
        fireEvent.blur(field);
        expect(editTurn).not.toHaveBeenCalled();
        fireEvent.change(field, { target: { value: "4" } });
        fireEvent.blur(field);
        expect(editTurn).toHaveBeenCalledTimes(1);
        expect(turnCounts(editTurn.mock.calls[0]![0].transition)).toBe(4);
    });
});

describe("a Position or Posture cue's counts (UI-36)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => {
        cleanup();
        useCueSelectionStore.getState().pick(null);
    });
    const pose = (over: Partial<DatabaseCue>): DatabaseCue => ({
        ...CUE,
        type: "position",
        value: "builtin:horn.down",
        ...over,
    });
    const line = (cue: DatabaseCue, over: Partial<CueCommands> = {}) => {
        useCueSelectionStore.getState().pick(cue);
        const setTransition = vi.fn();
        const setLength = vi.fn();
        const view = renderSettings(
            { cue, editing: cue, setTransition, setLength, ...over },
            cue.type as "position" | "posture",
        );
        return {
            ...view,
            setTransition,
            setLength,
            pose: view.getByTestId("cue-settings-pose"),
            field: view.getByTestId("cue-settings-counts") as HTMLInputElement,
        };
    };

    it("says a lasting cue changes at once, and steps it out a count at a time", () => {
        const {
            pose: counts,
            field,
            getByLabelText,
            setTransition,
        } = line(pose({}));
        expect(counts.getAttribute("data-sort")).toBe("lasting");
        expect(counts.textContent).toBe("At once");
        expect(field.value).toBe("0");
        expect(
            counts
                .querySelector('[data-testid="cue-settings-takes-label"]')
                ?.getAttribute("data-tip-label"),
        ).toBe("There at once, on Count 5");
        // Nothing shorter than a snap
        expect(
            (getByLabelText("One count shorter") as HTMLButtonElement).disabled,
        ).toBe(true);
        fireEvent.click(getByLabelText("One count longer"));
        // One count of change lands on the next: stored as two
        expect(setTransition).toHaveBeenCalledWith(2);
    });

    it("counts every quick click on + and −, before the saved count has caught up", () => {
        // The cue here never changes, as between a click and its write landing
        const lasting = line(pose({ transition: 5 }));
        fireEvent.click(lasting.getByLabelText("One count longer"));
        fireEvent.click(lasting.getByLabelText("One count longer"));
        fireEvent.click(lasting.getByLabelText("One count longer"));
        expect(lasting.setTransition.mock.calls).toEqual([[6], [7], [8]]);
        fireEvent.click(lasting.getByLabelText("One count shorter"));
        expect(lasting.setTransition).toHaveBeenLastCalledWith(7);
        cleanup();
        const toss = line(pose({ value: "builtin:flag.toss1", length: 2 }));
        fireEvent.click(toss.getByLabelText("One count shorter"));
        // Not below one count, however fast
        fireEvent.click(toss.getByLabelText("One count shorter"));
        fireEvent.click(toss.getByLabelText("One count longer"));
        expect(toss.setLength.mock.calls).toEqual([[1], [2]]);
    });

    it("stops + where the change would start before the cue before it ends, and says why", () => {
        // Two counts back to their cue before it: the change is over one, and can be over two
        const lasting = line(pose({ transition: 2 }), { leadRoom: () => 2 });
        const more = lasting.getByTestId("cue-settings-counts-more");
        expect(more.getAttribute("aria-disabled")).toBeNull();
        expect(more.getAttribute("data-tip-label")).toBeNull();
        // Quick clicks, the saved count not caught up: one more fits, the rest write nothing
        fireEvent.click(more);
        fireEvent.click(more);
        fireEvent.click(more);
        expect(lasting.setTransition.mock.calls).toEqual([[3]]);
        // A number typed past the limit is shortened to it
        fireEvent.change(lasting.field, { target: { value: "9" } });
        fireEvent.blur(lasting.field);
        expect(lasting.setTransition).toHaveBeenLastCalledWith(3);
        cleanup();

        // At the limit: greyed out with the reason, and it writes nothing; − still works
        const full = line(pose({ transition: 3 }), { leadRoom: () => 2 });
        const stopped = full.getByTestId("cue-settings-counts-more");
        expect(stopped.getAttribute("aria-disabled")).toBe("true");
        expect(stopped.getAttribute("data-tip-label")).toBe(
            "It can't start before the cue before it ends",
        );
        fireEvent.click(stopped);
        expect(full.setTransition).not.toHaveBeenCalled();
        // Typed past it, the field goes back to what it was
        fireEvent.change(full.field, { target: { value: "6" } });
        fireEvent.blur(full.field);
        expect(full.setTransition).not.toHaveBeenCalled();
        expect(full.field.value).toBe("2");
        fireEvent.click(full.getByLabelText("One count shorter"));
        expect(full.setTransition).toHaveBeenCalledWith(2);
        cleanup();

        // A toss or spin has counts of its own, and no lead-in to limit
        const toss = line(pose({ value: "builtin:flag.toss1", length: 2 }), {
            leadRoom: () => 0,
        });
        expect(
            toss
                .getByTestId("cue-settings-counts-more")
                .getAttribute("aria-disabled"),
        ).toBeNull();
    });

    it("shows the counts a change takes, the value's own without one stored", () => {
        const slow = line(pose({ transition: 5 }));
        // "Takes", never "counts" alone: how long it lasts is the other number (UI-43)
        expect(slow.pose.textContent).toMatch(/^Takes\s*counts$/);
        expect(slow.field.value).toBe("4");
        // Its tip says which counts the body moves during: the cue is on count 5 (beat 5 is
        // the fifth count's start), and four counts of change lead into it
        expect(
            slow
                .getByTestId("cue-settings-takes-label")
                .getAttribute("data-tip-label"),
        ).toBe("Starts on Count 1, there on Count 5");
        fireEvent.change(slow.field, { target: { value: "8" } });
        fireEvent.blur(slow.field);
        expect(slow.setTransition).toHaveBeenCalledWith(9);
        cleanup();
        // A kneel takes two counts before it lands unless its cue says otherwise
        const kneel = line(
            pose({ type: "posture", value: "builtin:posture.kneel" }),
        );
        expect(kneel.field.value).toBe("2");
        fireEvent.change(kneel.field, { target: { value: "0" } });
        fireEvent.blur(kneel.field);
        expect(kneel.setTransition).toHaveBeenCalledWith(1);
        expect(kneel.setLength).not.toHaveBeenCalled();
    });

    it("gives a toss or spin its own counts, at least one, and no lead-in", () => {
        const toss = line(pose({ value: "builtin:flag.toss1", length: 2 }));
        expect(toss.pose.getAttribute("data-sort")).toBe("toss");
        // "Lasts 2 counts", with no "then back": a toss has nothing else to be
        expect(toss.pose.textContent).toBe("Lastscounts");
        expect(toss.field.value).toBe("2");
        // When it lands: on count 6, the last of its two (UI-43)
        expect(toss.getByTestId("cue-settings-catch").textContent).toBe(
            "Catch on 6",
        );
        fireEvent.click(toss.getByLabelText("One count longer"));
        expect(toss.setLength).toHaveBeenCalledWith(3);
        // Not below one count: the field goes back to what it was
        fireEvent.change(toss.field, { target: { value: "0" } });
        fireEvent.blur(toss.field);
        expect(toss.setLength).toHaveBeenCalledTimes(1);
        expect(toss.field.value).toBe("2");
        expect(toss.setTransition).not.toHaveBeenCalled();
    });

    it("gives a value held for some counts its counts, and no lead-in beside them", () => {
        // Horns down for two counts, then back (UI-41)
        const down = line(pose({ length: 2, transition: 1 }));
        expect(down.pose.getAttribute("data-sort")).toBe("toss");
        // "Lasts 2 counts, then back" (UI-43), and no catch: only a toss lands
        expect(down.pose.textContent).toBe("Lastscounts, then back");
        expect(down.queryByTestId("cue-settings-catch")).toBeNull();
        expect(down.field.value).toBe("2");
        expect(down.getAllByTestId("cue-settings-pose")).toHaveLength(1);
        fireEvent.click(down.getByLabelText("One count longer"));
        expect(down.setLength).toHaveBeenCalledWith(3);
        expect(down.setTransition).not.toHaveBeenCalled();
        // It has no rotations: only a toss does
        expect(down.queryByTestId("cue-settings-rotations")).toBeNull();
    });

    it("has no lead-in for a toss, lasting or not: its counts are its own", () => {
        useCueSelectionStore.getState().pick(null);
        const cue = pose({ value: "builtin:flag.toss1", length: null });
        useCueSelectionStore.getState().pick(cue);
        const view = renderSettings({ cue, editing: cue }, "position");
        expect(view.queryByTestId("cue-settings-pose")).toBeNull();
    });

    it("leaves several cues that differ empty until a number is typed", () => {
        const cues = [
            pose({ id: 7, transition: 5 }),
            pose({ id: 8, beatId: 9 }),
        ];
        useCueSelectionStore.getState().pickAlike(cues[0]!, cues.slice(1));
        const setTransition = vi.fn();
        const { getByTestId } = renderSettings(
            { cue: cues[0]!, editing: cues[0]!, picked: cues, setTransition },
            "position",
        );
        const field = getByTestId("cue-settings-counts") as HTMLInputElement;
        expect(field.value).toBe("");
        expect(field.getAttribute("data-mixed")).toBe("true");
        fireEvent.focus(field);
        fireEvent.blur(field);
        expect(setTransition).not.toHaveBeenCalled();
        fireEvent.change(field, { target: { value: "2" } });
        fireEvent.blur(field);
        expect(setTransition).toHaveBeenCalledWith(3);
    });
});

describe("a toss's rotations (UI-40)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => {
        cleanup();
        useCueSelectionStore.getState().pick(null);
    });
    const toss = (over: Partial<DatabaseCue>): DatabaseCue => ({
        ...CUE,
        type: "position",
        value: "builtin:rifle.toss1",
        length: 6,
        ...over,
    });
    const line = (cues: DatabaseCue[]) => {
        useCueSelectionStore.getState().pickAlike(cues[0]!, cues.slice(1));
        const setRotations = vi.fn();
        const view = renderSettings(
            { cue: cues[0]!, editing: cues[0]!, picked: cues, setRotations },
            "position",
        );
        return {
            ...view,
            setRotations,
            field: () =>
                view.getByTestId(
                    "cue-settings-rotations-count",
                ) as HTMLInputElement,
            fewer: () =>
                view.getByTestId(
                    "cue-settings-rotations-fewer",
                ) as HTMLButtonElement,
            more: () =>
                view.getByTestId(
                    "cue-settings-rotations-more",
                ) as HTMLButtonElement,
        };
    };

    it("shows a toss's rotations beside its counts, with − and +", () => {
        const view = line([toss({ settings: { rotations: 6 } })]);
        expect(view.getByTestId("cue-settings-rotations").textContent).toBe(
            "Rotations",
        );
        expect(view.field().value).toBe("6");
        expect(view.field().getAttribute("aria-label")).toBe("Rotations");
        fireEvent.click(view.more());
        expect(view.setRotations).toHaveBeenLastCalledWith(7);
        // The cue here never changes, as between a click and its write landing: the next
        // click counts on from what was asked
        fireEvent.click(view.more());
        expect(view.setRotations).toHaveBeenLastCalledWith(8);
        fireEvent.click(view.fewer());
        expect(view.setRotations).toHaveBeenLastCalledWith(7);
        // Its counts are beside it, their own field
        expect(
            (view.getByTestId("cue-settings-counts") as HTMLInputElement).value,
        ).toBe("6");
    });

    it("reads one rotation without any stored, and two for an old double toss", () => {
        const one = line([toss({ length: 2 })]);
        expect(one.field().value).toBe("1");
        expect(one.fewer().disabled).toBe(true);
        cleanup();
        const double = line([
            toss({ value: "builtin:rifle.toss2", length: 2 }),
        ]);
        expect(double.field().value).toBe("2");
    });

    it("stops at what the thing held takes: ten for a rifle, four for a flag", () => {
        const rifle = line([toss({ length: 12, settings: { rotations: 10 } })]);
        expect(
            rifle
                .getByTestId("cue-settings-rotations")
                .getAttribute("data-most"),
        ).toBe("10");
        expect(rifle.more().getAttribute("aria-disabled")).toBe("true");
        fireEvent.click(rifle.more());
        expect(rifle.setRotations).not.toHaveBeenCalled();
        // A number typed past the most is the most
        fireEvent.change(rifle.field(), { target: { value: "8" } });
        fireEvent.blur(rifle.field());
        expect(rifle.setRotations).toHaveBeenLastCalledWith(8);
        cleanup();
        const flag = line([
            toss({ value: "builtin:flag.toss1", settings: { rotations: 2 } }),
        ]);
        expect(
            flag
                .getByTestId("cue-settings-rotations")
                .getAttribute("data-most"),
        ).toBe("4");
        fireEvent.change(flag.field(), { target: { value: "9" } });
        fireEvent.blur(flag.field());
        expect(flag.setRotations).toHaveBeenLastCalledWith(4);
        // Nothing below one: the field goes back to what it was
        fireEvent.change(flag.field(), { target: { value: "0" } });
        fireEvent.blur(flag.field());
        expect(flag.setRotations).toHaveBeenCalledTimes(1);
        expect(flag.field().value).toBe("2");
    });

    it("has no rotations for a spin or a held value", () => {
        const spin = line([toss({ value: "builtin:rifle.dropSpin" })]);
        expect(spin.queryByTestId("cue-settings-rotations")).toBeNull();
        cleanup();
        const held = line([toss({ value: "builtin:horn.down", length: null })]);
        expect(held.queryByTestId("cue-settings-rotations")).toBeNull();
    });

    it("leaves several tosses that differ empty, and gives them all the number typed", () => {
        const view = line([
            toss({ id: 7, settings: { rotations: 6 } }),
            toss({ id: 8, beatId: 15, value: "builtin:flag.toss1" }),
        ]);
        expect(view.field().value).toBe("");
        expect(view.field().getAttribute("data-mixed")).toBe("true");
        // What they all take: the flag's four
        expect(
            view
                .getByTestId("cue-settings-rotations")
                .getAttribute("data-most"),
        ).toBe("4");
        fireEvent.focus(view.field());
        fireEvent.blur(view.field());
        expect(view.setRotations).not.toHaveBeenCalled();
        fireEvent.change(view.field(), { target: { value: "3" } });
        fireEvent.blur(view.field());
        expect(view.setRotations).toHaveBeenCalledWith(3);
    });
});

describe("what the picked cue is, and changing it (UI-40)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => {
        cleanup();
        useCueSelectionStore.getState().pick(null);
    });
    const line = (cue: DatabaseCue, kind: Kind) => {
        useCueSelectionStore.getState().pick(cue);
        const revalue = vi.fn();
        const view = renderSettings({ cue, editing: cue, revalue }, kind);
        return {
            ...view,
            revalue,
            what: view.getByTestId("cue-settings-what"),
        };
    };
    const lines = () =>
        [
            ...document.querySelectorAll<HTMLElement>(
                '[data-testid="cue-settings-what-menu"] [role="menuitem"]',
            ),
        ].map((el) => [
            el.getAttribute("data-testid"),
            el.textContent,
            el.hasAttribute("data-now"),
        ]);

    it("names the cue on a button that lists what its people can do, the one it is checked", () => {
        const down = { ...CUE, type: "position", value: "builtin:horn.down" };
        const { what, revalue } = line(down as DatabaseCue, "position");
        expect(what.textContent).toBe("Horns down");
        expect(what.getAttribute("aria-label")).toBe(
            "Horns down: change what this cue is",
        );
        fireEvent.keyDown(what, { key: "Enter" });
        // Brass hold horns: the horn's values, and nothing a flag or a rifle does
        expect(lines()).toEqual([
            ["cue-what-hornUp", "Horns up", false],
            ["cue-what-hornDown", "Horns down", true],
            ["cue-what-hornTrail", "Trail", false],
        ]);
        fireEvent.click(
            document.querySelector('[data-testid="cue-what-hornUp"]')!,
        );
        expect(revalue).toHaveBeenCalledWith({
            kind: "position",
            value: "builtin:horn.up",
        });
    });

    it("lists the things to hold for an Equipment cue", () => {
        const { what } = line(CUE, "equipment");
        expect(what.textContent).toBe("Rifle");
        fireEvent.keyDown(what, { key: "Enter" });
        const now = lines().filter((one) => one[2]);
        expect(now).toEqual([["cue-what-rifle", "Rifle", true]]);
        expect(lines().length).toBeGreaterThan(3);
    });

    it("is there with several cues picked, for all of them at once", () => {
        const down = {
            ...CUE,
            type: "position",
            value: "builtin:horn.down",
        } as DatabaseCue;
        const cues = [down, { ...down, id: 8, beatId: 9 }];
        useCueSelectionStore.getState().pickAlike(cues[0]!, cues.slice(1));
        const view = renderSettings(
            { cue: down, editing: down, picked: cues },
            "position",
        );
        expect(view.getByTestId("cue-settings-what").textContent).toBe(
            "Horns down",
        );
    });
});

describe("the chips beside a picked cue's settings (UI-40)", () => {
    afterEach(cleanup);
    const items = [
        { key: "a", label: "Rifle", chip: <button>Rifle</button>, on: null },
        { key: "b", label: "Flag", chip: <button>Flag</button>, on: null },
    ];

    it("are a plain row: a chip always adds, so nothing says they change the cue", () => {
        const { queryByTestId, getByRole } = render(
            <TolgeeProvider tolgee={tolgee}>
                <ChipRow items={items} onMoreClosed={() => {}} />
            </TolgeeProvider>,
        );
        expect(queryByTestId("cue-change-to")).toBeNull();
        expect(getByRole("group").getAttribute("data-changing")).toBeNull();
        expect(getByRole("group").className).not.toContain("border-accent");
    });
});
