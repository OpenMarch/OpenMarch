import { afterEach, beforeEach, describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { rowTool } from "../../__test__/fakeRowKind";
import { setShapeField } from "../../field/shapeField";
import { shapeContextFor } from "../../field/shapeFieldContext";
import type { XY } from "../../types";
import {
    canRedoPick,
    canUndoPick,
    hoverPick,
    layOutPicks,
    movePick,
    pairsMade,
    pickDrawing,
    pressPick,
    pressToPick,
    redoPick,
    releasePick,
    setPlacedPickSubject,
    stopPicking,
    takeBackPairAt,
    togglePicking,
    undoPick,
    undoPickOrShape,
    usePickStore,
    type PickSubject,
} from "../pickByHand";
import {
    closeShapeTool,
    openShapeTool,
    useShapeToolStore,
} from "../shapeToolStore";
import { toolEnvFor } from "../toolEnv";
import {
    openTool,
    pointerMove,
    press,
    release,
    setOrder,
    slotsOf,
    startsOf,
} from "../toolMachine";

/**
 * Picking who goes where by hand, the session (09-who-goes-where.md), on a placed shape's
 * stand-in and on the open shape: marchers and spots picked in order pair up, a drag picks what it
 * passes, a pair can be taken back, everyone's walk is drawn, Undo takes back picks and pairs, an
 * option from the menu starts over (2026-12-06), and a press on a start begins picking.
 */

const fieldProperties =
    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const field = () => ({
    fieldProperties,
    zoom: () => 1,
    marchers: () => [],
    drawn: () => new Map(),
});

/** Far enough apart that a press reaches only the one under it */
const GAP = 100;
const row = (n: number, y: number): XY[] =>
    Array.from({ length: n }, (_, i) => ({ x: i * GAP, y }));

/**
 * A placed shape's stand-in: marchers in a row, spots in a row below, each change saved as one
 * undo step the way the placed subject saves it, with how many steps were saved and undone. An
 * option lays everyone out in order, or backwards for Reverse
 */
function placedSubject(start: readonly number[]) {
    const marchers = row(start.length, 0);
    const spots = row(start.length, 400);
    const state = {
        assignment: [...start],
        steps: [] as number[][],
        redos: [] as number[][],
        saved: 0,
        undone: 0,
        byHand: 0,
        isByHand: false,
    };
    const save = (next: number[]) => {
        if (next.every((slot, m) => slot === state.assignment[m])) return false;
        state.steps.push(state.assignment);
        state.redos = [];
        state.assignment = next;
        state.saved++;
        // Every save is By hand
        state.isByHand = true;
        return true;
    };
    const subject: PickSubject = {
        about: "placed",
        points: () => ({ marchers, spots }),
        assignment: () => state.assignment,
        ids: () => marchers.map((_, i) => i + 1),
        pair(pairs) {
            const next = [...state.assignment];
            for (const [m, slot] of pairs) {
                const there = next.indexOf(slot);
                if (there >= 0 && there !== m) next[there] = next[m]!;
                next[m] = slot;
            }
            return save(next);
        },
        undo() {
            state.undone++;
            const was = state.steps.pop();
            if (!was) return;
            state.redos.push(state.assignment);
            state.assignment = was;
        },
        redo() {
            const next = state.redos.pop();
            if (!next) return;
            state.steps.push(state.assignment);
            state.assignment = next;
        },
        hand() {
            if (state.isByHand) return false;
            state.isByHand = true;
            state.byHand++;
            return true;
        },
        layOut: (choice) =>
            save(
                start.map((_, m) =>
                    choice === "reverse" ? start.length - 1 - m : m,
                ),
            ),
    };
    setPlacedPickSubject(() => subject);
    return { marchers, spots, state };
}

/** {@link placedSubject}, with picking turned on (W) */
function placed(start: readonly number[]) {
    const made = placedSubject(start);
    togglePicking();
    return made;
}

const session = () => usePickStore.getState().session!;
const click = (at: XY) => {
    pressPick(at);
    releasePick();
};

beforeEach(() => {
    setShapeField({
        fieldProperties: () => fieldProperties,
        zoom: () => 1,
        marchers: () => [],
        drawn: () => new Map(),
    });
});

afterEach(() => {
    stopPicking();
    setPlacedPickSubject(null);
    closeShapeTool();
    setShapeField(null);
});

describe("starting", () => {
    it("sets By hand, with nothing picked and nothing to undo", () => {
        const { state } = placed([3, 2, 1, 0]);
        expect(session()).toMatchObject({ marchers: [], spots: [], pairs: [] });
        expect(canUndoPick(session())).toBe(false);
        expect(state.byHand).toBe(1);
    });

    it("draws everyone's walk, thin, and names each where they start", () => {
        const { marchers, spots } = placed([3, 2, 1, 0]);
        const drawing = pickDrawing()!;
        expect(drawing.lines).toEqual(
            marchers.map((from, m) => ({
                from,
                to: spots[3 - m]!,
                hand: false,
            })),
        );
        expect(drawing.names.map((n) => n.at)).toEqual(marchers);
        expect(drawing.marks).toEqual([]);
    });
});

describe("pairs", () => {
    it("a marcher, then a spot: the marcher takes it and whoever stood there theirs, one undo step", () => {
        const { marchers, spots, state } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        expect(session().marchers).toEqual([0]);
        click(spots[0]!);
        expect(state.assignment).toEqual([0, 2, 1, 3]);
        expect(state.saved).toBe(1);
        expect(session().pairs).toEqual([[0, 0]]);
        // Numbered at both ends, and its walk drawn heavier
        expect(pickDrawing()!.marks).toEqual([
            { at: marchers[0], text: "1" },
            { at: spots[0], text: "1" },
        ]);
        expect(pickDrawing()!.lines[0]).toMatchObject({ hand: true });
    });

    it("several marchers, then several spots: the first takes the first, and so on", () => {
        const { marchers, spots, state } = placed([0, 1, 2, 3]);
        click(marchers[0]!);
        click(marchers[1]!);
        click(spots[3]!);
        click(spots[2]!);
        expect(state.assignment[0]).toBe(3);
        expect(state.assignment[1]).toBe(2);
        // One undo step a pair
        expect(state.saved).toBe(2);
    });

    it("a drag through marchers picks them in the order it reaches them", () => {
        const { marchers } = placed([0, 1, 2, 3]);
        pressPick(marchers[2]!);
        movePick(marchers[1]!);
        movePick(marchers[0]!);
        releasePick();
        expect(session().marchers).toEqual([2, 1, 0]);
    });

    it("a right-click on a pair takes it back, the two marchers trading back", () => {
        const { marchers, spots, state } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        click(spots[0]!);
        expect(takeBackPairAt(spots[0]!)).toBe(true);
        expect(state.assignment).toEqual([3, 2, 1, 0]);
        expect(session().pairs).toEqual([]);
    });
});

describe("pointing at a marcher", () => {
    it("makes their walk stand out and fades the others", () => {
        const { marchers } = placed([3, 2, 1, 0]);
        hoverPick(marchers[1]!);
        const lines = pickDrawing()!.lines;
        expect(lines[1]).toMatchObject({ strong: true });
        expect(lines.filter((l) => l.faded)).toHaveLength(3);
    });

    it("at a spot, makes the walk of the marcher on it stand out", () => {
        const { spots } = placed([3, 2, 1, 0]);
        hoverPick(spots[0]!);
        expect(pickDrawing()!.lines[3]).toMatchObject({ strong: true });
    });

    it("already paired, still makes their walk stand out, though a press there won't pick them", () => {
        const { marchers, spots } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        click(spots[0]!);
        hoverPick(marchers[0]!);
        expect(session().hover).toBeNull();
        expect(pickDrawing()!.lines[0]).toMatchObject({ strong: true });
    });
});

describe("the pairs counted on the menu's button", () => {
    it("are the pairs that still hold: a spot picked again keeps only its latest pair", () => {
        const { marchers, spots } = placed([0, 1, 2, 3]);
        click(marchers[0]!);
        click(spots[3]!);
        click(marchers[1]!);
        click(spots[2]!);
        expect(pairsMade(session())).toBe(2);
        takeBackPairAt(spots[2]!);
        expect(pairsMade(session())).toBe(1);
    });
});

describe("Redo", () => {
    it("puts back a pair Undo took back, numbered again, in step with the shape", () => {
        const { marchers, spots, state } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        click(spots[0]!);
        undoPick();
        expect(canRedoPick()).toBe(true);
        redoPick();
        expect(state.assignment).toEqual([0, 2, 1, 3]);
        expect(session().pairs).toEqual([[0, 0]]);
        // And Undo takes it back again, through the shape
        undoPick();
        expect(state.assignment).toEqual([3, 2, 1, 0]);
    });

    it("puts back an option Undo took back, and the next Undo takes the option back, not a pair", () => {
        const { marchers, spots, state } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        click(spots[0]!);
        layOutPicks("keep");
        undoPick();
        redoPick();
        expect(state.assignment).toEqual([0, 1, 2, 3]);
        expect(session().pairs).toEqual([]);
        undoPick();
        expect(state.assignment).toEqual([0, 2, 1, 3]);
        expect(session().pairs).toEqual([[0, 0]]);
    });

    it("has nothing to put back once something new is picked", () => {
        const { marchers, spots } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        click(spots[0]!);
        undoPick();
        click(marchers[1]!);
        expect(canRedoPick()).toBe(false);
    });

    it("puts back a press-begun pair with its By hand, both steps", () => {
        const { marchers, spots, state } = placedSubject([3, 2, 1, 0]);
        pressToPick(marchers[0]!);
        releasePick();
        click(spots[0]!);
        undoPick();
        redoPick();
        expect(state.assignment).toEqual([0, 2, 1, 3]);
        expect(session().pairs).toEqual([[0, 0]]);
        expect(canUndoPick(session())).toBe(true);
    });
});

describe("Undo", () => {
    it("takes back a pick still waiting, without the shape's undo", () => {
        const { marchers, state } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        expect(canUndoPick(session())).toBe(true);
        undoPick();
        expect(session().marchers).toEqual([]);
        expect(state.undone).toBe(0);
    });

    it("takes back the last pair through the shape's undo", () => {
        const { marchers, spots, state } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        click(spots[0]!);
        undoPick();
        expect(state.assignment).toEqual([3, 2, 1, 0]);
        expect(state.undone).toBe(1);
        expect(session().pairs).toEqual([]);
        expect(canUndoPick(session())).toBe(false);
    });

    it("does nothing with nothing done this session", () => {
        const { state } = placed([3, 2, 1, 0]);
        undoPick();
        expect(state.undone).toBe(0);
    });
});

describe("an option chosen in the Who goes where menu", () => {
    it("lays everyone out by it again, clears the pairs and keeps picking", () => {
        const { marchers, spots, state } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        click(spots[3]!);
        layOutPicks("reverse");
        expect(state.assignment).toEqual([3, 2, 1, 0]);
        expect(session()).toMatchObject({ pairs: [], marchers: [] });
        expect(usePickStore.getState().session).not.toBeNull();
    });

    it("is one step, which Undo takes back with the pairs", () => {
        const { marchers, spots, state } = placed([3, 2, 1, 0]);
        click(marchers[0]!);
        click(spots[0]!);
        layOutPicks("keep");
        expect(state.assignment).toEqual([0, 1, 2, 3]);
        undoPick();
        expect(state.assignment).toEqual([0, 2, 1, 3]);
        expect(session().pairs).toEqual([[0, 0]]);
    });
});

describe("a press on a marcher's start, not picking yet", () => {
    it("starts picking with that press, the marcher picked", () => {
        const { marchers, state } = placedSubject([3, 2, 1, 0]);
        expect(pressToPick(marchers[0]!)).toBe(true);
        releasePick();
        expect(session().marchers).toEqual([0]);
        // Not By hand until a pair is made
        expect(state.byHand).toBe(0);
    });

    it("sets By hand with the first pair, and Undo takes both back", () => {
        const { marchers, spots, state } = placedSubject([3, 2, 1, 0]);
        pressToPick(marchers[0]!);
        releasePick();
        click(spots[0]!);
        expect(state.byHand).toBe(1);
        expect(state.assignment).toEqual([0, 2, 1, 3]);
        undoPick();
        // The pair's step and By hand's
        expect(state.undone).toBe(2);
    });

    it("off every start starts nothing", () => {
        const { spots } = placedSubject([0, 1, 2, 3]);
        expect(pressToPick({ x: 150, y: 200 })).toBe(false);
        expect(pressToPick(spots[0]!)).toBe(false);
        expect(usePickStore.getState().session).toBeNull();
    });

    it("starts nothing with no shape to pick on", () => {
        expect(pressToPick({ x: 0, y: 0 })).toBe(false);
    });
});

describe("on the open shape", () => {
    const tool = () => useShapeToolStore.getState().tool!;

    /**
     * Four marchers in a row, a row drawn above them: the starts and the spots. Laid out by
     * `order`: Reverse has everyone crossing over, so every click is a change
     */
    function openRow(order: "reverse" | "nearest" = "reverse") {
        const env = toolEnvFor(field());
        const ctx = shapeContextFor(field());
        const marchers = Array.from({ length: 4 }, (_, i) => ({
            id: i + 1,
            at: { x: 300 + i * GAP, y: 900 },
            drillRank: i,
            // Their order along a line, which Reverse runs backwards
            along: i,
        }));
        let t = openTool(rowTool, marchers);
        t = press(t, { x: 300, y: 300 }, env);
        t = pointerMove(t, { x: 300 + 3 * GAP, y: 300 }, env);
        t = release(t, ctx);
        t = setOrder(t, order, ctx);
        openShapeTool(t, null, null);
        return { starts: startsOf(tool()), spots: slotsOf(tool(), ctx), ctx };
    }

    it("W sets it By hand, and a pair is one undo step", () => {
        const { starts, spots } = openRow();
        togglePicking();
        expect(tool().order).toBe("hand");
        const before = tool().assignment!;
        click(starts[0]!);
        click(spots[before[3]!]!);
        expect(tool().assignment![0]).toBe(before[3]);
        expect(tool().assignment![3]).toBe(before[0]);
        undoPickOrShape();
        expect(tool().assignment).toEqual(before);
    });

    it("an option lays everyone out again, still By hand, as one undo step", () => {
        const { starts, spots } = openRow("nearest");
        togglePicking();
        const laidOut = tool().assignment!;
        // The two ends traded by hand, then Least travel chosen again
        click(starts[0]!);
        click(spots[laidOut[3]!]!);
        const traded = tool().assignment!;
        expect(traded).not.toEqual(laidOut);
        layOutPicks("nearest");
        expect(tool().order).toBe("hand");
        expect(tool().assignment).toEqual(laidOut);
        expect(session().pairs).toEqual([]);
        undoPick();
        expect(tool().assignment).toEqual(traded);
        expect(session().pairs).toHaveLength(1);
    });

    it("ends when the shape closes", () => {
        openRow();
        togglePicking();
        closeShapeTool();
        expect(usePickStore.getState().session).toBeNull();
    });
});
