import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { useRecordPathStore } from "@/pathways/recordPathStore";
import {
    actionDisabledReason,
    actionLabelNow,
    hasActionHandler,
    isActionEnabled,
    runAction,
} from "@/shortcuts/registry";
import { useTimelineActionEffects } from "@/shortcuts/handlers/useTimelineActionEffects";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import PageEditor from "../PageEditor";

/**
 * #1500, part 2: the page inspector's Split page button and Subset switch are commands, on the
 * page the inspector shows (the selected page). Each command does what its control does, and is
 * off where the control is, saying why. A click on a control leaves a held preview frame where it
 * is, as it always did; the command puts it back on the playhead, as every edit from a key does.
 */

// The switch and collapsible measure themselves; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
} as unknown as typeof ResizeObserver;

const state = vi.hoisted(() => ({
    beats: 4,
    playing: false,
    first: false,
    subset: false,
    none: false,
    splitting: false,
    split: vi.fn(),
    update: vi.fn(),
}));
const page = () => ({
    id: 2,
    name: "2",
    beats: Array.from({ length: state.beats }, (_, i) => ({
        id: i + 1,
        index: i,
    })),
    counts: state.beats,
    previousPageId: state.first ? null : 1,
    nextPageId: null,
    isSubset: state.subset,
    measures: [],
    measureBeatToStartOn: 1,
    measureBeatToEndOn: 0,
});
vi.mock("../InspectorPageContext", () => ({
    useInspectorPage: () => ({
        page: state.none ? null : page(),
        playing: state.playing,
    }),
}));
vi.mock("../PageEditorUtils", () => ({
    useSplitPage: () => ({
        mutate: state.split,
        isPending: state.splitting,
    }),
}));
vi.mock("../../../hooks/queries", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    updatePagesMutationOptions: () => ({
        mutationFn: async (args: unknown) => state.update(args),
    }),
}));
vi.mock("@/context/SelectedMarchersContext", () => ({
    useSelectedMarchers: () => ({ selectedMarchers: [] }),
}));
vi.mock("../../../global/classes/Page", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    measureRangeString: () => "1",
}));

beforeAll(async () => {
    await tolgee.run();
});
afterEach(() => {
    cleanup();
    Object.assign(state, {
        beats: 4,
        playing: false,
        first: false,
        subset: false,
        none: false,
        splitting: false,
    });
    state.split.mockClear();
    state.update.mockClear();
    useTimelineSelectionStore.setState({ cursorBeat: null });
});

/** What clears a held preview frame when an action runs, as the app mounts it */
function Effects() {
    useTimelineActionEffects();
    return null;
}

const mount = () =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <Effects />
            <PageEditor />
        </QueryClientProvider>,
    );

/** Holds a preview frame at count 6, off the playhead */
const holdFrame = () =>
    act(() => {
        useTimelineSelectionStore.setState({ playback: null, cursorBeat: 6 });
    });
const heldFrame = () => useTimelineSelectionStore.getState().cursorBeat;

const run = (id: "pageSplit" | "pageToggleSubset") => {
    let ran = false;
    act(() => {
        ran = runAction(id);
    });
    return ran;
};

describe("Split page as a command", () => {
    it("splits the page the inspector shows, as the button does", () => {
        mount();
        expect(isActionEnabled("pageSplit")).toBe(true);
        expect(run("pageSplit")).toBe(true);
        expect(state.split).toHaveBeenCalledTimes(1);
        expect(state.split.mock.calls[0]![0].page.id).toBe(2);

        fireEvent.click(screen.getByRole("button", { name: "Split page" }));
        expect(state.split).toHaveBeenCalledTimes(2);
        expect(state.split.mock.calls[1]![0].page.id).toBe(2);
    });

    it("is off on a page of 1 count, with the reason under the button", () => {
        state.beats = 1;
        mount();
        expect(isActionEnabled("pageSplit")).toBe(false);
        expect(actionDisabledReason("pageSplit")).toBe(
            screen.getByTestId("inspector-page-split-reason").textContent,
        );
        expect(run("pageSplit")).toBe(false);
        expect(state.split).not.toHaveBeenCalled();
    });

    it("is off on the first page, which has no button, and says why", () => {
        state.first = true;
        mount();
        expect(screen.queryByRole("button", { name: "Split page" })).toBeNull();
        expect(isActionEnabled("pageSplit")).toBe(false);
        expect(actionDisabledReason("pageSplit")).toBe(
            "Not on the first page, the start of the show",
        );
        expect(run("pageSplit")).toBe(false);
        expect(state.split).not.toHaveBeenCalled();
    });

    it("is off while the show plays, with the inspector's pause note", () => {
        state.playing = true;
        mount();
        expect(isActionEnabled("pageSplit")).toBe(false);
        expect(actionDisabledReason("pageSplit")).toBe(
            screen.getByTestId("inspector-page-paused").textContent,
        );
        expect(run("pageSplit")).toBe(false);
    });

    it("is off while a split is running, as the button is", () => {
        state.splitting = true;
        mount();
        expect(
            (
                screen.getByRole("button", {
                    name: "Split page",
                }) as HTMLButtonElement
            ).disabled,
        ).toBe(true);
        expect(isActionEnabled("pageSplit")).toBe(false);
        expect(run("pageSplit")).toBe(false);
        expect(state.split).not.toHaveBeenCalled();
    });

    it("is off with no page selected", () => {
        state.none = true;
        mount();
        expect(hasActionHandler("pageSplit")).toBe(true);
        expect(isActionEnabled("pageSplit")).toBe(false);
        expect(isActionEnabled("pageToggleSubset")).toBe(false);
    });

    it("is off in Record mode, which makes the Inspector inert, and says why", () => {
        mount();
        act(() => {
            useRecordPathStore.setState({ phase: "armed" });
        });
        try {
            for (const id of ["pageSplit", "pageToggleSubset"] as const) {
                expect(isActionEnabled(id)).toBe(false);
                expect(actionDisabledReason(id)).toBe(
                    "Not in Record mode — select Done to go back",
                );
            }
        } finally {
            act(() => {
                useRecordPathStore.setState({ phase: "idle" });
            });
        }
        expect(isActionEnabled("pageSplit")).toBe(true);
    });
});

describe("a held preview frame", () => {
    it("stays where it is for a click on Split page or the Subset switch, as before", async () => {
        mount();
        holdFrame();
        fireEvent.click(screen.getByRole("button", { name: "Split page" }));
        expect(state.split).toHaveBeenCalledTimes(1);
        expect(heldFrame()).toBe(6);

        fireEvent.click(screen.getByRole("switch"));
        await vi.waitFor(() => expect(state.update).toHaveBeenCalledTimes(1));
        expect(heldFrame()).toBe(6);
    });

    it("goes back to the playhead for the commands, as for any edit from a key", () => {
        mount();
        for (const id of ["pageSplit", "pageToggleSubset"] as const) {
            holdFrame();
            expect(run(id)).toBe(true);
            expect(heldFrame(), id).toBeNull();
        }
    });
});

describe("the Subset switch as a command", () => {
    const sent = () =>
        state.update.mock.calls.map((call) => call[0].modifiedPagesArgs);

    it("marks the page as a subset, as the switch does", async () => {
        mount();
        expect(actionLabelNow("pageToggleSubset")).toBeUndefined();
        expect(run("pageToggleSubset")).toBe(true);
        await vi.waitFor(() =>
            expect(sent()).toEqual([[{ id: 2, is_subset: true }]]),
        );

        fireEvent.click(screen.getByRole("switch"));
        await vi.waitFor(() =>
            expect(sent()).toEqual([
                [{ id: 2, is_subset: true }],
                [{ id: 2, is_subset: true }],
            ]),
        );
    });

    it("on a subset page, is named for what it would do and makes it a numbered page", async () => {
        state.subset = true;
        mount();
        expect(actionLabelNow("pageToggleSubset")).toBe(
            "Unmark page as subset",
        );
        expect(run("pageToggleSubset")).toBe(true);
        await vi.waitFor(() =>
            expect(sent()).toEqual([[{ id: 2, is_subset: false }]]),
        );
    });

    it("is off on the first page and while playing, as the switch is, and says why", () => {
        state.first = true;
        mount();
        expect((screen.getByRole("switch") as HTMLButtonElement).disabled).toBe(
            true,
        );
        expect(isActionEnabled("pageToggleSubset")).toBe(false);
        expect(actionDisabledReason("pageToggleSubset")).toBe(
            "Not on the first page, the start of the show",
        );
        cleanup();

        state.first = false;
        state.playing = true;
        mount();
        expect(isActionEnabled("pageToggleSubset")).toBe(false);
        expect(actionDisabledReason("pageToggleSubset")).toBe(
            "Pause to split this page or change its subset.",
        );
        expect(run("pageToggleSubset")).toBe(false);
        expect(state.update).not.toHaveBeenCalled();
    });
});
