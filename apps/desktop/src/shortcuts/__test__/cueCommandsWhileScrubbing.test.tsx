import {
    act,
    cleanup,
    fireEvent,
    renderHook,
    waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { schema } from "@/global/database/db";
import tolgee from "@/global/singletons/Tolgee";
import { useCueActionHandlers } from "@/shortcuts/handlers/useCueActionHandlers";
import {
    actionDisabledReason,
    isActionEnabled,
    runAction,
} from "@/shortcuts/registry";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { describeDbTests } from "@/test/base";
import { harnessQueryClient, setUpFeature } from "@/test/featureHarness";
import { createCountGrid } from "@/timeline/countGrid";
import { seekTimeline } from "@/timeline/timelineTransport";
import ShortcutDispatcher from "@/shortcuts/ShortcutDispatcher";
import { useSettledPlayheadBeat } from "@/timeline/settledPlayhead";
import { stopTimelineResolver } from "@/timeline/timelineStore";

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

beforeAll(async () => {
    await tolgee.run();
});
afterEach(() => {
    cleanup();
    stopTimelineResolver();
});

function CueHandlers() {
    useCueActionHandlers();
    return null;
}

const timeline = () => useTimelineSelectionStore.getState();

describeDbTests("the cue commands while the playhead is scrubbed", (it) => {
    it("hold still until the scrub ends", async ({
        marchersAndPages: _,
        db: __,
    }) => {
        await setUpFeature(<CueHandlers />, 2, [1, 2]);
        const { result } = renderHook(useSettledPlayheadBeat);
        const from = timeline().playheadBeat;
        expect(result.current).toBe(from);
        act(() => {
            timeline().beginScrub();
        });
        act(() => {
            timeline().seek(from + 1);
        });
        act(() => {
            timeline().seek(from + 2);
        });
        expect(timeline().playheadBeat).toBe(from + 2);
        expect(result.current).toBe(from);
        act(() => {
            timeline().endScrub();
        });
        expect(result.current).toBe(from + 2);
        // Outside a scrub it follows at once
        act(() => {
            timeline().seek(from + 1);
        });
        expect(result.current).toBe(from + 1);
    });

    it("hold still while the playhead is dragged by its own line", async ({
        marchersAndPages: _,
        db: __,
    }) => {
        await setUpFeature(<CueHandlers />, 2, [1, 2]);
        const { result } = renderHook(useSettledPlayheadBeat);
        const from = timeline().playheadBeat;
        const drag = (beat: number, gesture: "drag" | "end") =>
            act(() => {
                seekTimeline(
                    createCountGrid({ beats: [], measureStarts: [] }),
                    beat,
                    gesture,
                    {
                        isPlaying: false,
                        setIsPlaying: () => {},
                        line: "playhead",
                    },
                );
            });
        drag(from - 1, "drag");
        drag(from - 2, "drag");
        expect(timeline().playheadBeat).toBe(from - 2);
        expect(result.current).toBe(from);
        drag(from - 2, "end");
        expect(result.current).toBe(from - 2);
    });

    it("catch up when a scrub is cancelled or a move is isolated under it", async ({
        marchersAndPages: _,
        db: __,
    }) => {
        await setUpFeature(<CueHandlers />, 2, [1, 2]);
        const { result } = renderHook(useSettledPlayheadBeat);
        const move = timeline().storedTimelines![0]!;
        act(() => {
            timeline().setStartStays(true);
        });
        const scrub = (by: number) =>
            act(() => {
                timeline().beginScrub();
                timeline().seek(timeline().playheadBeat + by);
            });
        scrub(-2);
        expect(result.current).not.toBe(timeline().playheadBeat);
        act(() => {
            timeline().cancelLineDrag();
        });
        expect(result.current).toBe(timeline().playheadBeat);
        scrub(-1);
        act(() => {
            timeline().isolate(move.id);
        });
        expect(timeline().playheadBeat).toBe(move.end);
        expect(result.current).toBe(move.end);
    });

    it("follow the playhead again when an isolated move is left mid-drag", async ({
        marchersAndPages: _,
        db: __,
    }) => {
        await setUpFeature(<CueHandlers />, 2, [1, 2]);
        const { result } = renderHook(useSettledPlayheadBeat);
        const move = timeline().storedTimelines![0]!;
        act(() => {
            timeline().setStartStays(true);
            timeline().isolate(move.id);
        });
        const clock = createCountGrid({ beats: [], measureStarts: [] });
        const drag = (beat: number, gesture: "drag" | "end") =>
            act(() => {
                seekTimeline(clock, beat, gesture, {
                    isPlaying: false,
                    setIsPlaying: () => {},
                    line: "playhead",
                });
            });
        drag(move.end - 1, "drag");
        act(() => {
            timeline().exitIsolation();
        });
        const at = timeline().playheadBeat - 2;
        drag(at, "drag");
        drag(at, "end");
        expect(timeline().playheadBeat).toBe(at);
        expect(timeline().scrubbing).toBe(false);
        expect(result.current).toBe(at);
    });

    it("can run what the count reached allows, and only that", async ({
        marchersAndPages: _,
        db,
    }) => {
        await setUpFeature(<CueHandlers />, 2, [1, 2]);
        await waitFor(() => expect(isActionEnabled("facingSide1")).toBe(true));
        const from = timeline().playheadBeat;
        const cues = () => db.select().from(schema.cues);
        const run = () => {
            let ran = false;
            act(() => {
                ran = runAction("facingSide1");
            });
            return ran;
        };
        expect(run()).toBe(true);
        // They face that way here now, so it's off
        await waitFor(() => expect(isActionEnabled("facingSide1")).toBe(false));

        act(() => {
            timeline().beginScrub();
            timeline().seek(from - 3);
        });
        expect(run()).toBe(true);
        await waitFor(async () => expect(await cues()).toHaveLength(2));
        await waitFor(() => expect(isActionEnabled("facingSide1")).toBe(false));
        act(() => {
            timeline().seek(from - 5);
        });
        // Back on a count where it's already set, still scrubbing
        act(() => {
            timeline().seek(from);
        });
        expect(run()).toBe(false);
        expect(await cues()).toHaveLength(2);
    });

    it("catch up for a key press, but not for a modifier alone", async ({
        marchersAndPages: _,
        db: __,
    }) => {
        await setUpFeature(<ShortcutDispatcher />, 2, [1, 2]);
        const { result } = renderHook(useSettledPlayheadBeat);
        const from = timeline().playheadBeat;
        act(() => {
            timeline().beginScrub();
            timeline().seek(from - 1);
        });
        fireEvent.keyDown(document.body, { key: "Alt", code: "AltLeft" });
        expect(result.current).toBe(from);
        fireEvent.keyDown(document.body, { key: "F9", code: "F9" });
        expect(result.current).toBe(from - 1);
    });

    it("say what they'd do at beat 0 once a scrub ends there", async ({
        marchersAndPages: _,
        db: __,
    }) => {
        await setUpFeature(<CueHandlers />, 2, [1, 2]);
        await waitFor(() => expect(isActionEnabled("facingSide1")).toBe(true));
        act(() => {
            timeline().beginScrub();
        });
        act(() => {
            timeline().seek(0);
        });
        act(() => {
            timeline().endScrub();
        });
        const afterScrub = [
            isActionEnabled("facingSide1"),
            actionDisabledReason("facingSide1"),
        ];
        cleanup();
        stopTimelineResolver();
        await setUpFeature(<CueHandlers />, 2, [1, 2]);
        act(() => {
            timeline().seek(0);
        });
        await act(async () => {});
        expect(afterScrub).toEqual([
            isActionEnabled("facingSide1"),
            actionDisabledReason("facingSide1"),
        ]);
    });

    it("write at the count the scrub has reached, not the one it began on", async ({
        marchersAndPages: _,
        db,
    }) => {
        await setUpFeature(<CueHandlers />, 2, [1, 2]);
        await waitFor(() => expect(isActionEnabled("facingSide1")).toBe(true));
        const cueBeats = async () =>
            (await db.select().from(schema.cues)).map((c) => c.beat_id);
        const from = timeline().playheadBeat;

        act(() => {
            timeline().beginScrub();
        });
        act(() => {
            timeline().seek(from - 3);
        });
        act(() => {
            runAction("facingSide1");
        });
        await waitFor(async () => expect(await cueBeats()).toHaveLength(1));
        const [midScrub] = await cueBeats();
        act(() => {
            timeline().endScrub();
        });

        // The same command at the count the scrub began on lands on another beat
        act(() => {
            timeline().seek(from);
        });
        act(() => {
            runAction("facingSide2");
        });
        await waitFor(async () => expect(await cueBeats()).toHaveLength(2));
        const beats = await db.select().from(schema.beats);
        const position = (id: number) =>
            beats.find((b) => b.id === id)!.position;
        const other = (await cueBeats()).find((b) => b !== midScrub)!;
        expect(position(other) - position(midScrub!)).toBe(3);
    });
});
