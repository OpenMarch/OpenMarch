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
