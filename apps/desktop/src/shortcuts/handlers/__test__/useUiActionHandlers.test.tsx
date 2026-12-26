import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import type { FieldEditor } from "@/field/editor/fieldEditor";
import { setActiveFieldEditor } from "@/field/editor/activeFieldEditor";
import { useFieldEditModeStore } from "@/field/editMode/fieldEditModeStore";
import { actionDisabledReason, isActionEnabled } from "../../registry";
import { useUiActionHandlers } from "../useUiActionHandlers";

/** Runs `change` in act: synchronous, so nothing is left to await */
const sync = (change: () => void) => {
    void act(change);
};
const showField = () =>
    sync(() => setActiveFieldEditor({} as unknown as FieldEditor));
const hideField = () => sync(() => setActiveFieldEditor(null));
const setEditingField = (active: boolean) =>
    sync(() => useFieldEditModeStore.setState({ active }));

afterEach(() => {
    cleanup();
    setActiveFieldEditor(null);
    useFieldEditModeStore.setState({ active: false });
});

// #443 review item 3: Zoom to selection is greyed out, with why, where it can't move the view
describe("Zoom to selection's handler (#443)", () => {
    it("runs with the 2D field on screen", () => {
        showField();
        renderHook(() => useUiActionHandlers());
        expect(isActionEnabled("fieldZoomToSelection")).toBe(true);
        expect(actionDisabledReason("fieldZoomToSelection")).toBeUndefined();
    });

    it("is disabled, with its reason, once the Edit field mode starts", () => {
        showField();
        renderHook(() => useUiActionHandlers());
        setEditingField(true);
        expect(isActionEnabled("fieldZoomToSelection")).toBe(false);
        expect(actionDisabledReason("fieldZoomToSelection")).toBe(
            tolgee.t("actions.navigation.zoomToSelectionEditFieldReason"),
        );
        setEditingField(false);
        expect(isActionEnabled("fieldZoomToSelection")).toBe(true);
    });

    it("is disabled, with its reason, once the 2D field leaves the screen", () => {
        showField();
        renderHook(() => useUiActionHandlers());
        expect(isActionEnabled("fieldZoomToSelection")).toBe(true);
        hideField();
        expect(isActionEnabled("fieldZoomToSelection")).toBe(false);
        expect(actionDisabledReason("fieldZoomToSelection")).toBe(
            tolgee.t("actions.navigation.zoomToSelectionNoFieldReason"),
        );
        showField();
        expect(isActionEnabled("fieldZoomToSelection")).toBe(true);
    });
});
