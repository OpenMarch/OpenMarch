import { act, cleanup, fireEvent, render } from "@testing-library/react";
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
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { useFieldViewStore } from "@/field/three/fieldView";
import { useInputModeStore } from "@/stores/InputModeStore";
import { fieldEditMode } from "../fieldEditModeStore";
import { lineKey, lineScreen, linesOn, toRef } from "../lines";
import { FieldEditOverlay } from "../FieldEditOverlay";

/**
 * Presses on the field's lines in the touch layout (#1393), where the lines are closer together
 * than their 44 px strips are wide: whichever strip is on top, the press goes to the nearest line,
 * and a mouse or pen between two lines draws a selection box.
 */

const apply = vi.hoisted(() =>
    vi.fn(async (..._args: unknown[]) => ({ diff: { ok: true } })),
);
vi.mock("../useApplyFieldEdits", async (original) => ({
    ...(await original<typeof import("../useApplyFieldEdits")>()),
    useApplyFieldEdits: () => apply,
}));

const college = FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const line = (steps: number) =>
    college.xCheckpoints.find((c) => c.stepsFromCenterFront === steps)!;
/** Yard lines 20 px apart */
const view = { zoom: 20 / (8 * college.pixelsPerStep), panX: 60, panY: 60 };
const at = (c: Parameters<typeof lineScreen>[2]) =>
    lineScreen(college, view, c);
const [front, hash] = linesOn(college, "y");
const open = (at(front!) + at(hash!)) / 2;

beforeAll(async () => {
    await tolgee.run();
});
beforeEach(() => {
    act(() => {
        useInputModeStore.getState().setPreference("touch");
        useFieldViewStore.setState({ ...view, width: 600, height: 400 });
        fieldEditMode.enter({ lines: true });
        fieldEditMode.setMirror(false);
    });
});
afterEach(() => {
    cleanup();
    act(() => {
        useInputModeStore.getState().setPreference("auto");
        fieldEditMode.exit();
        fieldEditMode.setMirror(true);
    });
    apply.mockClear();
});

/** jsdom's pointer events carry no pointerType, so give a mouse event one */
const pointer = (
    type: string,
    el: Element,
    pointerType: string,
    point: { x: number; y: number },
) => {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: point.x,
        clientY: point.y,
    });
    Object.defineProperties(event, {
        pointerType: { value: pointerType },
        pointerId: { value: 1 },
    });
    fireEvent(el, event);
};

const show = () => {
    const { container } = render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <FieldEditOverlay fp={college} />
        </TolgeeProvider>,
    );
    return (steps: number) =>
        container.querySelector(
            `[data-field-line="${lineKey(toRef(line(steps)))}"]`,
        )!;
};
const picked = () => fieldEditMode.get().selection;

describe("a press on lines whose strips cover each other", () => {
    it.each(["touch", "pen", "mouse"])(
        "a %s exactly on a line picks it, through its neighbor's strip",
        (kind) => {
            const strip = show();
            const point = { x: at(line(16)), y: open };
            pointer("pointerdown", strip(24), kind, point);
            pointer("pointerup", strip(24), kind, point);
            expect(picked()).toEqual([toRef(line(16))]);
        },
    );

    it.each(["pen", "mouse"])(
        "a %s drag from between two lines draws a box and moves nothing",
        (kind) => {
            const strip = show();
            const el = strip(24);
            pointer("pointerdown", el, kind, { x: at(line(16)) + 10, y: open });
            for (const x of [20, 40, 45])
                pointer("pointermove", el, kind, {
                    x: at(line(16)) + x,
                    y: open + 2,
                });
            pointer("pointerup", el, kind, { x: at(line(16)) + 45, y: open });
            expect(picked()).toEqual([toRef(line(24)), toRef(line(32))]);
            expect(apply).not.toHaveBeenCalled();
        },
    );

    it("a finger drag moves the nearest line", () => {
        const strip = show();
        const el = strip(24);
        const from = at(line(16));
        pointer("pointerdown", el, "touch", { x: from + 2, y: open });
        pointer("pointermove", el, "touch", { x: from - 10, y: open });
        pointer("pointerup", el, "touch", { x: from - 10, y: open });
        expect(apply).toHaveBeenCalledTimes(1);
        expect(apply.mock.calls[0]![0]).toMatchObject({
            edit: "moveCheckpoints",
            args: { ids: [toRef(line(16))], to: 12 },
        });
    });

    it("a mouse lights the line it would press, and none between two", () => {
        const strip = show();
        const el = strip(24);
        pointer("pointermove", el, "mouse", { x: at(line(16)) + 3, y: open });
        expect(fieldEditMode.get().hover).toEqual(toRef(line(16)));
        pointer("pointermove", el, "mouse", { x: at(line(16)) + 10, y: open });
        expect(fieldEditMode.get().hover).toBeNull();
    });

    it("a double-click between two lines opens neither's position", () => {
        const strip = show();
        const el = strip(24);
        const dbl = (x: number) => {
            pointer("pointerdown", el, "mouse", { x, y: open });
            pointer("pointerup", el, "mouse", { x, y: open });
            fireEvent.doubleClick(el, { clientX: x, clientY: open });
        };
        dbl(at(line(16)) + 10);
        expect(fieldEditMode.get().focusPosition).toBe(false);
        dbl(at(line(16)));
        expect(fieldEditMode.get()).toMatchObject({
            focusPosition: true,
            selection: [toRef(line(16))],
        });
    });
});
