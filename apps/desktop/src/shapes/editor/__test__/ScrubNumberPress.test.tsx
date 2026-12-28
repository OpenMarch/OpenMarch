import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { lineTool } from "../../line/lineTool";
import type { LineParams } from "../../line/lineGeometry";
import { setShapeField } from "../../field/shapeField";
import { shapeContextFor } from "../../field/shapeFieldContext";
import {
    closeShapeTool,
    openShapeTool,
    useShapeToolStore,
} from "../../tool/shapeToolStore";
import { toolEnvFor } from "../../tool/toolEnv";
import { openTool, pointerMove, press, release } from "../../tool/toolMachine";
import { ShapeEditor } from "../ShapeEditorBar";
import { registerActionHandler } from "@/shortcuts/registry";
import { useInputModeStore } from "@/stores/InputModeStore";
import { stubPointerCapture } from "./pointerEvents";

/**
 * A number typed in the floating editor is applied by any press on an editor button, as Enter
 * would (#878): Place is pressed without taking focus, so the box never blurs, and used to place
 * the old value.
 */

// What Place does with the shape: the interval it was pressed with
const placed = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock("../../tool/useShapeToolActions", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../tool/useShapeToolActions")
    >()),
    useApplyShape: () => async () => {
        const t = useShapeToolStore.getState().tool!;
        placed.calls.push((t.params as LineParams).spacing);
    },
}));

const fieldProperties =
    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const STEP = fieldProperties.pixelsPerStep;
const field = {
    fieldProperties: () => fieldProperties,
    zoom: () => 1,
    marchers: () => [],
    drawn: () => new Map(),
};
const marchers = Array.from({ length: 8 }, (_, i) => ({
    id: i + 1,
    at: { x: 300 + i * 7, y: 300 },
    drillRank: i,
}));
const spacing = () =>
    (useShapeToolStore.getState().tool!.params as LineParams).spacing;

let restorePointerCapture: () => void;
beforeEach(() => {
    placed.calls.length = 0;
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            unobserve() {}
            disconnect() {}
        },
    );
    restorePointerCapture = stubPointerCapture();
    setShapeField(field);
    const ctx = { ...field, fieldProperties };
    const env = toolEnvFor(ctx);
    let t = openTool(lineTool, marchers);
    t = press(t, { x: 30 * STEP, y: 20 * STEP }, env);
    t = pointerMove(t, { x: 44 * STEP, y: 20 * STEP }, env);
    t = release(t, shapeContextFor(ctx));
    openShapeTool(t, null, null);
    render(
        <QueryClientProvider client={new QueryClient()}>
            <ShapeEditor stepPx={STEP} />
        </QueryClientProvider>,
    );
});

afterEach(() => {
    cleanup();
    useInputModeStore.getState().setPreference("auto");
    closeShapeTool();
    setShapeField(null);
    restorePointerCapture();
    localStorage.clear();
    vi.unstubAllGlobals();
});

/** Opens the interval for typing and types over it, without Enter */
function typeInterval(text: string) {
    fireEvent.click(screen.getByTestId("shape-editor-interval"), {
        detail: 0,
    });
    const input = screen.getByTestId("shape-editor-interval-input");
    act(() => input.focus());
    fireEvent.change(input, { target: { value: text } });
    return input;
}

/** A press on a button of the editor as a finger or mouse makes it: down, up, click */
function pressButton(el: Element, pointerType: "touch" | "mouse") {
    fireEvent.pointerDown(el, { pointerType, button: 0 });
    fireEvent.pointerUp(el, { pointerType, button: 0 });
    fireEvent.click(el, { detail: 1 });
}

describe.each(["touch", "mouse"] as const)(
    "pressing Place with a typed interval, by %s",
    (pointerType) => {
        it("places the typed interval, with no Enter first", async () => {
            typeInterval("4");
            pressButton(screen.getByTestId("shape-editor-place"), pointerType);
            await vi.waitFor(() => expect(placed.calls).toHaveLength(1));
            expect(placed.calls[0]).toEqual({
                mode: "fit",
                groups: [{ interval: 4 * STEP }],
            });
            expect(screen.queryByTestId("shape-editor-interval-input")).toBe(
                null,
            );
        });

        it("keeps an invalid value in the box and doesn't place", () => {
            const before = spacing();
            typeInterval("abc");
            pressButton(screen.getByTestId("shape-editor-place"), pointerType);
            expect(placed.calls).toHaveLength(0);
            expect(spacing()).toEqual(before);
            expect(
                (
                    screen.getByTestId(
                        "shape-editor-interval-input",
                    ) as HTMLInputElement
                ).value,
            ).toBe("abc");
        });
    },
);

describe("a press on the editor beside the typed number", () => {
    it("on a label applies it, as Enter would", () => {
        const input = typeInterval("3");
        const label = screen.getByTestId("shape-tool-readout-text");
        fireEvent.pointerDown(label, { pointerType: "touch", button: 0 });
        expect(spacing()).toEqual({
            mode: "fit",
            groups: [{ interval: 3 * STEP }],
        });
        expect(input.isConnected).toBe(false);
    });
});

describe("a value that doesn't apply (owner review of #1704)", () => {
    it.each(["abc", "", "0", "-2"])(
        "marks the box invalid when %j refuses Place, saying why",
        (text) => {
            typeInterval(text);
            pressButton(screen.getByTestId("shape-editor-place"), "touch");
            expect(placed.calls).toHaveLength(0);
            const input = screen.getByTestId("shape-editor-interval-input");
            expect(input.getAttribute("aria-invalid")).toBe("true");
            const why = screen.getByRole("alert");
            expect(input.getAttribute("aria-describedby")).toBe(why.id);
            expect(why.textContent).not.toBe("");
        },
    );

    it("clears the mark once the box is typed in again", () => {
        const input = typeInterval("abc");
        pressButton(screen.getByTestId("shape-editor-place"), "touch");
        fireEvent.change(input, { target: { value: "ab" } });
        expect(input.getAttribute("aria-invalid")).toBe(null);
        expect(screen.queryByRole("alert")).toBe(null);
    });

    it.each(["abc", "", "0", "-2"])(
        "never blocks Discard on a tablet: %j is dropped and the shape goes",
        (text) => {
            act(() => {
                useInputModeStore.getState().setPreference("touch");
            });
            const discard = vi.fn();
            const unregister = registerActionHandler("shapeDiscard", {
                run: discard,
                isEnabled: () => true,
            });
            try {
                const before = spacing();
                typeInterval(text);
                pressButton(
                    screen.getByTestId("shape-editor-discard"),
                    "touch",
                );
                expect(discard).toHaveBeenCalledTimes(1);
                expect(spacing()).toEqual(before);
                expect(
                    screen.queryByTestId("shape-editor-interval-input"),
                ).toBe(null);
            } finally {
                unregister();
            }
        },
    );
});

describe("the rest of a refused press", () => {
    const refuse = () => {
        const before = spacing();
        const input = typeInterval("abc");
        return { before, input };
    };
    /** Refused presses are blocked on the way up, so check a click gets through to `el` */
    const clickReaches = (el: Element) => {
        const heard = vi.fn();
        el.addEventListener("click", heard);
        fireEvent.click(el, { detail: 1 });
        el.removeEventListener("click", heard);
        return heard.mock.calls.length === 1;
    };

    it("doesn't drag the number it lands on", () => {
        refuse();
        const params = () => useShapeToolStore.getState().tool!.params;
        const before = params();
        // Any other number of the bar: the turn or an offset
        const other = [
            ...document.querySelectorAll<HTMLElement>(
                "[data-shape-editor] button[data-scrub-number]",
            ),
        ];
        expect(other.length).toBeGreaterThan(0);
        for (const number of other) {
            fireEvent.pointerDown(number, {
                button: 0,
                clientX: 100,
                clientY: 100,
            });
            fireEvent.pointerMove(number, { clientX: 160, clientY: 160 });
            expect(number.className).not.toContain("bg-accent");
            fireEvent.pointerUp(number, { clientX: 160, clientY: 160 });
            fireEvent.click(number, { detail: 1 });
        }
        expect(params()).toEqual(before);
        expect(
            screen
                .getByTestId("shape-editor-interval-input")
                .getAttribute("aria-invalid"),
        ).toBe("true");
    });

    it("blocks no later click once the press is cancelled", () => {
        refuse();
        const place = screen.getByTestId("shape-editor-place");
        fireEvent.pointerDown(place, { pointerType: "touch", pointerId: 5 });
        fireEvent.pointerCancel(place, { pointerType: "touch", pointerId: 5 });
        expect(clickReaches(document.body)).toBe(true);
    });

    it("still blocks its click when another pointer is cancelled", () => {
        refuse();
        const place = screen.getByTestId("shape-editor-place");
        fireEvent.pointerDown(place, { pointerType: "touch", pointerId: 5 });
        fireEvent.pointerCancel(document.body, {
            pointerType: "touch",
            pointerId: 6,
        });
        expect(clickReaches(document.body)).toBe(false);
    });

    it("blocks no later click when the release made none (it slid off the button)", () => {
        vi.useFakeTimers();
        try {
            refuse();
            const place = screen.getByTestId("shape-editor-place");
            fireEvent.pointerDown(place, { pointerId: 5 });
            fireEvent.pointerUp(document.body, { pointerId: 5 });
            vi.advanceTimersByTime(1000);
            expect(clickReaches(document.body)).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it("blocks no click after a right-button press, which makes none", () => {
        refuse();
        fireEvent.pointerDown(screen.getByTestId("shape-editor-place"), {
            button: 2,
        });
        expect(clickReaches(document.body)).toBe(true);
    });
});

describe.each(["touch", "mouse"] as const)(
    "a number typed in the group menu, by %s",
    (pointerType) => {
        const openGroups = () => {
            const interval = typeInterval("2*3+4*2");
            fireEvent.keyDown(interval, { key: "Enter" });
            fireEvent.click(screen.getByTestId("shape-groups-menu"));
        };
        const typeGroup = (text: string) => {
            fireEvent.click(screen.getByTestId("shape-group-0-interval"), {
                detail: 0,
            });
            const input = screen.getByTestId("shape-group-0-interval-input");
            act(() => input.focus());
            fireEvent.change(input, { target: { value: text } });
            return input;
        };
        const firstInterval = () => {
            const s = spacing() as { groups: { interval: number }[] };
            return s.groups[0]!.interval / STEP;
        };

        it("is applied by Place in the editor", async () => {
            openGroups();
            typeGroup("4");
            pressButton(screen.getByTestId("shape-editor-place"), pointerType);
            await vi.waitFor(() => expect(placed.calls).toHaveLength(1));
            expect(firstInterval()).toBe(4);
        });

        it("is refused by Place and stays in the box, marked", () => {
            openGroups();
            const input = typeGroup("abc");
            pressButton(screen.getByTestId("shape-editor-place"), pointerType);
            expect(placed.calls).toHaveLength(0);
            expect(input.isConnected).toBe(true);
            expect(input.getAttribute("aria-invalid")).toBe("true");
            expect(firstInterval()).toBe(3);
        });

        it("is applied by another button of the menu", () => {
            openGroups();
            typeGroup("4");
            pressButton(screen.getByTestId("shape-group-add"), pointerType);
            expect(firstInterval()).toBe(4);
            const s = spacing() as { groups: unknown[] };
            expect(s.groups).toHaveLength(3);
        });
    },
);

describe("a number typed in the Rows menu", () => {
    it("is applied by Place in the editor", async () => {
        const params = () =>
            JSON.stringify(useShapeToolStore.getState().tool!.params);
        fireEvent.click(screen.getByTestId("shape-rows"));
        fireEvent.click(screen.getAllByTestId(/^shape-rows-add/)[0]!);
        const before = params();
        const number = [
            ...screen
                .getByTestId("shape-rows-content")
                .querySelectorAll<HTMLElement>("button[data-scrub-number]"),
        ].at(-1)!;
        const { testid } = number.dataset;
        fireEvent.click(number, { detail: 0 });
        const input = screen.getByTestId(`${testid}-input`);
        act(() => input.focus());
        fireEvent.change(input, { target: { value: "3" } });
        pressButton(screen.getByTestId("shape-editor-place"), "touch");
        await vi.waitFor(() => expect(placed.calls).toHaveLength(1));
        expect(params()).not.toBe(before);
    });
});
