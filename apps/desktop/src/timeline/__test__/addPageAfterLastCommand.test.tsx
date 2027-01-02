import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests } from "@/test/base";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import {
    harnessQueryClient,
    mountFeature,
    probed,
} from "@/test/featureHarness";
import { convertPagesToTimeline } from "@/test/convertPages";
import tolgee from "@/global/singletons/Tolgee";
import TimelineModePanel from "@/components/timeline/TimelineModePanel";
import { hasActionHandler } from "@/shortcuts/registry";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useTempoModeStore } from "@/tempo/tempoModeStore";
import { stopTimelineResolver } from "../timelineStore";

/** The **+** after the last page and its command come and go together (UI-9, #1315) */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

// Edit music lists the show's audio files, which need the desktop app
vi.mock("@/tempo/TempoMusicFile", async (original) => ({
    ...(await original<object>()),
    TempoMusicFile: () => null,
}));

keepFixturesInPageMode("its tests convert the show themselves");

beforeAll(async () => {
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            unobserve() {}
            disconnect() {}
        },
    );
    await tolgee.run();
});
afterEach(() => {
    act(() => {
        useTempoModeStore.getState().setOn(false);
    });
    cleanup();
    stopTimelineResolver();
    useEditorModeStore.setState({ mode: null, loaded: false });
});

const button = () => screen.queryByTestId("timeline-add-page-after-last");
const registered = () => hasActionHandler("timelineAddPageAfterLast");

describeDbTests("the + after the last page", (it) => {
    it("goes with its command in Edit music, and both come back", async ({
        db,
        marchersAndPages: _,
    }) => {
        await convertPagesToTimeline(db);
        useEditorModeStore.setState({ mode: "expert", loaded: true });
        mountFeature(<TimelineModePanel />);
        await waitFor(() => expect(probed().pages.length).toBeGreaterThan(2));
        await waitFor(() => expect(button()).toBeTruthy());
        expect(registered()).toBe(true);
        act(() => {
            useTempoModeStore.getState().setOn(true);
        });
        await waitFor(() => expect(button()).toBeNull());
        expect(registered()).toBe(false);
        act(() => {
            useTempoModeStore.getState().setOn(false);
        });
        await waitFor(() => expect(button()).toBeTruthy());
        expect(registered()).toBe(true);
    });
});
