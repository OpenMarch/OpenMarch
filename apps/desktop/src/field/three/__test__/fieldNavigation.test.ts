import { beforeEach, describe, expect, it } from "vitest";
import {
    enterFieldEditView,
    fitAfterResize,
    glideTo,
    isGliding,
    leaveFieldEditView,
    resetView,
    setView,
} from "../fieldNavigation";
import { setLayoutResizing } from "@/global/layoutResize";
import { fieldEditMode } from "@/field/editMode/fieldEditModeStore";
import { useFieldViewStore } from "../fieldView";

/** The floating editor's glide to keep a shape in view (#441) */

const START = { width: 1000, height: 600, zoom: 2, panX: 0, panY: 0 };

beforeEach(() => {
    useFieldViewStore.setState({
        ...START,
        baseZoom: 2,
        field: { width: 400, height: 200 },
    });
});

const frame = () => new Promise((r) => requestAnimationFrame(r));

async function settle(id: number | null) {
    for (let i = 0; i < 200 && isGliding(id); i++) await frame();
}

describe("glideTo", () => {
    it("glides to the view asked for", async () => {
        const id = glideTo({ ...START, zoom: 1, panX: 40, panY: -30 });
        expect(isGliding(id)).toBe(true);
        await settle(id);
        expect(isGliding(id)).toBe(false);
        const view = useFieldViewStore.getState();
        expect(view.zoom).toBeCloseTo(1);
        expect(view.panX).toBeCloseTo(40);
        expect(view.panY).toBeCloseTo(-30);
    });

    it("keeps the pane's size when it's resized along the way (review)", async () => {
        const id = glideTo({ ...START, panX: 80 });
        await frame();
        await frame();
        // A splitter or window resize while it glides
        useFieldViewStore.setState({ width: 700, height: 450 });
        await frame();
        await frame();
        expect(useFieldViewStore.getState().width).toBe(700);
        expect(useFieldViewStore.getState().height).toBe(450);
        await settle(id);
        const view = useFieldViewStore.getState();
        expect(view.width).toBe(700);
        expect(view.height).toBe(450);
        expect(view.zoom).toBeCloseTo(2);
        expect(view.panX).toBeCloseTo(80);
    });
});

/** The Edit field mode holds the field still, fitted inside its rulers (#824, owner feedback) */
describe("the Edit field mode's view", () => {
    const settleAll = async () => {
        for (let i = 0; i < 200; i++) await frame();
    };

    it("fits the field inside the rulers, ignores navigation, and goes back on Done", async () => {
        fieldEditMode.enter();
        enterFieldEditView();
        await settleAll();
        const fitted = useFieldViewStore.getState();
        expect(fitted.panX).toBeGreaterThanOrEqual(22);
        expect(fitted.panY).toBeGreaterThanOrEqual(22);
        expect(fitted.panX + 400 * fitted.zoom).toBeLessThanOrEqual(1000);
        expect(fitted.panY + 200 * fitted.zoom).toBeLessThanOrEqual(600);

        // Wheel, drags, pinches and app actions all go through here: none moves the view
        setView({ ...START, zoom: 5, panX: -300, panY: -100 });
        const held = useFieldViewStore.getState();
        expect(held.zoom).toBe(fitted.zoom);
        expect(held.panX).toBe(fitted.panX);

        fieldEditMode.exit();
        leaveFieldEditView();
        await settleAll();
        const back = useFieldViewStore.getState();
        expect(back.zoom).toBeCloseTo(START.zoom);
        expect(back.panX).toBeCloseTo(START.panX);
        expect(back.panY).toBeCloseTo(START.panY);
    });

    it("reads 100% at the view from before when the panel closes (sims: it read 146%)", async () => {
        fieldEditMode.enter();
        enterFieldEditView();
        await settleAll();
        // The pane is narrowed by the panel while it's open
        useFieldViewStore.setState({ width: 700 });
        fieldEditMode.exit();
        leaveFieldEditView();
        await settleAll();
        const back = useFieldViewStore.getState();
        expect(back.baseZoom).toBe(2);
        expect(back.zoom / back.baseZoom).toBeCloseTo(1);
    });
});

describe("a pane whose height the app changed by itself (UI-43)", () => {
    const view = () => {
        const { zoom, panX, panY } = useFieldViewStore.getState();
        return { zoom, panX, panY };
    };
    /** The timeline grew by `by` px: the field's pane is that much shorter */
    const shrink = (by: number) => {
        const { height } = useFieldViewStore.getState();
        useFieldViewStore.setState({ height: height - by });
        fitAfterResize(true);
    };

    // A field the pane's height limits, as the wide field is in a window
    beforeEach(() => {
        useFieldViewStore.setState({ field: { width: 400, height: 300 } });
    });

    it("fits a field still at its fit to the new height", () => {
        resetView();
        const before = view();
        shrink(60);
        const after = view();
        // The whole field again, smaller: not the same zoom with its bottom under the timeline
        expect(after.zoom).toBeLessThan(before.zoom);
        const { height, field } = useFieldViewStore.getState();
        expect(field.height * after.zoom).toBeLessThanOrEqual(height);
        // And back when the row goes
        shrink(-60);
        expect(view()).toEqual(before);
    });

    it("leaves a view the person moved or zoomed alone", () => {
        resetView();
        setView({ ...START, zoom: 3, panX: 40, panY: 10 });
        const before = view();
        shrink(60);
        expect(view()).toEqual(before);
    });

    it("keeps the zoom and the place while the person resizes the panes themselves (UI-19)", () => {
        resetView();
        const before = view();
        setLayoutResizing(true);
        shrink(60);
        expect(view()).toEqual(before);
        setLayoutResizing(false);
        // The size it is let go at is still theirs
        shrink(10);
        expect(view()).toEqual(before);
    });

    it("keeps them when the pane's width changed too, as a window's resize does", () => {
        resetView();
        const before = view();
        const { width, height } = useFieldViewStore.getState();
        useFieldViewStore.setState({ width: width - 100, height: height - 60 });
        fitAfterResize(true);
        expect(view()).toEqual(before);
    });
});
