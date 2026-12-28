import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useVenueCameraNames } from "../useVenueCameraNames";

const build = vi.hoisted(() => vi.fn());
const fieldProperties = vi.hoisted(() => ({ name: "Field" }));

vi.mock("@tolgee/react", () => {
    const t = (key: string) => key;
    return { useTranslate: () => ({ t }) };
});
vi.mock("@/hooks/queries/useFieldProperties", () => ({
    fieldPropertiesQueryOptions: () => ({
        queryKey: ["field"],
        queryFn: () => fieldProperties,
    }),
}));
vi.mock("@/hooks/queries/useVenueSettings", () => {
    const venue = { data: { kit: "stadium", params: {} } };
    return { useVenueSettings: () => venue };
});
vi.mock("@/hooks/queries/useShowCameras", () => {
    const list = { data: { venues: {} }, isError: false };
    return { useShowCameras: () => list };
});
vi.mock("@/view3d/core/venueSettings", () => ({ shownKit: () => "stadium" }));
vi.mock("@/view3d/core/field", () => ({ venueFootprint: () => ({}) }));
vi.mock("@/view3d/core/kits", () => ({
    kitFieldStyle: () => ({}),
    KIT_BUILDERS: { stadium: build },
}));

describe("the venue's cameras", () => {
    beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}));

    it("say when they couldn't load, and load the next time", async () => {
        build.mockImplementationOnce(() => {
            throw new Error("no venue");
        });
        const client = new QueryClient();
        const stable = ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={client}>
                {children}
            </QueryClientProvider>
        );
        const first = renderHook(() => useVenueCameraNames(true), {
            wrapper: stable,
        });
        expect(first.result.current).toMatchObject({
            cameras: null,
            failed: false,
        });
        await waitFor(() => expect(first.result.current.failed).toBe(true));
        expect(first.result.current.cameras).toBeNull();
        first.unmount();

        build.mockReturnValue({
            cameras: [
                {
                    id: "pressBox",
                    labelKey: "Press box",
                    position: [0, 1, 2],
                    target: [0, 0, 0],
                },
            ],
            dispose: () => {},
        });
        const next = renderHook(() => useVenueCameraNames(true), {
            wrapper: stable,
        });
        await waitFor(() =>
            expect(next.result.current.cameras?.[0]?.id).toBe("pressBox"),
        );
        expect(next.result.current.failed).toBe(false);
    });
});
