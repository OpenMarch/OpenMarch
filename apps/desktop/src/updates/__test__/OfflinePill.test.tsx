import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import type { OfflineUse } from "@/global/updates";
import { useWebWelcomeStore } from "@/stores/WebWelcomeStore";

/** A fresh page each time: "ready" is said once per page */
async function show(offline: OfflineUse) {
    vi.resetModules();
    const { useUpdateState } = await import("../useUpdateState");
    vi.mocked(useUpdateState).mockReturnValue({ offline } as never);
    const { default: OfflinePill } = await import("../OfflinePill");
    render(
        <TolgeeProvider tolgee={tolgee} fallback="">
            <OfflinePill />
        </TolgeeProvider>,
    );
}
vi.mock("../useUpdateState", async (original) => ({
    ...(await original<object>()),
    useUpdateState: vi.fn(),
}));

describe("OfflinePill", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        useWebWelcomeStore.setState({ open: false });
    });

    it("says it's ready for 5 seconds", async () => {
        await show({ kind: "ready", threeD: true, justFinished: true });
        expect(screen.getByTestId("offline-pill")).toHaveTextContent(
            /^Ready offline$/,
        );
        act(() => void vi.advanceTimersByTime(5_000));
        expect(screen.queryByTestId("offline-pill")).not.toBeInTheDocument();
    });

    it("says nothing on a later visit", async () => {
        await show({ kind: "ready", threeD: true, justFinished: false });
        expect(screen.queryByTestId("offline-pill")).not.toBeInTheDocument();
    });

    it("says when the 3D models aren't here", async () => {
        await show({ kind: "ready", threeD: false, justFinished: true });
        expect(screen.getByTestId("offline-pill")).toHaveTextContent(
            "Ready offline, except 3D models",
        );
    });

    it("keeps saying it failed", async () => {
        await show({ kind: "failed" });
        act(() => void vi.advanceTimersByTime(60_000));
        expect(screen.getByTestId("offline-pill")).toHaveTextContent(
            "Not available offline",
        );
    });

    it("tells screen readers how it goes", async () => {
        await show({ kind: "downloading", percent: 40 });
        expect(screen.getByRole("progressbar")).toHaveAttribute(
            "aria-valuenow",
            "40",
        );
        expect(screen.getByRole("status")).toBeEmptyDOMElement();
    });

    it("tells screen readers it failed", async () => {
        await show({ kind: "failed" });
        expect(screen.getByRole("status")).toHaveTextContent(
            "Not available offline",
        );
    });
});
