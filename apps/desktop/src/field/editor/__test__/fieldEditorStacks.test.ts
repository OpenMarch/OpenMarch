import { describe, expect, it, vi } from "vitest";
import {
    FieldEditor,
    type DropResult,
    type FieldEditorPorts,
    type FieldPoint,
    type FieldPointer,
    type StackedItems,
} from "../fieldEditor";
import type { MarcherPosition } from "../moveGesture";

const ZOOM = 2;
/** Every prop here is a square this far from its center to its sides */
const HALF = 50;

/**
 * Marcher 1 at (100, 100), clear of everything. Props 2, 3 and 4, drawn in that order (4 on top):
 * 2 and 3 centered on (300, 100), 4 on (330, 100), so 4 alone holds x 350 to 380 and all three
 * hold x 280 to 350. Marcher 5 stands on the three at (310, 100).
 */
const PLACES = new Map<number, FieldPoint>([
    [1, { x: 100, y: 100 }],
    [2, { x: 300, y: 100 }],
    [3, { x: 300, y: 100 }],
    [4, { x: 330, y: 100 }],
    [5, { x: 310, y: 100 }],
]);
const PROPS = [2, 3, 4];

function setup({ selected = [] as number[], isMac = false } = {}) {
    const places = new Map(PLACES);
    const state = {
        places,
        selected: [...selected] as readonly number[],
        drops: [] as (readonly MarcherPosition[])[],
        stacks: [] as StackedItems[],
        props: [...PROPS],
        locked: [] as number[],
        dimmed: [] as number[],
        add: false,
    };
    const setSelection = vi.fn((ids: readonly number[]) => {
        state.selected = ids;
    });
    const under = (point: FieldPoint, accept = (_id: number) => true) =>
        state.props
            .filter((id) => {
                const at = places.get(id)!;
                return (
                    accept(id) &&
                    Math.abs(point.x - at.x) <= HALF &&
                    Math.abs(point.y - at.y) <= HALF
                );
            })
            .reverse();
    const ports: FieldEditorPorts = {
        selection: { get: () => state.selected, set: setSelection },
        marchers: () => ({
            ids: [...places.keys()],
            positions: Float64Array.from(
                [...places.values()].flatMap(({ x, y }) => [x, y]),
            ),
        }),
        isItem: (id) => PROPS.includes(id),
        isLocked: (id) => state.locked.includes(id),
        itemAt: (point, accept) => under(point, accept)[0] ?? null,
        itemsAt: under,
        itemHandlesShown: () => false,
        lockedItemClicked: vi.fn(),
        pickItem: (stack) => state.stacks.push(stack),
        zoom: () => ZOOM,
        canSelect: (id) => !state.dimmed.includes(id),
        showPositions: vi.fn(),
        drop: (positions) => {
            state.drops.push([...positions]);
            return Promise.resolve<DropResult>("saved");
        },
    };
    const editor = new FieldEditor(ports, {
        now: () => 0,
        isMac,
        onScreen: {
            roles: () => new Set(),
            subscribe: () => () => {},
            add: () => state.add,
        },
    });
    return { editor, state, ports, setSelection };
}

const at = (
    x: number,
    y: number,
    modifiers: Partial<Omit<FieldPointer, "field" | "screen">> = {},
): FieldPointer => ({
    field: { x, y },
    screen: { x: x * ZOOM, y: y * ZOOM },
    button: 0,
    kind: "mouse",
    shift: false,
    alt: false,
    ctrl: false,
    meta: false,
    ...modifiers,
});

/** A point all three props hold, clear of marcher 5 */
const STACK = [340, 130] as const;

const click = (
    editor: FieldEditor,
    x: number,
    y: number,
    modifiers: Parameters<typeof at>[2] = {},
) => {
    editor.pointerDown(at(x, y, modifiers));
    editor.pointerUp(at(x, y, modifiers));
};
const drag = (
    editor: FieldEditor,
    modifiers: Parameters<typeof at>[2] = {},
) => {
    const [x, y] = STACK;
    editor.pointerDown(at(x, y, modifiers));
    editor.pointerMove(at(x + 20, y, modifiers));
    editor.pointerUp(at(x + 20, y, modifiers));
};

describe("a click where props overlap", () => {
    it("offers every prop there, top first, and leaves the selection be", () => {
        const { editor, state, setSelection } = setup({ selected: [1] });
        click(editor, ...STACK);
        expect(state.stacks.map((s) => s.ids)).toEqual([[4, 3, 2]]);
        expect(state.stacks[0].at.screen).toEqual({
            x: STACK[0] * ZOOM,
            y: STACK[1] * ZOOM,
        });
        expect(state.stacks[0].adds).toBe(false);
        expect(setSelection).not.toHaveBeenCalled();
    });

    it("offers nothing until the button is released", () => {
        const { editor, state } = setup();
        editor.pointerDown(at(...STACK));
        expect(state.stacks).toEqual([]);
    });

    it("selects the prop chosen, alone", () => {
        const { editor, state } = setup({ selected: [1] });
        click(editor, ...STACK);
        state.stacks[0].choose(2);
        expect(state.selected).toEqual([2]);
    });

    it("selects at once where there's only one prop", () => {
        const { editor, state } = setup();
        click(editor, 370, 100);
        expect(state.selected).toEqual([4]);
        expect(state.stacks).toEqual([]);
    });

    it("selects at once between two props that don't overlap", () => {
        const { editor, state, ports } = setup();
        // Near two, on neither
        ports.itemAt = (_point, _accept, reach) => (reach ? 3 : null);
        click(editor, 200, 100);
        expect(state.selected).toEqual([3]);
        expect(state.stacks).toEqual([]);
    });

    it("selects a marcher standing on the stack", () => {
        const { editor, state } = setup();
        click(editor, 311, 100);
        expect(state.selected).toEqual([5]);
        expect(state.stacks).toEqual([]);
    });

    it("offers the stack again when one of its props is selected", () => {
        const { editor, state } = setup({ selected: [2] });
        click(editor, ...STACK);
        expect(state.stacks.map((s) => s.ids)).toEqual([[4, 3, 2]]);
        expect(state.selected).toEqual([2]);
    });

    it("leaves out locked props and ones that can't be selected", () => {
        const { editor, state } = setup();
        state.locked = [3];
        click(editor, ...STACK);
        expect(state.stacks.map((s) => s.ids)).toEqual([[4, 2]]);
        state.locked = [];
        state.dimmed = [4];
        click(editor, ...STACK);
        expect(state.stacks[1].ids).toEqual([3, 2]);
    });

    it("selects at once when the others there are locked", () => {
        const { editor, state } = setup();
        state.locked = [3, 4];
        click(editor, ...STACK);
        expect(state.selected).toEqual([2]);
        expect(state.stacks).toEqual([]);
    });

    it("adds the prop chosen, or takes a selected one out, with Shift", () => {
        const { editor, state } = setup({ selected: [1, 4] });
        click(editor, ...STACK, { shift: true });
        expect(state.stacks[0].adds).toBe(true);
        state.stacks[0].choose(2);
        expect(state.selected).toEqual([1, 4, 2]);
        click(editor, ...STACK, { shift: true });
        state.stacks[1].choose(4);
        expect(state.selected).toEqual([1, 2]);
    });

    it("adds with the touch pill's Add, as Shift does", () => {
        const { editor, state } = setup({ selected: [1] });
        state.add = true;
        click(editor, ...STACK, { kind: "touch" });
        state.stacks[0].choose(3);
        expect(state.selected).toEqual([1, 3]);
    });

    it("selects the prop chosen alone with Ctrl or Cmd, as a plain click does", () => {
        for (const isMac of [false, true]) {
            const { editor, state } = setup({ selected: [1], isMac });
            click(editor, ...STACK, isMac ? { meta: true } : { ctrl: true });
            state.stacks[0].choose(3);
            expect(state.selected).toEqual([3]);
        }
    });

    it("selects what the app picks for the prop chosen (its whole placed shape)", () => {
        const { editor, state, ports } = setup();
        ports.pressSelection = (hit) => (hit === 3 ? [3, 1] : null);
        click(editor, ...STACK);
        state.stacks[0].choose(3);
        expect(state.selected).toEqual([3, 1]);
    });

    it("knows when what it offered isn't what's there any more", () => {
        const { editor, state } = setup({ selected: [1] });
        click(editor, ...STACK);
        const [stack] = state.stacks;
        expect(stack.isCurrent()).toBe(true);
        state.props = [2, 4];
        expect(stack.isCurrent()).toBe(false);
        // The one that went can't be chosen
        stack.choose(3);
        expect(state.selected).toEqual([1]);
    });

    it("selects the top prop at once while the show plays", () => {
        const { editor, state } = setup();
        editor.setPlaying(true);
        click(editor, ...STACK);
        expect(state.selected).toEqual([4]);
        expect(state.stacks).toEqual([]);
    });
});

describe("a drag from where props overlap", () => {
    it("moves the top prop, with nothing offered", () => {
        const { editor, state } = setup();
        drag(editor);
        expect(state.selected).toEqual([4]);
        expect(state.drops).toEqual([[{ id: 4, x: 350, y: 100 }]]);
        expect(state.stacks).toEqual([]);
    });

    it("moves the prop chosen underneath, and keeps it selected", () => {
        const { editor, state } = setup();
        click(editor, ...STACK);
        state.stacks[0].choose(2);
        drag(editor);
        expect(state.selected).toEqual([2]);
        expect(state.drops).toEqual([[{ id: 2, x: 320, y: 100 }]]);
        expect(state.stacks).toHaveLength(1);
    });

    it("moves the top prop when one underneath was selected another way", () => {
        const { editor, state } = setup({ selected: [2, 1] });
        drag(editor);
        expect(state.selected).toEqual([4]);
    });

    it("moves the top prop once the selection isn't the one chosen", () => {
        const { editor, state } = setup();
        click(editor, ...STACK);
        state.stacks[0].choose(2);
        state.selected = [1, 2];
        drag(editor);
        expect(state.selected).toEqual([4]);
    });

    it("forgets the prop chosen once something else is selected", () => {
        const { editor, state } = setup();
        click(editor, ...STACK);
        state.stacks[0].choose(2);
        for (const selected of [[1], [2]]) {
            state.selected = selected;
            editor.selectionChanged();
        }
        drag(editor);
        expect(state.selected).toEqual([4]);
    });

    it("moves the marcher pressed, not the prop chosen, when playback carries them off it", () => {
        const { editor, state } = setup();
        click(editor, ...STACK);
        state.stacks[0].choose(2);
        editor.setPlaying(true);
        editor.pointerDown(at(311, 100));
        state.places.set(5, { x: 600, y: 100 });
        editor.pointerMove(at(331, 100));
        expect(state.selected).toEqual([5]);
    });

    it("adds the top prop with Shift, though one underneath is selected", () => {
        const { editor, state } = setup({ selected: [2] });
        drag(editor, { shift: true });
        expect(state.selected).toEqual([2, 4]);
    });
});

describe("a right-click where props overlap", () => {
    const rightClick = (editor: FieldEditor) => {
        editor.pointerDown(at(...STACK, { button: 2 }));
        editor.pointerUp(at(...STACK, { button: 2 }));
    };

    it("acts on the prop chosen underneath", () => {
        const { editor, state, ports } = setup();
        ports.openMenu = vi.fn();
        click(editor, ...STACK);
        state.stacks[0].choose(2);
        rightClick(editor);
        expect(ports.openMenu).toHaveBeenCalledWith(expect.anything(), 2);
        expect(state.selected).toEqual([2]);
    });

    it("acts on the top prop when none was chosen", () => {
        const { editor, state, ports } = setup();
        ports.openMenu = vi.fn();
        rightClick(editor);
        expect(ports.openMenu).toHaveBeenCalledWith(expect.anything(), 4);
        expect(state.selected).toEqual([4]);
    });
});
