import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    attachFieldNavigation,
    enterFieldEditView,
    fitAfterResize,
    glideTo,
    glideToFit,
    isGliding,
    leaveFieldEditView,
    refitOpeningView,
    resetView,
    setView,
    setViewTurn,
    threeZoomControls,
} from "../fieldNavigation";
import { fieldEditMode } from "@/field/editMode/fieldEditModeStore";
import { useTempoModeStore } from "@/tempo/tempoModeStore";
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

describe("the view as a show opens", () => {
    it("fits again as more of the show is known", () => {
        resetView();
        const first = useFieldViewStore.getState().zoom;
        useFieldViewStore.setState({ width: 500 });
        refitOpeningView();
        const { zoom, baseZoom } = useFieldViewStore.getState();
        expect(zoom).toBeLessThan(first);
        expect(baseZoom).toBe(zoom);
    });

    it("keeps a view the person has already moved, and 100% as the new fit", () => {
        resetView();
        const first = useFieldViewStore.getState();
        setView({ ...first, zoom: first.zoom * 1.5, panX: 12, panY: 34 });
        const moved = useFieldViewStore.getState();
        useFieldViewStore.setState({ width: 500 });
        refitOpeningView();
        const kept = useFieldViewStore.getState();
        expect(kept).toMatchObject({
            zoom: moved.zoom,
            panX: moved.panX,
            panY: moved.panY,
        });
        expect(kept.baseZoom).toBeLessThan(first.baseZoom);
    });
});

describe("a show opened in tempo mode, whose field has a smaller pane", () => {
    const zoom = () => useFieldViewStore.getState().zoom;
    let whole = 0;
    beforeEach(() => {
        vi.useFakeTimers();
        resetView();
        whole = zoom();
        useTempoModeStore.setState({ on: true });
        useFieldViewStore.setState({ width: 500 });
        refitOpeningView();
        expect(zoom()).toBeLessThan(whole);
    });
    afterEach(() => {
        useTempoModeStore.setState({ on: false });
        vi.advanceTimersByTime(1000);
        vi.useRealTimers();
    });
    const paneIs = (width: number) => {
        useFieldViewStore.setState({ width });
        fitAfterResize(true);
    };

    it("fits the pane it gets as tempo mode is left, however late", () => {
        vi.advanceTimersByTime(60_000);
        useTempoModeStore.setState({ on: false });
        paneIs(800);
        paneIs(1000);
        expect(zoom()).toBe(whole);
        // Then a resize keeps the zoom again
        vi.advanceTimersByTime(1000);
        paneIs(500);
        expect(zoom()).toBe(whole);
        useTempoModeStore.setState({ on: true });
        useTempoModeStore.setState({ on: false });
        paneIs(600);
        expect(zoom()).toBe(whole);
    });

    it("fits it also when a slow machine takes long to draw the timeline without it", () => {
        const frames: FrameRequestCallback[] = [];
        const frame = vi
            .spyOn(window, "requestAnimationFrame")
            .mockImplementation((draw) => frames.push(draw));
        useTempoModeStore.setState({ on: false });
        // The timers that are due come before the next frame, in which the pane is measured
        vi.advanceTimersByTime(1000);
        frames.splice(0).forEach((draw) => draw(0));
        frame.mockRestore();
        paneIs(1000);
        expect(zoom()).toBe(whole);
    });

    it("keeps the zoom at a resize while it's on", () => {
        const fitted = zoom();
        paneIs(450);
        expect(zoom()).toBe(fitted);
    });

    it.each([
        [
            "moved",
            () => setView({ ...useFieldViewStore.getState(), zoom: 1.7 }),
        ],
        ["fitted by the person", glideToFit],
    ])("keeps a view %s in it", (_name, act) => {
        act();
        vi.advanceTimersByTime(5000);
        const kept = zoom();
        useTempoModeStore.setState({ on: false });
        paneIs(1000);
        expect(zoom()).toBe(kept);
    });
});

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

/** Another field template, or its undo: the field changes size under a settled view (#1266) */
describe("a field of another size", () => {
    const view = () => useFieldViewStore.getState();
    /** The whole of the field shown, inside the pane, and read as 100% */
    const expectFitted = () => {
        const { zoom, baseZoom, panX, panY, field, width, height } = view();
        expect(zoom).toBeCloseTo(baseZoom);
        expect(panX).toBeGreaterThanOrEqual(0);
        expect(panY).toBeGreaterThanOrEqual(0);
        expect(panX + field.width * zoom).toBeLessThanOrEqual(width);
        expect(panY + field.height * zoom).toBeLessThanOrEqual(height);
    };

    it("is fitted again and is 100%", () => {
        useFieldViewStore.setState({ field: { width: 800, height: 400 } });
        fitAfterResize(true, true);
        expectFitted();
        expect(view().zoom).toBeLessThan(START.zoom);
    });

    it("is fitted again after the user has zoomed in on the old one", () => {
        setView({ ...START, zoom: 5, panX: -300, panY: -100 });
        useFieldViewStore.setState({ field: { width: 800, height: 400 } });
        fitAfterResize(true, true);
        expectFitted();
    });

    it("is where a glide to the fit under way lands", async () => {
        glideToFit();
        await frame();
        useFieldViewStore.setState({ field: { width: 800, height: 400 } });
        fitAfterResize(true, true);
        for (let i = 0; i < 100; i++) await frame();
        expectFitted();
    });

    it("isn't what a resized pane is: that keeps the zoom, the place and the percentage", () => {
        setView({ ...START, zoom: 3, panX: -40, panY: -20 });
        const before = view();
        useFieldViewStore.setState({ width: 700, height: 450 });
        fitAfterResize(true);
        expect(view()).toMatchObject({
            zoom: before.zoom,
            panX: before.panX,
            panY: before.panY,
            baseZoom: before.baseZoom,
        });
        expect(threeZoomControls.getZoom()).toBe(before.zoom);
    });
});

// The floating shape editor keeps a press for itself (#878), but the wheel, a trackpad, pan drags
// and a press that stops a glide still reach the field over it with a mouse (owner review of #1704)
describe("over the floating shape editor", () => {
    const settings = () => ({
        trackpadMode: false,
        zoomSensitivity: 1,
        trackpadPanSensitivity: 1,
    });

    function mount() {
        const surface = document.createElement("div");
        const field = document.createElement("canvas");
        const editor = document.createElement("div");
        editor.setAttribute("data-shape-editor", "");
        const label = document.createElement("span");
        editor.append(label);
        surface.append(field, editor);
        document.body.append(surface);
        const detach = attachFieldNavigation(surface, () => field, settings);
        return {
            label,
            done: () => {
                detach();
                surface.remove();
            },
        };
    }

    const mouse = (type: string, init: { x: number; button: number }) => {
        const event = new MouseEvent(type, {
            clientX: init.x,
            clientY: 100,
            button: init.button,
            buttons: type === "pointerup" ? 0 : 1 << init.button,
            bubbles: true,
            cancelable: true,
        });
        Object.assign(event, { pointerId: 1, pointerType: "mouse" });
        return event;
    };

    it("zooms with the wheel", () => {
        const m = mount();
        m.label.dispatchEvent(
            new WheelEvent("wheel", {
                deltaY: -100,
                clientX: 100,
                clientY: 100,
                bubbles: true,
                cancelable: true,
            }),
        );
        expect(useFieldViewStore.getState().zoom).toBeGreaterThan(START.zoom);
        m.done();
    });

    it("zooms with a trackpad pinch", () => {
        const m = mount();
        m.label.dispatchEvent(
            new WheelEvent("wheel", {
                deltaY: -20,
                ctrlKey: true,
                clientX: 100,
                clientY: 100,
                bubbles: true,
                cancelable: true,
            }),
        );
        expect(useFieldViewStore.getState().zoom).toBeGreaterThan(START.zoom);
        m.done();
    });

    it.each([
        ["right", 2],
        ["middle", 1],
    ])("pans with a %s-drag", (_name, button) => {
        const m = mount();
        const before = useFieldViewStore.getState().panX;
        m.label.dispatchEvent(mouse("pointerdown", { x: 100, button }));
        m.label.dispatchEvent(mouse("pointermove", { x: 160, button }));
        m.label.dispatchEvent(mouse("pointerup", { x: 160, button }));
        expect(useFieldViewStore.getState().panX).not.toBe(before);
        m.done();
    });

    it("stops a glide with a press", () => {
        const m = mount();
        const id = glideTo({ ...START, panX: 80 });
        expect(isGliding(id)).toBe(true);
        m.label.dispatchEvent(mouse("pointerdown", { x: 100, button: 0 }));
        expect(isGliding(id)).toBe(false);
        m.done();
    });
});

describe("glideTo during a turn (#443 review)", () => {
    it("glides from where the turn lands, not from part of the way round", async () => {
        setViewTurn(1, { animate: true });
        await frame();
        await frame();
        await frame();
        const midway = { ...useFieldViewStore.getState() };
        expect(midway.angle).toBeGreaterThan(0);
        expect(midway.angle).toBeLessThan(Math.PI / 2);
        const id = glideTo({ ...START, zoom: 1, panX: 40, panY: -30 });
        // The turn landed at once, before the glide began
        const landed = { ...useFieldViewStore.getState() };
        expect(landed.angle).toBeCloseTo(Math.PI / 2);
        await frame();
        const first = useFieldViewStore.getState();
        const off = (a: typeof first, b: typeof first) =>
            Math.hypot(
                a.panX - b.panX,
                a.panY - b.panY,
                (a.zoom - b.zoom) * 100,
            );
        expect(off(first, landed)).toBeLessThan(off(first, midway));
        await settle(id);
        setViewTurn(0);
    });
});
