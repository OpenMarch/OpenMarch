import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShowCameras } from "@/view3d/core/cameraList";
import Picture3dPreview from "../Picture3dPreview";
import { drawVideo3dPreview } from "../exportVideo3d";

const shown = vi.hoisted(() => ({ cameras: {} as unknown }));
vi.mock("../exportVideo3d", () => ({ drawVideo3dPreview: vi.fn() }));
vi.mock("@/field/fieldQuality", () => ({
    probeWebGL: () => ({ kind: "hardware", renderer: null }),
}));
vi.mock("@/hooks/queries/useShowCameras", () => ({
    useShowCameras: () => ({ isPending: false, data: shown.cameras }),
}));
vi.mock("@/hooks/queries/useVenueSettings", () => ({
    useVenueSettings: () => ({ isPending: false, data: {} }),
}));

const draw = vi.mocked(drawVideo3dPreview);
const client = new QueryClient();
const preview = (props: { paused?: boolean } = {}) => (
    <QueryClientProvider client={client}>
        <Picture3dPreview
            picture={PRESS_BOX}
            quality="draft"
            beats={BEATS}
            videoTheme="light"
            showVersion={1}
            paused={props.paused ?? false}
        />
    </QueryClientProvider>
);
const PRESS_BOX = { kind: "camera", cameraId: "pressBox" } as const;
const BEATS: never[] = [];
const drawn = () =>
    screen.getByTestId("video-3d-preview").getAttribute("data-drawn");

describe("Picture3dPreview", () => {
    beforeEach(() => {
        draw.mockReset().mockResolvedValue(undefined);
        shown.cameras = {};
    });

    it("draws once, and again when the 3D View changes the show's cameras", async () => {
        const { rerender } = render(preview());
        await waitFor(() => expect(drawn()).toBe("true"));
        rerender(preview());
        expect(draw).toHaveBeenCalledTimes(1);

        shown.cameras = { venues: { stadium: {} } } as unknown as ShowCameras;
        rerender(preview());
        await waitFor(() => expect(draw).toHaveBeenCalledTimes(2));
    });

    it("stops drawing when an export starts, and draws once it's over", async () => {
        draw.mockReturnValueOnce(new Promise(() => {}));
        const { rerender } = render(preview());
        await waitFor(() => expect(draw).toHaveBeenCalledTimes(1));
        const { isCancelled } = draw.mock.calls[0][1];
        expect(isCancelled?.()).toBe(false);

        act(() => rerender(preview({ paused: true })));
        expect(isCancelled?.()).toBe(true);
        expect(draw).toHaveBeenCalledTimes(1);

        rerender(preview());
        await waitFor(() => expect(drawn()).toBe("true"));
        expect(draw).toHaveBeenCalledTimes(2);
    });
});
