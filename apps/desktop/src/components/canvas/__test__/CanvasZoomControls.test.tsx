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
    runAction,
} from "@/shortcuts/registry";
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

    it("the buttons keep their names", () => {
        show(1);
        expect(screen.getByRole("button", { name: "Zoom in" })).toBe(
            screen.getByTestId("field-zoom-in"),
        );
        expect(screen.getByRole("button", { name: "Zoom out" })).toBe(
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
        expect(screen.getByTestId("field-zoom-in")).toBeDisabled();
        expect(isActionEnabled("fieldZoomIn")).toBe(false);
        expect(actionDisabledReason("fieldZoomIn")).toBe(
            "The field is zoomed all the way in",
        );
        expect(runAction("fieldZoomIn")).toBe(false);
        expect(canvas.zoomToPoint).not.toHaveBeenCalled();
        expect(isActionEnabled("fieldZoomOut")).toBe(true);
        cleanup();

        show(0.2);
        expect(screen.getByTestId("field-zoom-out")).toBeDisabled();
        expect(isActionEnabled("fieldZoomOut")).toBe(false);
        expect(actionDisabledReason("fieldZoomOut")).toBe(
            "The field is zoomed all the way out",
        );
        expect(isActionEnabled("fieldZoomIn")).toBe(true);
    });

    it("keeps the tooltip on a button at its limit, with the reason", () => {
        show(25);
        // A disabled button gets no hover: the tooltip is on the element around it
        const around = screen.getByTestId("field-zoom-in").parentElement!;
        expect(around.getAttribute(TIP_DATA.label)).toBe("Zoom in");
        expect(around.getAttribute(TIP_DATA.action)).toBe("fieldZoomIn");
        expect(around.getAttribute(TIP_DATA.hint)).toBe(
            "The field is zoomed all the way in",
        );
        const out = screen.getByTestId("field-zoom-out").parentElement!;
        expect(out.getAttribute(TIP_DATA.label)).toBe("Zoom out");
        expect(out.hasAttribute(TIP_DATA.hint)).toBe(false);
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
