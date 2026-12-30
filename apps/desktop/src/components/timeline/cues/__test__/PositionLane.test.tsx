import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueEdit } from "@/hooks/queries/useCues";
import type Marcher from "@/global/classes/Marcher";
import { compileShowCues } from "@/cues/showCues";
import { noteEditAhead } from "@/cues/cuesAhead";
import { positionLane } from "@/cues/equipmentLane";
import type { EditorCues } from "@/cues/useShowCues";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { publishCueCommands } from "@/cues/latestCueCommands";
import type { CueCommands } from "@/cues/useCueCommands";
import { setIsPlaying } from "@/stores/IsPlayingStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    notifyActionHandlersChanged,
    registerActionHandler,
} from "@/shortcuts/registry";
import { EquipmentLaneView } from "../EquipmentLane";
import { barName, isTightName } from "../cueLaneParts";

// What the lane says in a toast
const toasts: string[] = [];
vi.mock("sonner", async (original) => ({
    ...(await original<typeof import("sonner")>()),
    toast: { info: (message: string) => toasts.push(message) },
}));

// The edits a drag writes, instead of the database
const written: CueEdit[] = [];
vi.mock("@/hooks/queries/useCues", async (original) => ({
    ...(await original<typeof import("@/hooks/queries/useCues")>()),
    editCuesMutationOptions: () => ({
        mutationFn: async (edit: CueEdit) => {
            written.push(edit);
        },
    }),
}));

// How many times the show was compiled, to draw a drag's preview among others
let compiles = 0;
vi.mock("@/cues/showCues", async (original) => {
    const actual = await original<typeof import("@/cues/showCues")>();
    return {
        ...actual,
        compileShowCues: (...args: Parameters<typeof compileShowCues>) => {
            compiles += 1;
            return actual.compileShowCues(...args);
        },
    };
});

/**
 * Two rifles over 48 counts at 16 px a count. Beat ids are 100 + count; spec beat 0 is home, so
 * count c is spec beat c + 1.
 */
const PPB = 16;
const COUNTS = 48;
const beats = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: COUNTS }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const marchers = [1, 2].map(
    (id) =>
        ({
            id,
            section: "Rifle",
            drill_prefix: "R",
            drill_order: id,
            name: "",
            type: "marcher",
        }) as unknown as Marcher,
);
const cue = (
    id: number,
    count: number,
    value: string,
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id,
    type: "position",
    beatId: 100 + count,
    value: `builtin:rifle.${value}`,
    settings: {},
    length: null,
    transition: null,
    marcherIds: [1, 2],
    label: null,
    notes: null,
    createdAt: `2026-12-12 10:00:0${id}`,
    updatedAt: "",
    ...extra,
});
const toss = (id: number, count: number, turns: number, length: number) =>
    cue(id, count, "toss", { length, settings: { turns } });

function renderLane(cues: DatabaseCue[], pixelsPerBeat = PPB) {
    const compiled = compileShowCues(marchers, beats, cues);
    const show = {
        ...compiled,
        cues,
        marchers,
        flags: [],
        values: [],
        propIds: new Set<number>(),
    };
    const lane = positionLane({
        compiled: compiled.compiled,
        cues,
        usual: compiled.usual,
        countOfBeat: compiled.countOfBeat,
    });
    return render(
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={new QueryClient()}>
                <EquipmentLaneView
                    kind="position"
                    geometry={{
                        top: 0,
                        width: 2000,
                        pixelsPerBeat,
                        beatCount: beats.length,
                        snapBeats: [],
                        pageBeats: [],
                        downbeats: [],
                        leadingInset: 0,
                    }}
                    lane={lane}
                    show={show}
                    beats={beats}
                    folded={false}
                />
            </QueryClientProvider>
        </TolgeeProvider>,
    );
}

const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
const bar = (container: HTMLElement, cueId: number) =>
    container.querySelector<HTMLElement>(
        `[data-testid="position-lane-cue"][data-cue-id="${cueId}"]`,
    )!;
const endOf = (container: HTMLElement, cueId: number) =>
    bar(container, cueId).querySelector(
        '[data-testid="position-lane-cue-end"]',
    )!;

beforeAll(async () => {
    await tolgee.run();
    HTMLElement.prototype.setPointerCapture ??= () => {};
    // jsdom has no PointerEvent: without it a pointer event carries no button or clientX
    if (!("PointerEvent" in window)) {
        class PointerEventShim extends MouseEvent {
            readonly pointerId: number;
            readonly pointerType: string;
            constructor(type: string, init: PointerEventInit = {}) {
                super(type, init);
                this.pointerId = init.pointerId ?? 0;
                this.pointerType = init.pointerType ?? "mouse";
            }
        }
        Object.assign(window, { PointerEvent: PointerEventShim });
    }
});
beforeEach(() => {
    written.length = 0;
    setIsPlaying(false);
    useCueSelectionStore.getState().pick(null);
    useTimelineSelectionStore.setState({ playheadBeat: 1 });
});
afterEach(() => {
    publishCueCommands(null);
    cleanup();
});

describe("a bar's name", () => {
    it("is its abbreviation only when the name wouldn't fit and a shorter one exists", () => {
        expect(barName("Right flat", "R flat", 200)).toBe("Right flat");
        expect(barName("Right flat", "R flat", 30)).toBe("R flat");
        expect(barName("Pop toss", "Pop", 15)).toBe("Pop");
        expect(barName("Toss", "Toss", 15)).toBe("Toss");
        expect(barName("Rifle", undefined, 15)).toBe("Rifle");
    });

    it("is nothing where even the abbreviation wouldn't fit, when asked for a bare bar", () => {
        expect(barName("Flat right", "Flat R", 20, "bare")).toBe("");
        expect(barName("Carry", "Carry", 20, "bare")).toBe("");
        expect(barName("Carry", undefined, 20, "bare")).toBe("");
        expect(barName("Flat right", "Flat R", 40, "bare")).toBe("Flat R");
        expect(barName("Carry", "Carry", 60, "bare")).toBe("Carry");
        // not asked (the Equipment lane): it truncates as it always has
        expect(barName("Rifle", undefined, 15)).toBe("Rifle");
    });

    it("is the abbreviation's first characters that fit, when asked to cut, and nothing under two", () => {
        // a one-count pill at 16 px a count is 15 px: two characters
        expect(barName("Right shoulder", "Shoulder", 15, "cut")).toBe("Sh");
        expect(barName("Flat right", "Flat R", 30, "cut")).toBe("Flat");
        expect(barName("Carry", undefined, 20, "cut")).toBe("Car");
        expect(barName("Carry", "Carry", 13, "cut")).toBe("");
        // with room it is whole, as ever
        expect(barName("Flat right", "Flat R", 40, "cut")).toBe("Flat R");
    });
});

describe("a bar's padding", () => {
    it("is halved where the name may not fit with all of it", () => {
        // a one-count pill at the timeline's usual 32 px a count is 31 px
        expect(isTightName("Drop", 31)).toBe(true);
        expect(isTightName("Pop", 31)).toBe(false);
        expect(isTightName("Drop", 63)).toBe(false);
        expect(isTightName("", 4)).toBe(false);
    });
});

describe("the Position lane (fork #1297)", () => {
    it("draws a position as a bar and a toss as a pill named with its number", () => {
        const { container, getByTestId } = renderLane([
            cue(1, 4, "vertical"),
            toss(2, 12, 6, 3),
        ]);
        expect(getByTestId("position-lane")).toBeTruthy();
        expect(bar(container, 2).textContent).toBe("Toss 6");
        expect(bar(container, 2).className).toContain("rounded-full");
        expect(bar(container, 2).style.width).toBe(`${3 * PPB - 1}px`);
        // the position shows before the toss; after it they stay where it was caught, which is
        // drawn faint and isn't the cue's bar
        const vertical = container.querySelectorAll(
            '[data-testid="position-lane-cue"][data-cue-id="1"]',
        );
        expect([...vertical].map((el) => el.textContent)).toEqual(["Vertical"]);
        const plain = [
            ...container.querySelectorAll<HTMLElement>(
                '[data-testid="position-lane-default"]',
            ),
        ];
        expect(plain.map((el) => el.textContent)).toEqual([
            "Right flat",
            "Right flat",
        ]);
        expect(plain.map((el) => el.hasAttribute("data-caught"))).toEqual([
            false,
            true,
        ]);
        expect(plain[1].style.left).toBe(`${15 * PPB}px`);
    });

    it("draws the counts a change takes faint, before the cue's count", () => {
        // a transition of 3 starts two counts before the cue's count (the compile's rule)
        const { container } = renderLane([
            cue(1, 8, "vertical", { transition: 3 }),
        ]);
        const lead = container.querySelector<HTMLElement>(
            '[data-testid="position-lane-lead"]',
        )!;
        // the view starts at count 0: home isn't drawn
        expect(lead.style.left).toBe(`${6 * PPB}px`);
        expect(lead.style.width).toBe(`${2 * PPB - 1}px`);
        expect(bar(container, 1).style.left).toBe(`${8 * PPB}px`);
    });

    it("writes a toss's new length when the drag is let go, not while it moves", async () => {
        const { container } = renderLane([toss(2, 12, 6, 3)]);
        await act(async () => {
            fireEvent.pointerDown(endOf(container, 2), {
                ...pointer,
                clientX: 500,
            });
        });
        await act(async () => {
            for (const x of [516, 532])
                fireEvent.pointerMove(window, { ...pointer, clientX: x });
        });
        // Each length is a new row in the 3D bake, so nothing is written mid-drag
        expect(written).toEqual([]);
        // The lane's own preview shows where it would land
        expect(bar(container, 2).style.width).toBe(`${5 * PPB - 1}px`);
        await act(async () => {
            fireEvent.pointerUp(window, { ...pointer, clientX: 532 });
        });
        expect(written).toHaveLength(1);
        expect(written[0].modifiedCues).toEqual([{ id: 2, length: 5 }]);
    });

    it("compiles the show once for a count the drag lands on, however many moves land there", async () => {
        const { container } = renderLane([toss(2, 12, 6, 3)]);
        await act(async () => {
            fireEvent.pointerDown(endOf(container, 2), {
                ...pointer,
                clientX: 500,
            });
        });
        const move = (x: number) =>
            act(async () => {
                fireEvent.pointerMove(window, { ...pointer, clientX: x });
            });
        compiles = 0;
        for (const x of [515, 516, 517, 518, 519]) await move(x);
        expect(compiles).toBe(1);
        expect(bar(container, 2).style.width).toBe(`${4 * PPB - 1}px`);
        await move(532);
        expect(compiles).toBe(2);
        expect(bar(container, 2).style.width).toBe(`${5 * PPB - 1}px`);
        // back where it started: nothing to write, and the bar is drawn as it is
        await move(500);
        expect(bar(container, 2).style.width).toBe(`${3 * PPB - 1}px`);
        await act(async () => {
            fireEvent.pointerUp(window, { ...pointer, clientX: 500 });
        });
        expect(written).toEqual([]);
    });

    it("drops a drag the show starts playing in: no write, no preview, and no compile while it plays", async () => {
        const { container } = renderLane([toss(2, 12, 6, 3)]);
        await act(async () => {
            fireEvent.pointerDown(endOf(container, 2), {
                ...pointer,
                clientX: 500,
            });
        });
        const send = (type: "pointerMove" | "pointerUp", x: number) =>
            act(async () => {
                fireEvent[type](window, { ...pointer, clientX: x });
            });
        await send("pointerMove", 532);
        expect(bar(container, 2).style.width).toBe(`${5 * PPB - 1}px`);
        await act(async () => setIsPlaying(true));
        expect(bar(container, 2).style.width).toBe(`${3 * PPB - 1}px`);
        compiles = 0;
        await send("pointerMove", 564);
        await send("pointerUp", 564);
        expect(compiles).toBe(0);
        expect(written).toEqual([]);
        expect(bar(container, 2).style.width).toBe(`${3 * PPB - 1}px`);
    });

    it("drags from an edit that isn't read back yet", async () => {
        const cues = [toss(2, 12, 6, 3)];
        const { container } = renderLane(cues);
        // its length just set to 5 from the menu: the bar still shows 3
        const readBack = noteEditAhead({ cues } as unknown as EditorCues, {
            deletedCueIds: [],
            modifiedCues: [{ id: 2, length: 5 }],
            newCues: [],
        });
        await act(async () => {
            fireEvent.pointerDown(endOf(container, 2), {
                ...pointer,
                clientX: 500,
            });
        });
        await act(async () => {
            fireEvent.pointerMove(window, { ...pointer, clientX: 516 });
            fireEvent.pointerUp(window, { ...pointer, clientX: 516 });
        });
        readBack();
        expect(written.at(-1)?.modifiedCues).toEqual([{ id: 2, length: 6 }]);
    });

    it("a cue's menu can't change its value, number or length while the show plays, and says why", async () => {
        setIsPlaying(true);
        const setCueValue = vi.fn();
        const setTossNumber = vi.fn();
        publishCueCommands({
            setCueValue,
            setTossNumber,
        } as unknown as CueCommands);
        const { container, getByTestId } = renderLane([toss(2, 12, 6, 5)]);
        await act(async () => {
            fireEvent.contextMenu(bar(container, 2), {
                clientX: 300,
                clientY: 30,
            });
        });
        const why = (testId: string) => {
            const el = getByTestId(testId);
            expect(el.getAttribute("aria-disabled")).toBe("true");
            return document.getElementById(
                el.getAttribute("aria-describedby")!,
            )!.textContent;
        };
        expect(why("cue-menu-toss-number-row")).toBe(
            "Pause to change position",
        );
        expect(why("cue-menu-cueNaturalLength")).toBe(
            "Pause to change position",
        );
        const field = getByTestId("cue-menu-toss-number") as HTMLInputElement;
        expect(field.disabled).toBe(true);
        await act(async () => {
            fireEvent.change(field, { target: { value: "4" } });
            fireEvent.keyDown(field, { key: "Enter" });
        });
        const changeTo = getByTestId("cue-menu-change-to");
        await act(async () => {
            changeTo.focus();
            fireEvent.keyDown(changeTo, { key: "ArrowRight" });
        });
        expect(why("cue-menu-position-rifle.vertical")).toBe(
            "Pause to change position",
        );
        await act(async () => {
            fireEvent.click(getByTestId("cue-menu-position-rifle.vertical"));
        });
        expect(getByTestId("cue-menu")).toBeTruthy();
        expect(setCueValue).not.toHaveBeenCalled();
        expect(setTossNumber).not.toHaveBeenCalled();
    });

    it("a toss dragged past the next position stops there and keeps a length", async () => {
        const { container } = renderLane([
            toss(2, 12, 6, 3),
            cue(3, 20, "vertical"),
        ]);
        await act(async () => {
            fireEvent.pointerDown(endOf(container, 2), {
                ...pointer,
                clientX: 500,
            });
        });
        await act(async () => {
            fireEvent.pointerMove(window, { ...pointer, clientX: 900 });
            fireEvent.pointerUp(window, { ...pointer, clientX: 900 });
        });
        expect(written.at(-1)?.modifiedCues).toEqual([{ id: 2, length: 8 }]);
    });

    it("a toss dragged past its performers' change of piece stops there", async () => {
        const { container } = renderLane([
            toss(2, 12, 6, 3),
            {
                ...cue(3, 18, "x"),
                type: "equipment",
                value: "builtin:equipment.flag",
            },
        ]);
        await act(async () => {
            fireEvent.pointerDown(endOf(container, 2), {
                ...pointer,
                clientX: 500,
            });
        });
        await act(async () => {
            fireEvent.pointerMove(window, { ...pointer, clientX: 900 });
            fireEvent.pointerUp(window, { ...pointer, clientX: 900 });
        });
        expect(written.at(-1)?.modifiedCues).toEqual([{ id: 2, length: 6 }]);
    });

    it("dragging a toss sideways moves it, keeping its length and number", async () => {
        const { container } = renderLane([toss(2, 12, 6, 3)]);
        await act(async () => {
            fireEvent.pointerDown(bar(container, 2), {
                ...pointer,
                clientX: 500,
            });
        });
        await act(async () => {
            fireEvent.pointerMove(window, { ...pointer, clientX: 564 });
            fireEvent.pointerUp(window, { ...pointer, clientX: 564 });
        });
        expect(written.at(-1)?.modifiedCues).toEqual([
            { id: 2, beatId: 100 + 16 },
        ]);
    });

    it("a cue's menu says which page and count it is on, as the Facing lane's does", async () => {
        useTimelineSelectionStore.setState({
            pageBoxes: [
                { start: 0, end: 8, name: "1" },
                { start: 8, end: 16, name: "2" },
            ],
        });
        const { container, getByTestId } = renderLane([toss(2, 12, 6, 3)]);
        await act(async () => {
            fireEvent.contextMenu(bar(container, 2), {
                clientX: 300,
                clientY: 30,
            });
        });
        expect(getByTestId("cue-menu-where").textContent).toBe(
            "Page 2 count 5",
        );
        act(() => {
            useTimelineSelectionStore.setState({ pageBoxes: [] });
        });
    });

    it("a toss's menu has its number field, kept whole and inside the toss's range", async () => {
        const setTossNumber = vi.fn();
        publishCueCommands({ setTossNumber } as unknown as CueCommands);
        const { container, getByTestId, queryByTestId } = renderLane([
            cue(1, 4, "vertical"),
            toss(2, 12, 6, 3),
        ]);
        await act(async () => {
            fireEvent.contextMenu(bar(container, 2), {
                clientX: 300,
                clientY: 30,
            });
        });
        expect(useCueSelectionStore.getState().cueId).toBe(2);
        expect(getByTestId("cue-menu-heading").textContent).toContain("Toss 6");
        expect(getByTestId("cue-menu-change-to")).toBeTruthy();
        // ticked, once: it's at the length a six takes there
        expect(
            getByTestId("cue-menu-cueNaturalLength").querySelectorAll("svg"),
        ).toHaveLength(1);
        expect(getByTestId("cue-menu-cueNaturalLength").textContent).toContain(
            "3 counts",
        );
        // a toss starts on its count: no change to time
        expect(queryByTestId("cue-menu-change-0")).toBeNull();
        const field = getByTestId("cue-menu-toss-number") as HTMLInputElement;
        expect(field.value).toBe("6");
        expect(field.min).toBe("1");
        expect(field.max).toBe("10");
        await act(async () => {
            fireEvent.change(field, { target: { value: "14" } });
            fireEvent.keyDown(field, { key: "Enter" });
        });
        expect(setTossNumber).toHaveBeenLastCalledWith(10);
        await act(async () => {
            fireEvent.change(field, { target: { value: "3.6" } });
            fireEvent.blur(field);
        });
        expect(setTossNumber).toHaveBeenLastCalledWith(4);
        setTossNumber.mockClear();
        await act(async () => {
            fireEvent.change(field, { target: { value: "" } });
            fireEvent.blur(field);
        });
        expect(setTossNumber).not.toHaveBeenCalled();
        expect(field.value).toBe("6");
    });

    it("a number still typed when the menu closes is written", async () => {
        const setTossNumber = vi.fn();
        publishCueCommands({ setTossNumber } as unknown as CueCommands);
        const { container, getByTestId, queryByTestId } = renderLane([
            toss(2, 12, 6, 3),
        ]);
        await act(async () => {
            fireEvent.contextMenu(bar(container, 2), {
                clientX: 300,
                clientY: 30,
            });
        });
        const field = getByTestId("cue-menu-toss-number") as HTMLInputElement;
        await act(async () => {
            fireEvent.change(field, { target: { value: "4" } });
        });
        expect(setTossNumber).not.toHaveBeenCalled();
        // closed without the field losing focus first, as a click outside closes it
        await act(async () => {
            fireEvent.keyDown(getByTestId("cue-menu"), { key: "Escape" });
        });
        expect(queryByTestId("cue-menu")).toBeNull();
        expect(setTossNumber).toHaveBeenCalledTimes(1);
        expect(setTossNumber).toHaveBeenCalledWith(4);
    });

    it("the number's row is a menu entry: Enter on it puts the cursor in the field", async () => {
        publishCueCommands({
            setTossNumber: vi.fn(),
        } as unknown as CueCommands);
        const { container, getByTestId } = renderLane([toss(2, 12, 6, 3)]);
        await act(async () => {
            fireEvent.contextMenu(bar(container, 2), {
                clientX: 300,
                clientY: 30,
            });
        });
        const row = getByTestId("cue-menu-toss-number-row");
        expect(row.getAttribute("role")).toBe("menuitem");
        await act(async () => {
            row.focus();
            fireEvent.keyDown(row, { key: "Enter" });
        });
        expect(document.activeElement).toBe(
            getByTestId("cue-menu-toss-number"),
        );
        expect(getByTestId("cue-menu")).toBeTruthy();
    });

    it("a bar too narrow for its name shows the value's abbreviation, or the start of it, and its name in its tooltip", () => {
        const { container } = renderLane([
            cue(1, 4, "rightShoulder", { length: 4 }),
            toss(2, 12, 6, 3),
            cue(3, 20, "rightShoulder", { length: 8 }),
            cue(4, 30, "rightShoulder", { length: 1 }),
        ]);
        // four counts are 63 px: "Right shoulder" doesn't fit, "Shoulder" does
        expect(bar(container, 1).textContent).toBe("Shoulder");
        expect(bar(container, 1).title).toBe("Right shoulder");
        // "Toss 6" fits three counts
        expect(bar(container, 2).textContent).toBe("Toss 6");
        expect(bar(container, 2).title).toBe("");
        // with room, the name, and no tooltip
        expect(bar(container, 3).textContent).toBe("Right shoulder");
        expect(bar(container, 3).title).toBe("");
        // one count: the abbreviation's first two letters, no ellipsis, and the tooltip names it
        expect(bar(container, 4).textContent).toBe("Sh");
        expect(bar(container, 4).title).toBe("Right shoulder");
    });

    it("a short catch piece shows no name, and its tooltip says what and why", () => {
        // caught on 13 in right flat, until Vertical on 15
        const { container } = renderLane([
            cue(1, 4, "leftFlat"),
            toss(2, 12, 1, 1),
            cue(3, 15, "vertical"),
        ]);
        const caught = container.querySelector<HTMLElement>("[data-caught]")!;
        expect(caught.style.width).toBe(`${2 * PPB - 1}px`);
        expect(caught.textContent).toBe("");
        expect(caught.title).toBe(
            "Right flat · Where they stay after the catch, until their next position",
        );
    });

    it("a cone too short for where it is keeps its bar with a warning edge, and says what it needs", () => {
        const flag = {
            ...cue(9, 0, "x"),
            type: "equipment",
            value: "builtin:equipment.flag",
        };
        const cone = {
            ...cue(2, 12, "x", { length: 3 }),
            value: "builtin:flag.cone",
        };
        const { container } = renderLane([flag, cone]);
        // it plays something: a solid bar with a warning's edge, not the struck-out hollow one
        expect(bar(container, 2).hasAttribute("data-short")).toBe(true);
        expect(bar(container, 2).hasAttribute("data-unfit")).toBe(false);
        expect(bar(container, 2).className).not.toMatch(/line-through/);
        expect(bar(container, 2).className).not.toMatch(/bg-transparent/);
        expect(bar(container, 2).className).toMatch(/border-2/);
        expect(bar(container, 2).title).toMatch(
            /^Too short here: it needs 4 counts/,
        );
    });

    it("a one-count spin too short to turn keeps its word: its warning edge takes no room from it, and it never ends in an ellipsis", () => {
        const flag = (
            id: number,
            count: number,
            key: string,
            length: number,
        ) => ({
            ...cue(id, count, "x", { length }),
            value: `builtin:flag.${key}`,
        });
        const { container } = renderLane(
            [
                {
                    ...cue(9, 0, "x"),
                    type: "equipment",
                    value: "builtin:equipment.flag",
                },
                flag(1, 12, "dropSpin", 1),
                flag(2, 16, "dropSpin", 2),
                flag(3, 20, "cone", 3),
            ],
            32,
        );
        const name = (id: number) =>
            bar(container, id).querySelector(
                '[data-testid="position-lane-cue-name"] > span',
            )!;
        expect(bar(container, 1).hasAttribute("data-short")).toBe(true);
        expect(bar(container, 1).textContent).toBe("Drop");
        expect(bar(container, 1).className).toMatch(/border-2/);
        // 2 px of edge, and no padding beside it: as close as any tight bar's name
        expect(bar(container, 1).className).toMatch(/px-0/);
        expect(bar(container, 1).title).toMatch(/^Drop spin · Too short here/);
        // with room: 2 px of edge and 2 of padding, the 4 a pill without an edge has
        expect(bar(container, 3).hasAttribute("data-short")).toBe(true);
        expect(bar(container, 3).className).toMatch(/px-2/);
        expect(bar(container, 2).className).toMatch(/px-4/);
        for (const id of [1, 2, 3])
            expect(name(id).className).not.toMatch(/truncate/);
    });

    it("a parallel toss right behind a catch is drawn as not fitting, and says what it needs", () => {
        const parallel = {
            ...toss(3, 14, 1, 1),
            value: "builtin:rifle.parallelToss",
        };
        const { container } = renderLane([toss(2, 12, 2, 2), parallel]);
        expect(bar(container, 3).hasAttribute("data-unfit")).toBe(true);
        expect(bar(container, 3).hasAttribute("data-unprepared")).toBe(true);
        expect(bar(container, 3).className).toMatch(/line-through/);
        // hollow: a rifle's fill would otherwise win over the transparent one
        expect(bar(container, 3).className).not.toMatch(/bg-yellow/);
        expect(bar(container, 3).hasAttribute("data-short")).toBe(false);
        expect(bar(container, 3).title).toMatch(
            /Not played: it needs half a count before it to prepare\. Move it later, or lengthen the move before it\./,
        );
        expect(bar(container, 2).hasAttribute("data-unfit")).toBe(false);
    });

    it("a cue's menu says why it doesn't play, which a finger can't read in the tooltip", async () => {
        const parallel = {
            ...toss(3, 14, 1, 1),
            value: "builtin:rifle.parallelToss",
        };
        const view = renderLane([toss(2, 12, 2, 2), parallel]);
        const open = (id: number) =>
            act(async () => {
                fireEvent.contextMenu(bar(view.container, id), {
                    clientX: 300,
                    clientY: 30,
                });
            });
        await open(3);
        expect(view.getByTestId("cue-menu-problem").textContent).toMatch(
            /^Not played: it needs half a count/,
        );
        await act(async () => {
            fireEvent.keyDown(view.getByTestId("cue-menu"), { key: "Escape" });
        });
        await open(2);
        expect(view.getByTestId("cue-menu")).toBeTruthy();
        expect(view.queryByTestId("cue-menu-problem")).toBeNull();
    });

    it("a toss on the first count is clear of the row's name, which starts after it", () => {
        const parallel = {
            ...toss(2, 0, 1, 1),
            value: "builtin:rifle.parallelToss",
        };
        const { container, getAllByTestId } = renderLane([parallel]);
        const first = bar(container, 2);
        expect(first.style.left).toBe("0px");
        const name = getAllByTestId("position-lane-row-name")[0]!;
        expect(name.style.marginLeft).toBe(`${PPB}px`);
        // its own name isn't pushed past the row's
        expect(
            first.querySelector<HTMLElement>(
                '[data-testid="position-lane-cue-name"]',
            )!.style.marginLeft,
        ).toBe("0px");
        // a row that starts with a long bar keeps its name at the start
        const { getAllByTestId: others } = renderLane([cue(1, 0, "leftFlat")]);
        expect(others("position-lane-row-name").at(-1)!.style.marginLeft).toBe(
            "",
        );
    });

    it("a flag parallel toss right behind a catch says it needs three quarters of a count", () => {
        const flag = {
            ...cue(9, 0, "x"),
            type: "equipment",
            value: "builtin:equipment.flag",
        };
        const first = {
            ...toss(2, 12, 1, 2),
            value: "builtin:flag.toss",
        };
        const parallel = {
            ...toss(3, 14, 1, 1),
            value: "builtin:flag.parallelToss",
        };
        const { container } = renderLane([flag, first, parallel]);
        expect(bar(container, 3).title).toMatch(
            /Not played: it needs three quarters of a count before it to prepare/,
        );
    });

    it("dragging a cone's end under one whole figure stops there and says why", async () => {
        const flag = {
            ...cue(9, 0, "x"),
            type: "equipment",
            value: "builtin:equipment.flag",
        };
        const cone = {
            ...cue(2, 12, "x", { length: 7 }),
            value: "builtin:flag.cone",
        };
        const { container } = renderLane([flag, cone]);
        const dragEnd = async (to: number) => {
            await act(async () => {
                fireEvent.pointerDown(endOf(container, 2), {
                    ...pointer,
                    clientX: 500,
                });
            });
            await act(async () => {
                fireEvent.pointerMove(window, { ...pointer, clientX: to });
                fireEvent.pointerUp(window, { ...pointer, clientX: to });
            });
        };
        toasts.length = 0;
        // one count shorter is fine, and says nothing
        await dragEnd(500 - PPB);
        expect(written.at(-1)?.modifiedCues).toEqual([{ id: 2, length: 6 }]);
        expect(toasts).toEqual([]);
        // down to a count: it stops at the four a cone needs
        await dragEnd(500 - 6 * PPB);
        expect(written.at(-1)?.modifiedCues).toEqual([{ id: 2, length: 4 }]);
        expect(toasts).toEqual(["It needs at least 4 counts to play whole"]);
    });

    it("a flourish's end can't be dragged under the three counts it needs, and its menu greys shorter lengths", async () => {
        const sabre = {
            ...cue(9, 0, "x"),
            type: "equipment",
            value: "builtin:equipment.sabre",
        };
        const flourish = {
            ...cue(2, 12, "x", { length: 5 }),
            value: "builtin:sabre.flourish",
        };
        const { container, getByTestId } = renderLane([sabre, flourish]);
        expect(bar(container, 2).textContent).toBe("Flourish");
        await act(async () => {
            fireEvent.pointerDown(endOf(container, 2), {
                ...pointer,
                clientX: 500,
            });
        });
        await act(async () => {
            fireEvent.pointerMove(window, { ...pointer, clientX: 300 });
            fireEvent.pointerUp(window, { ...pointer, clientX: 300 });
        });
        expect(written.at(-1)?.modifiedCues).toEqual([{ id: 2, length: 3 }]);
        const unregister = registerActionHandler("cueMakeMomentary", {
            run: () => {},
            isEnabled: () => true,
        });
        try {
            await act(async () => {
                fireEvent.contextMenu(bar(container, 2), {
                    clientX: 300,
                    clientY: 30,
                });
            });
            expect(
                getByTestId("cue-menu-momentary-2").getAttribute(
                    "aria-disabled",
                ),
            ).toBe("true");
            expect(
                getByTestId("cue-menu-momentary-4").getAttribute(
                    "aria-disabled",
                ),
            ).toBeNull();
        } finally {
            unregister();
            notifyActionHandlersChanged();
        }
    });

    it("names a toss stored under its old id with its number", () => {
        const { container } = renderLane([cue(2, 12, "toss2", { length: 3 })]);
        expect(bar(container, 2).textContent).toBe("Toss 2");
    });

    it("draws a cue that fits none of its performers hollow, and it can still be picked", async () => {
        const { container, getByTestId } = renderLane([
            toss(2, 12, 6, 3),
            {
                ...cue(3, 8, "x"),
                type: "equipment",
                value: "builtin:equipment.flag",
            },
        ]);
        const unfit = bar(container, 2);
        expect(unfit.hasAttribute("data-unfit")).toBe(true);
        expect(unfit.title).toMatch(/fits none of its performers/);
        await act(async () => {
            fireEvent.contextMenu(unfit, { clientX: 300, clientY: 30 });
        });
        expect(useCueSelectionStore.getState().cueId).toBe(2);
        expect(getByTestId("cue-menu-heading").textContent).toContain("Toss 6");
    });

    it("a position's menu offers how long its change takes, and no number", async () => {
        const { container, getByTestId, queryByTestId } = renderLane([
            cue(1, 8, "vertical", { transition: 3 }),
        ]);
        await act(async () => {
            fireEvent.contextMenu(bar(container, 1), {
                clientX: 300,
                clientY: 30,
            });
        });
        expect(queryByTestId("cue-menu-toss-number")).toBeNull();
        expect(queryByTestId("cue-menu-cueNaturalLength")).toBeNull();
        expect(
            getByTestId("cue-menu-change-2").getAttribute("aria-checked") ??
                getByTestId("cue-menu-change-2").getAttribute("data-state"),
        ).toMatch(/true|checked/);
        expect(getByTestId("cue-menu-change-0").textContent).toBe("No time");
    });
});
