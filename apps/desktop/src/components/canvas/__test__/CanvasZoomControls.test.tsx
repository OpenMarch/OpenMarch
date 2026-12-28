import { afterEach, beforeAll, describe, it, expect, vi } from "vitest";
import {
    render,
    screen,
    fireEvent,
    act,
    cleanup,
} from "@testing-library/react";
import {
    actionDisabledReason,
    hasActionHandler,
    isActionEnabled,
    notifyRefusedPress,
    runAction,
} from "@/shortcuts/registry";
import { REFUSED_PRESS_MS } from "@/shortcuts/ActionButton";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { TIP_DATA } from "@/components/ui/Tip";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import CanvasZoomControls, {
    type ZoomControlsCanvas,
} from "../CanvasZoomControls";

vi.stubGlobal(
    "ResizeObserver",
    class {
        observe() {}
        unobserve() {}
        disconnect() {}
    },
);

function fakeCanvas(initialZoom: number) {
    let zoom = initialZoom;
    return {
        width: 800,
        height: 600,
        getZoom: () => zoom,
        getBaseZoom: () => 1,
        zoomToPoint: vi.fn((_p: unknown, z: number) => {
            zoom = z;
        }),
        requestRenderAll: vi.fn(),
        setZoomExternally: (z: number) => {
            zoom = z;
        },
    };
}

const Providers = ({ children }: { children: React.ReactNode }) => (
    <TolgeeProvider tolgee={tolgee} fallback="Loading...">
        {children}
    </TolgeeProvider>
);

describe("CanvasZoomControls slider", () => {
    beforeAll(async () => {
        await tolgee.run();
    });

    it("zooms about the canvas centre and stays within the button range", () => {
        const canvas = fakeCanvas(1);
        render(
            <CanvasZoomControls
                canvas={canvas as unknown as ZoomControlsCanvas}
            />,
            { wrapper: Providers },
        );
        const thumb = screen.getByRole("slider");
        expect(thumb.getAttribute("aria-valuemin")).toBe(String(Math.log(0.2)));
        expect(thumb.getAttribute("aria-valuemax")).toBe(String(Math.log(25)));

        fireEvent.keyDown(thumb, { key: "End" });
        const [point, zoom] = canvas.zoomToPoint.mock.calls.at(-1)!;
        expect(point).toEqual({ x: 400, y: 300 });
        expect(zoom).toBeCloseTo(25);
        fireEvent.keyDown(thumb, { key: "Home" });
        expect(canvas.zoomToPoint.mock.calls.at(-1)?.[1]).toBeCloseTo(0.2);
    });

    it("follows zoom changes made elsewhere", async () => {
        vi.useFakeTimers();
        const canvas = fakeCanvas(1);
        render(
            <CanvasZoomControls
                canvas={canvas as unknown as ZoomControlsCanvas}
            />,
            { wrapper: Providers },
        );
        canvas.setZoomExternally(5);
        await act(async () => {
            vi.advanceTimersByTime(150);
        });
        expect(
            Number(screen.getByRole("slider").getAttribute("aria-valuenow")),
        ).toBeCloseTo(Math.log(5));
        vi.useRealTimers();
    });
});

describe("CanvasZoomControls commands (#1500)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => {
        cleanup();
        usePreviewModeStore.setState({ isPreview: false });
    });

    const show = (zoom: number) => {
        const canvas = fakeCanvas(zoom);
        const centerAtBaseZoom = vi.fn();
        render(
            <CanvasZoomControls
                canvas={
                    {
                        ...canvas,
                        fieldProperties: { width: 1000, height: 500 },
                        getWidth: () => 800,
                        getHeight: () => 600,
                        centerAtBaseZoom,
                    } as unknown as ZoomControlsCanvas
                }
            />,
            { wrapper: Providers },
        );
        return { canvas, centerAtBaseZoom };
    };

    it("the buttons are named for their commands", () => {
        show(1);
        expect(screen.getByRole("button", { name: "Zoom the field in" })).toBe(
            screen.getByTestId("field-zoom-in"),
        );
        expect(screen.getByRole("button", { name: "Zoom the field out" })).toBe(
            screen.getByTestId("field-zoom-out"),
        );
        expect(
            screen.getByRole("button", {
                name: "Zoom 100%, reset zoom and center",
            }),
        ).toBe(screen.getByTestId("field-zoom-reset"));
    });

    it("zoom in: the command does what the button does", () => {
        const { canvas } = show(1);
        fireEvent.click(screen.getByTestId("field-zoom-in"));
        expect(canvas.zoomToPoint).toHaveBeenLastCalledWith(
            { x: 400, y: 300 },
            1.2,
        );
        expect(runAction("fieldZoomIn")).toBe(true);
        expect(canvas.zoomToPoint).toHaveBeenCalledTimes(2);
        expect(canvas.zoomToPoint.mock.calls[1]![0]).toEqual({
            x: 400,
            y: 300,
        });
        expect(canvas.zoomToPoint.mock.calls[1]![1]).toBeCloseTo(1.44);
    });

    it("zoom out: the command does what the button does", () => {
        const { canvas } = show(1);
        fireEvent.click(screen.getByTestId("field-zoom-out"));
        expect(canvas.zoomToPoint.mock.calls[0]![1]).toBeCloseTo(1 / 1.2);
        expect(runAction("fieldZoomOut")).toBe(true);
        expect(canvas.zoomToPoint.mock.calls[1]![1]).toBeCloseTo(1 / 1.44);
    });

    it("reset: the command does what the button does", () => {
        const { centerAtBaseZoom } = show(3);
        fireEvent.click(screen.getByTestId("field-zoom-reset"));
        expect(centerAtBaseZoom).toHaveBeenCalledTimes(1);
        expect(runAction("fieldZoomReset")).toBe(true);
        expect(centerAtBaseZoom).toHaveBeenCalledTimes(2);
    });

    it("is off, with a reason, while its button is", () => {
        const { canvas } = show(25);
        expect(screen.getByTestId("field-zoom-in")).toHaveAttribute(
            "aria-disabled",
            "true",
        );
        expect(isActionEnabled("fieldZoomIn")).toBe(false);
        expect(actionDisabledReason("fieldZoomIn")).toBe(
            "The field is zoomed all the way in",
        );
        expect(runAction("fieldZoomIn")).toBe(false);
        expect(canvas.zoomToPoint).not.toHaveBeenCalled();
        expect(isActionEnabled("fieldZoomOut")).toBe(true);
        cleanup();

        show(0.2);
        expect(screen.getByTestId("field-zoom-out")).toHaveAttribute(
            "aria-disabled",
            "true",
        );
        expect(isActionEnabled("fieldZoomOut")).toBe(false);
        expect(actionDisabledReason("fieldZoomOut")).toBe(
            "The field is zoomed all the way out",
        );
        expect(isActionEnabled("fieldZoomIn")).toBe(true);
    });

    it("tooltips use the palette names, and the reason at a limit", () => {
        show(25);
        const zoomIn = screen.getByTestId("field-zoom-in");
        // A button with a reason stays hoverable, so the tooltip can say why
        expect(zoomIn.getAttribute(TIP_DATA.label)).toBe("Zoom the field in");
        expect(zoomIn.getAttribute(TIP_DATA.action)).toBe("fieldZoomIn");
        expect(zoomIn.getAttribute(TIP_DATA.hint)).toBe(
            "The field is zoomed all the way in",
        );
        const out = screen.getByTestId("field-zoom-out");
        expect(out.getAttribute(TIP_DATA.label)).toBe("Zoom the field out");
        expect(out.hasAttribute(TIP_DATA.hint)).toBe(false);
        expect(
            screen.getByTestId("field-zoom-reset").getAttribute(TIP_DATA.label),
        ).toBe("Reset field zoom and center");
    });

    it("a refused key at the zoom limit lights the button up", () => {
        vi.useFakeTimers();
        try {
            show(25);
            const zoomIn = screen.getByTestId("field-zoom-in");
            act(() => {
                notifyRefusedPress("fieldZoomIn");
            });
            expect(zoomIn.className).toContain("ring-2");
            act(() => {
                vi.advanceTimersByTime(REFUSED_PRESS_MS);
            });
            expect(zoomIn.className).not.toContain("ring-2");
        } finally {
            vi.useRealTimers();
        }
    });

    it("still zooms in Preview, where the zoom box stays", () => {
        const { canvas } = show(1);
        usePreviewModeStore.setState({ isPreview: true });
        fireEvent.click(screen.getByTestId("field-zoom-in"));
        expect(canvas.zoomToPoint).toHaveBeenCalledTimes(1);
    });

    it("has no command while the zoom box is off screen", () => {
        show(1);
        expect(hasActionHandler("fieldZoomIn")).toBe(true);
        cleanup();
        expect(hasActionHandler("fieldZoomIn")).toBe(false);
        expect(hasActionHandler("fieldZoomOut")).toBe(false);
        expect(hasActionHandler("fieldZoomReset")).toBe(false);
    });
});
