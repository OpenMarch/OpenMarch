import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import tolgee from "@/global/singletons/Tolgee";
import type { ActionId } from "@/shortcuts/definitions";
import {
    actionDisabledReason,
    isActionEnabled,
    runAction,
} from "@/shortcuts/registry";
import { defaultSettings, useUiSettingsStore } from "@/stores/UiSettingsStore";
import { setShapeField } from "../field/shapeField";
import { shapeContextFor } from "../field/shapeFieldContext";
import { useBoxSelectionStore } from "../placed/boxSelectionStore";
import { useKeyboardSplitStore } from "../placed/liveBoxMode";
import { PlacedBoxKeys } from "../placed/PlacedBoxKeys";
import type { PlacedBox } from "../placed/placedBox";
import { ShapeToolKeys } from "../tool/ShapeToolKeys";
import {
    closeShapeTool,
    openShapeTool,
    useShapeToolStore,
} from "../tool/shapeToolStore";
import { toolEnvFor } from "../tool/toolEnv";
import { openTool, pointerMove, press, release } from "../tool/toolMachine";
import type { XY } from "../types";
import { rowTool, type RowParams } from "./fakeRowKind";

/**
 * Lock X and Lock Y stop the arrow keys on a selected placed shape and on the open shape tool's
 * shape, as they stop them on loose marchers (`nudgeLocks.test.tsx`).
 */

const commitBox = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../placed/commitBox", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    commitBox,
}));

const fieldProperties =
    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const STEP = fieldProperties.pixelsPerStep;
/** Off the half-step grid both ways, so a snapping nudge would also shift the other axis */
const FROM: XY = { x: 30 * STEP + 1, y: 20 * STEP + 1 };
const field = {
    fieldProperties,
    zoom: () => 1,
    marchers: () => [],
    drawn: () => new Map(),
};

const LEFT_RIGHT: ActionId[] = [
    "moveSelectedMarchersLeft",
    "moveSelectedMarchersRight",
    "moveSelectedMarchersRightFine",
    "moveSelectedMarchersLeftCoarse",
];
const UP_DOWN: ActionId[] = [
    "moveSelectedMarchersUp",
    "moveSelectedMarchersDown",
];

const lock = (axis: "lockX" | "lockY") =>
    act(() => {
        useUiSettingsStore.setState({
            uiSettings: { ...defaultSettings, [axis]: true },
        });
    });

function wrapper({ children }: { children: ReactNode }) {
    return (
        <QueryClientProvider client={new QueryClient()}>
            {children}
        </QueryClientProvider>
    );
}

/** A row selected whole on the field; where the last save put its center */
function selectPlacedRow() {
    const params: RowParams = { center: FROM, gap: 2 * STEP, rotation: 0 };
    useBoxSelectionStore.setState({
        selected: { kind: rowTool, params, spots: 5 } as unknown as PlacedBox,
    });
    renderHook(() => PlacedBoxKeys(), { wrapper });
    return () =>
        (commitBox.mock.lastCall as unknown as [unknown, RowParams])?.[1]
            .center ?? FROM;
}

/** A row drawn with the shape tool, not placed yet; where its center is */
function drawRow() {
    const env = toolEnvFor(field);
    const marchers = Array.from({ length: 5 }, (_, i) => ({
        id: i + 1,
        at: { x: 300 + i * 7, y: 300 },
        drillRank: i,
    }));
    let t = press(openTool(rowTool, marchers), FROM, env);
    t = pointerMove(t, { x: FROM.x + 8 * STEP, y: FROM.y }, env);
    openShapeTool(release(t, shapeContextFor(field)), null, null);
    renderHook(() => ShapeToolKeys(), { wrapper });
    return () =>
        (useShapeToolStore.getState().tool!.params as RowParams).center;
}

beforeEach(async () => {
    await tolgee.run();
    setShapeField({ ...field, fieldProperties: () => fieldProperties });
    useUiSettingsStore.setState({ uiSettings: { ...defaultSettings } });
});

afterEach(() => {
    cleanup();
    closeShapeTool();
    setShapeField(null);
    useBoxSelectionStore.setState({ selected: null });
    useKeyboardSplitStore.setState({ active: false });
    useUiSettingsStore.setState({ uiSettings: { ...defaultSettings } });
    commitBox.mockClear();
});

describe.each([
    ["a selected placed shape", selectPlacedRow],
    ["the open shape tool's shape", drawRow],
])("the arrow keys on %s", (_name, open) => {
    it.each([
        ["lockX", LEFT_RIGHT, UP_DOWN, "actions.movement.lockedX"],
        ["lockY", UP_DOWN, LEFT_RIGHT, "actions.movement.lockedY"],
    ] as const)(
        "%s stops its axis, saying why, and the other axis still moves",
        (axis, stopped, free, reason) => {
            const center = open();
            for (const id of [...stopped, ...free])
                expect(isActionEnabled(id)).toBe(true);
            lock(axis);
            const before = center();
            for (const id of stopped) {
                expect(isActionEnabled(id)).toBe(false);
                expect(actionDisabledReason(id)).toBe(tolgee.t(reason));
                act(() => void runAction(id));
            }
            expect(center()).toEqual(before);

            act(() => void runAction(free[0]!));
            const [moved, held] =
                axis === "lockX"
                    ? (["y", "x"] as const)
                    : (["x", "y"] as const);
            expect(center()[moved]).not.toBe(before[moved]);
            expect(center()[held]).toBe(before[held]);
        },
    );
});

it("the locks don't stop the arrows stepping through a placed shape's split marks", () => {
    selectPlacedRow();
    lock("lockX");
    act(() => useKeyboardSplitStore.setState({ active: true }));
    for (const id of [...LEFT_RIGHT, ...UP_DOWN])
        expect(isActionEnabled(id)).toBe(true);
});
