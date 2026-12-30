import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import type { CameraCut } from "@/db-functions/cameraCuts";
import type { CameraCutEdit } from "@/hooks/queries/useCameraCuts";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useDirectorModeStore } from "@/cameraLane/directorModeStore";
import { setIsPlaying } from "@/stores/IsPlayingStore";
import type { TimelineBeatRange } from "../../TimelineViewModel";
import { CamerasLaneView } from "../CamerasLane";

// The edits the lane writes, instead of the database
const written: CameraCutEdit[] = [];
vi.mock("@/hooks/queries/useCameraCuts", async (original) => ({
    ...(await original<typeof import("@/hooks/queries/useCameraCuts")>()),
    editCameraCutsMutationOptions: () => ({
        mutationFn: async (edit: CameraCutEdit) => {
            written.push(edit);
        },
    }),
}));
// The venue's cameras, instead of building the venue
vi.mock("@/cameraLane/useVenueCameraNames", () => ({
    useVenueCameraNames: () => ({
        kitId: "hs",
        cameras: [
            { id: "pressBox", name: "Press box" },
            { id: "view-1", name: "Drum major" },
        ],
    }),
}));

/**
 * As the Equipment lane's drag test: 16 px a count, four counts a measure, page flags every 8.
 * Beat ids are 100 + count; spec beat 0 is home, so count c is spec beat c + 1.
 */
const PPB = 16;
const COUNTS = 48;
const beats = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: COUNTS }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const spec = (count: number) => count + 1;
const pageBeats = [0, spec(8), spec(16), spec(24), spec(32), spec(40)];
const downbeats = Array.from({ length: 12 }, (_, m) => spec(m * 4));
const snapBeats = [...new Set([...pageBeats, ...downbeats])];

const cut = (id: number, count: number, cameraId: string): CameraCut => ({
    id,
    beatId: 100 + count,
    cameraId,
});

function renderLane(
    cuts: CameraCut[],
    onSelectRange?: (range: TimelineBeatRange) => void,
) {
    return render(
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={new QueryClient()}>
                <CamerasLaneView
                    geometry={{
                        top: 0,
                        width: 2000,
                        pixelsPerBeat: PPB,
                        beatCount: beats.length,
                        snapBeats,
                        pageBeats,
                        downbeats,
                        leadingInset: 0,
                        onSelectRange,
                    }}
                    cuts={cuts}
                    beats={beats}
                />
            </QueryClientProvider>
        </TolgeeProvider>,
    );
}

/** Drags `handle` sideways by `dx` px, as a mouse does, and lets go (the lane listens on the window). */
async function dragBy(handle: Element, dx: number) {
    const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
    await act(async () => {
        fireEvent.pointerDown(handle, { ...pointer, clientX: 500 });
    });
    await act(async () => {
        for (const x of [500 + dx / 2, 500 + dx])
            fireEvent.pointerMove(window, { ...pointer, clientX: x });
        fireEvent.pointerUp(window, { ...pointer, clientX: 500 + dx });
    });
}

const bar = (container: HTMLElement, cutId: number) =>
    container.querySelector(
        `[data-testid="cameras-lane-cut-bar"][data-cut-id="${cutId}"]`,
    )!;

beforeAll(async () => {
    await tolgee.run();
    HTMLElement.prototype.setPointerCapture ??= () => {};
    // jsdom has no PointerEvent: without it a pointer event carries no button or clientX
    if (!("PointerEvent" in window)) {
        class PointerEventShim extends MouseEvent {
            readonly pointerId: number;
            readonly pointerType: string;
            constructor(type: string, init: PointerEventInit = {}) {
                super(type, init);
                this.pointerId = init.pointerId ?? 0;
                this.pointerType = init.pointerType ?? "mouse";
            }
        }
        Object.assign(window, { PointerEvent: PointerEventShim });
    }
});
beforeEach(() => {
    written.length = 0;
    // The playhead on a page's end, as after clicking the page: on a downbeat
    useTimelineSelectionStore.setState({ playheadBeat: spec(8) });
});
afterEach(cleanup);

describe("the Cameras lane (#1519)", () => {
    it("names each bar for its camera, and a cut on a missing camera says so", () => {
        const { container } = renderLane([
            cut(1, 4, "pressBox"),
            cut(2, 12, "gone"),
        ]);
        expect(bar(container, 1).textContent).toBe("Press box");
        expect(bar(container, 2).textContent).toBe("Missing camera");
        expect(bar(container, 2).getAttribute("data-missing")).toBe("true");
    });

    it("draws each cut until the next one", () => {
        const { container } = renderLane([
            cut(1, 4, "pressBox"),
            cut(2, 12, "view-1"),
        ]);
        const first = bar(container, 1) as HTMLElement;
        // Drawn in view beats, where count c sits at c (home takes no room)
        expect(first.style.left).toBe(`${4 * PPB}px`);
        expect(first.style.width).toBe(`${8 * PPB - 1}px`);
    });

    it.each([
        [32, 2],
        [48, 3],
        [-32, -2],
        [16, 1],
    ])(
        "a drag of %i px (16 px a count) moves the cut %i counts, as a cue moves",
        async (dx, counts) => {
            const { container } = renderLane([
                cut(1, 12, "pressBox"),
                cut(2, 30, "view-1"),
            ]);
            await dragBy(bar(container, 1), dx);
            expect(written).toEqual([
                { kind: "move", cutId: 1, beatId: 100 + 12 + counts },
            ]);
        },
    );

    it("pulls a drag near a page line onto it", async () => {
        const { container } = renderLane([cut(1, 14, "pressBox")]);
        // 40 px: two and a half counts, half a count short of the page line at view beat 17
        await dragBy(bar(container, 1), 40);
        expect(written).toEqual([{ kind: "move", cutId: 1, beatId: 100 + 17 }]);
    });

    it("a click selects the cut's counts and writes nothing", async () => {
        const ranges: TimelineBeatRange[] = [];
        const { container } = renderLane(
            [cut(1, 4, "pressBox"), cut(2, 12, "view-1")],
            (range) => ranges.push(range),
        );
        await dragBy(bar(container, 1), 0);
        expect(written).toEqual([]);
        expect(ranges).toEqual([{ startBeatIndex: 4, endBeatIndex: 12 }]);
    });

    it("cuts to a camera at the playhead from Cut to camera", async () => {
        const { getByTestId, findByTestId } = renderLane([]);
        await act(async () => {
            fireEvent.pointerDown(getByTestId("cameras-lane-cut"), {
                button: 0,
                pointerType: "mouse",
            });
        });
        const item = await findByTestId("cameras-lane-cut-to-view-1");
        await act(async () => {
            fireEvent.click(item);
        });
        expect(written).toEqual([
            { kind: "add", beatId: beats[spec(8)]!.id, cameraId: "view-1" },
        ]);
    });

    it("drags a transition's far edge to change its length, in whole counts", async () => {
        const { container } = renderLane([
            cut(1, 4, "pressBox"),
            {
                ...cut(2, 12, "view-1"),
                transition: "crossfade",
                transitionCounts: 2,
            },
            {
                ...cut(3, 20, "pressBox"),
                transition: "smooth",
                transitionCounts: 2,
            },
        ]);
        const edges = container.querySelectorAll(
            '[data-testid="cameras-lane-transition-edge"]',
        );
        expect(edges).toHaveLength(2);
        // A fade grows to the left: two more counts
        await dragBy(edges[0]!, -2 * PPB);
        expect(written.at(-1)).toEqual({
            kind: "setTransition",
            cutId: 2,
            transition: "crossfade",
            counts: 4,
        });
        // A move grows to the right, but never past the show's end; a tiny drag changes nothing
        const before = written.length;
        await dragBy(edges[1]!, 3);
        expect(written).toHaveLength(before);
        await dragBy(edges[1]!, 3 * PPB);
        expect(written.at(-1)).toMatchObject({ cutId: 3, counts: 5 });
    });

    it("never makes a fade reach back past the cut before it", async () => {
        const { container } = renderLane([
            cut(1, 10, "pressBox"),
            {
                ...cut(2, 12, "view-1"),
                transition: "dip",
                transitionCounts: 1,
            },
        ]);
        const edge = container.querySelector(
            '[data-testid="cameras-lane-transition-edge"]',
        )!;
        await dragBy(edge, -10 * PPB);
        expect(written.at(-1)).toMatchObject({ cutId: 2, counts: 2 });
    });

    it("changes a transition's length from the keyboard, as a slider", async () => {
        const { container } = renderLane([
            cut(1, 4, "pressBox"),
            {
                ...cut(2, 12, "view-1"),
                transition: "crossfade",
                transitionCounts: 2,
            },
        ]);
        const edge = container.querySelector(
            '[data-testid="cameras-lane-transition-edge"]',
        )!;
        expect(edge.getAttribute("role")).toBe("slider");
        expect(edge.getAttribute("tabindex")).toBe("0");
        expect(edge.getAttribute("aria-valuenow")).toBe("2");
        expect(edge.getAttribute("aria-valuemax")).toBe("8");
        await act(async () => {
            fireEvent.keyDown(edge, { key: "ArrowUp" });
        });
        expect(written.at(-1)).toEqual({
            kind: "setTransition",
            cutId: 2,
            transition: "crossfade",
            counts: 3,
        });
        await act(async () => {
            fireEvent.keyDown(edge, { key: "End" });
        });
        expect(written.at(-1)).toMatchObject({ cutId: 2, counts: 8 });
        // Already the shortest: Home at 1 from the stored 2, then nothing past it
        await act(async () => {
            fireEvent.keyDown(edge, { key: "Home" });
        });
        expect(written.at(-1)).toMatchObject({ cutId: 2, counts: 1 });
        const before = written.length;
        await act(async () => {
            fireEvent.keyDown(edge, { key: "a" });
        });
        expect(written).toHaveLength(before);
    });
});

/** Drags `handle` two counts later, starts the show, drags on and lets go */
async function dragIntoPlayback(handle: () => HTMLElement, dx: number) {
    const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
    const move = (type: "pointerMove" | "pointerUp", x: number) =>
        act(async () => {
            fireEvent[type](window, { ...pointer, clientX: x });
        });
    const drawn = () => {
        const { left, width } = handle().style;
        return `${left} ${width}`;
    };
    const before = drawn();
    await act(async () => {
        fireEvent.pointerDown(handle(), { ...pointer, clientX: 500 });
    });
    await move("pointerMove", 500 + dx);
    expect(drawn()).not.toBe(before);
    try {
        await act(async () => setIsPlaying(true));
        // back as it was: no half-drawn preview
        expect(drawn()).toBe(before);
        await move("pointerMove", 500 + 2 * dx);
        expect(drawn()).toBe(before);
        await move("pointerUp", 500 + 2 * dx);
        expect(written).toEqual([]);
        expect(drawn()).toBe(before);
    } finally {
        await act(async () => setIsPlaying(false));
    }
}

describe("when the show starts playing during a drag", () => {
    it("drops a cut's drag: nothing is written and the bar is back where it was", async () => {
        const { container } = renderLane([cut(1, 12, "pressBox")]);
        await dragIntoPlayback(() => bar(container, 1) as HTMLElement, 32);
    });

    it("drops a transition's length drag the same way", async () => {
        const { container } = renderLane([
            cut(1, 4, "pressBox"),
            {
                ...cut(2, 12, "view-1"),
                transition: "smooth",
                transitionCounts: 2,
            },
        ]);
        const edge = container.querySelector<HTMLElement>(
            '[data-testid="cameras-lane-transition-edge"]',
        )!;
        const length = () => edge.getAttribute("aria-valuenow");
        const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
        const send = (type: "pointerMove" | "pointerUp", x: number) =>
            act(async () => {
                fireEvent[type](window, { ...pointer, clientX: x });
            });
        await act(async () => {
            fireEvent.pointerDown(edge, { ...pointer, clientX: 500 });
        });
        await send("pointerMove", 500 + 2 * PPB);
        expect(length()).toBe("4");
        try {
            await act(async () => setIsPlaying(true));
            expect(useDirectorModeStore.getState().preview).toBeNull();
            await send("pointerUp", 500 + 2 * PPB);
            expect(written).toEqual([]);
        } finally {
            await act(async () => setIsPlaying(false));
        }
    });
});
