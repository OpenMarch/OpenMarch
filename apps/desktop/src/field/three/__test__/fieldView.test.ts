import { beforeEach, describe, expect, it } from "vitest";
import { centerAtBase } from "@/field/editor/view";
import {
    cameraBounds,
    elementToField,
    fieldPointerAt,
    fieldToElement,
    useFieldViewStore,
} from "../fieldView";

const field = { width: 1600, height: 850 };

describe("cameraBounds", () => {
    it("puts the element's corners where fieldToElement puts field points", () => {
        const view = centerAtBase(1000, 600, field);
        const { left, right, top, bottom } = cameraBounds(view);
        expect(fieldToElement(view, left, top)).toEqual({ x: 0, y: 0 });
        const corner = fieldToElement(view, right, bottom);
        expect(corner.x).toBeCloseTo(1000);
        expect(corner.y).toBeCloseTo(600);
        // Field y grows down the screen
        expect(top).toBeLessThan(bottom);
    });
});

describe("elementToField", () => {
    it("undoes fieldToElement", () => {
        const view = centerAtBase(1200, 700, field);
        const at = fieldToElement(view, 321.5, 87);
        const back = elementToField(view, at.x, at.y);
        expect(back.x).toBeCloseTo(321.5);
        expect(back.y).toBeCloseTo(87);
    });
});

describe("fieldPointerAt: a held move's merged positions (#1430)", () => {
    const element = {
        getBoundingClientRect: () => ({ left: 10, top: 20 }),
    } as unknown as Element;
    const at = (clientX: number, clientY: number) =>
        ({ clientX, clientY }) as PointerEvent;
    const move = (extra: Partial<PointerEvent>) => ({
        type: "pointermove",
        clientX: 50,
        clientY: 60,
        button: -1,
        buttons: 1,
        pointerType: "pen",
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        ...extra,
    });

    beforeEach(() => {
        useFieldViewStore.setState({ zoom: 2, panX: 0, panY: 0 });
    });

    it("a held move carries every merged position, in field units, oldest first", () => {
        const pointer = fieldPointerAt(
            element,
            move({
                getCoalescedEvents: () => [at(30, 40), at(40, 50), at(50, 60)],
            }),
        );
        expect(pointer.samples).toEqual([
            { x: 10, y: 10 },
            { x: 15, y: 15 },
            { x: 20, y: 20 },
        ]);
        expect(pointer.field).toEqual({ x: 20, y: 20 });
    });

    it("no merged positions without getCoalescedEvents, a button held, or more than one", () => {
        expect(fieldPointerAt(element, move({})).samples).toBeUndefined();
        const merged = { getCoalescedEvents: () => [at(30, 40), at(50, 60)] };
        expect(
            fieldPointerAt(element, move({ ...merged, buttons: 0 })).samples,
        ).toBeUndefined();
        expect(
            fieldPointerAt(element, move({ ...merged, type: "pointerdown" }))
                .samples,
        ).toBeUndefined();
        expect(
            fieldPointerAt(
                element,
                move({ getCoalescedEvents: () => [at(50, 60)] }),
            ).samples,
        ).toBeUndefined();
    });
});
