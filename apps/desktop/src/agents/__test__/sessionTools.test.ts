/* eslint-disable max-lines-per-function */
import { afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { and, eq } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { isJsonSafe } from "@/commands/result";
import { isolationRefusal } from "@/commands/when";
import * as moveEdits from "@/commands/moveEdits";
import { createCues } from "@/db-functions/cues";
import { getCurrentUndoGroup } from "@/db-functions/history";
import {
    listHistorySteps,
    resetHistorySteps,
} from "@/db-functions/historySteps";
import { setLocked } from "@/db-functions/lockedItems";
import { createItems } from "@/db-functions/items";
import { getMarchers } from "@/db-functions/marcher";
import { createSectionAppearances } from "@/db-functions/sectionAppearance";
import { setActiveFieldEditor } from "@/field/editor/activeFieldEditor";
import type { FieldEditor } from "@/field/editor/fieldEditor";
import { dbMarcherToMarcher } from "@/global/classes/Marcher";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePlaybackSpeedStore } from "@/stores/PlaybackSpeedStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import {
    getSelectedMarchers,
    setSelectedMarchers,
} from "@/stores/SelectedMarchersStore";
import {
    selectedPageSync,
    useSelectedPageStore,
} from "@/stores/SelectedPageStore";
import {
    selectedStoredTimeline,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { defaultSettings, useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useTempoModeStore } from "@/tempo/tempoModeStore";
import * as showTiming from "@/timeline/showTiming";
import { readShowTiming } from "@/timeline/showTiming";
import { useIsolationPlanStore } from "@/timeline/timelineIsolationPlan";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { consumeEndRequest } from "@/timeline/timelineTransport";
import {
    clearAgentHighlight,
    useAgentHighlightStore,
} from "../agentHighlightStore";
import { encodeId } from "../agentIds";
import {
    clearAgentPlaybackOwner,
    useAgentPlaybackStore,
} from "../agentPlaybackStore";
import {
    recordAgentRevertEntry,
    resetAgentRevertEntries,
    useAgentRevertStore,
} from "../agentRevertStore";
import { allAgentTools } from "../agentTools";
import {
    currentContextSnapshot,
    resetContextTokens,
    resolveContextToken,
} from "../contextToken";
import { propViewKey } from "@/items/propViewSettings";
import { showClosed, showOpened } from "../openShow";
import type { AgentCall } from "../protocol";
import { runAgentCall } from "../runAgentCall";

/**
 * Focused tests for step 2 ("Session and visibility"):
 * - `control_playback`: play, play_on, pause, stop, loop on/off, speed, previous/current,
 *   agent playback owner tracking, Revert drawer entries, refusals (Basic loop, empty params).
 * - `go_to`: jump by page id or beat, previous/current, Revert drawer, playing refusal, typed ids.
 * - `show_on_field`: default highlight never touches selection, select mode refuses while playing
 *   or mid-drag, prunes locked/hidden ids, returns previous + fresh context token, logs Revert.
 * - `get_context`: returns playback state (playing, what, loop, speed).
 */

const tools = () =>
    new Map(allAgentTools().map((tool) => [tool.listing.name, tool]));

const signal = () => new AbortController().signal;
let callSeq = 0;
const call = (
    tool: string,
    args: unknown,
    client = "Claude Desktop",
): AgentCall => ({
    callId: `session_${++callSeq}`,
    tool,
    args,
    client,
});

async function sortedMarchers(db: DbConnection) {
    return (await getMarchers({ db }))
        .map(dbMarcherToMarcher)
        .sort((a, b) => a.id - b.id);
}

/**
 * The open show, a runner for its tools, and page 2 (`[9, 17)`) with its own move loaded, which
 * `isolate` isolates by m_1 at its count 4 as the clip menu's Edit move does
 */
async function moveOnPage2(db: DbConnection) {
    const show = showOpened("Fall 2027");
    const { pages } = await readShowTiming(db);
    const page2 = pageFlags(pages)[2]!;
    const run = async (tool: string, args: object) =>
        (
            await runAgentCall(
                call(tool, { show: show.id, ...args }),
                tools(),
                signal(),
            )
        ).result as Record<string, unknown>;
    const move = (await db
        .select({ id: schema.timelines.id })
        .from(schema.timelines)
        .where(
            and(
                eq(schema.timelines.start_beat, 9),
                eq(schema.timelines.end_beat, 17),
            ),
        )
        .get())!;
    const page2Move = {
        id: move.id,
        start: 9,
        end: 17,
        marcherIds: new Set([1, 2]),
    };
    useTimelineSelectionStore.getState().setStoredTimelines([page2Move]);
    const isolate = {
        isolate: {
            performer: "m_1",
            at: { page: encodeId("pg", page2.page.id), count: 4 },
        },
    };
    return { show, run, pages, page2, page2Move, isolate };
}

/** Reverts the newest Revert row, as its button does; its reason when it is blocked */
async function revertNewest(): Promise<string | null | undefined> {
    const store = useAgentRevertStore.getState;
    const { id } = store().entries[0]!;
    await store().revertEntry(id);
    return store().entries.find((e) => e.id === id)!.lastError;
}

beforeAll(async () => {
    await tolgee.run();
});

beforeEach(() => {
    useEditorModeStore.setState({ mode: "expert" });
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
    usePlaybackSpeedStore.setState({ speed: 1, held: [] });
    useTempoModeStore.setState({ on: false, loop: null });
    useTimelineSelectionStore.getState().reset();
    useIsolationPlanStore.getState().set(null);
    useUiSettingsStore.setState({ uiSettings: { ...defaultSettings } });
    setSelectedMarchers([]);
    useSelectedPageStore.setState({ selectedPage: null });
    selectedPageSync.pages = [];
    selectedPageSync.pageToSelect = null;
    setActiveFieldEditor(null);
    consumeEndRequest();
    resetHistorySteps();
    resetAgentRevertEntries();
    resetContextTokens();
    clearAgentHighlight();
    clearAgentPlaybackOwner();
    showClosed();
});

afterEach(() => {
    setActiveFieldEditor(null);
    useIsPlayingStore.setState({ isPlaying: false });
    showClosed();
});

describeDbTests("session and visibility agent tools", (it) => {
    it("control_playback plays the page or plays on, sets loop and speed, tracks playing agent, and reverts cleanly", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const show = showOpened("Fall 2027");
        const { pages } = await readShowTiming(db);
        const flags = pageFlags(pages);
        const page2 = flags[1]!;
        expect(page2.range).not.toBeNull();
        useTimelineSelectionStore
            .getState()
            .selectRange(page2.range!.start, page2.range!.end);

        const groupBefore = await getCurrentUndoGroup(db);
        const toolSpec = tools().get("control_playback")!;
        // Description tells the model to stop playback before editing
        expect(toolSpec.listing.description.toLowerCase()).toMatch(
            /stop|pause/,
        );

        // Start playing the current page at 0.5x speed with loop on
        const start = await runAgentCall(
            call("control_playback", {
                show: show.id,
                action: "play",
                loop: true,
                speed: 0.5,
            }),
            tools(),
            signal(),
        );
        expect(isJsonSafe(start.result)).toBe(true);
        expect(start.result).toMatchObject({
            ok: true,
            previous: {
                playing: false,
                what: null,
                loop: null,
                speed: 1,
            },
            current: {
                playing: true,
                what: {
                    kind: "preview",
                    from_beat: page2.range!.start,
                    to_beat: page2.range!.end,
                    looping: true,
                },
                loop: {
                    start_beat: page2.range!.start,
                    end_beat: page2.range!.end,
                },
                speed: 0.5,
            },
        });
        expect(useAgentPlaybackStore.getState().playingAgent).toBe(
            "Claude Desktop",
        );

        // get_context exposes the same live playback state
        const ctx = await runAgentCall(
            call("get_context", {}),
            tools(),
            signal(),
        );
        expect(ctx.result).toMatchObject({
            ok: true,
            playing: true,
            playback: {
                playing: true,
                what: {
                    kind: "preview",
                    from_beat: page2.range!.start,
                    to_beat: page2.range!.end,
                    looping: true,
                },
                loop: {
                    start_beat: page2.range!.start,
                    end_beat: page2.range!.end,
                },
                speed: 0.5,
            },
        });

        // Stop playback: clears playingAgent and returns previous/current
        const stopped = await runAgentCall(
            call("control_playback", { show: show.id, action: "stop" }),
            tools(),
            signal(),
        );
        expect(stopped.result).toMatchObject({
            ok: true,
            previous: { playing: true },
            current: { playing: false, what: null, speed: 0.5 },
        });
        expect(useAgentPlaybackStore.getState().playingAgent).toBeNull();
        // Stopping playback drops the ephemeral "Started playback" Revert row
        expect(
            useAgentRevertStore
                .getState()
                .entries.some(
                    (e) => e.labelKey === "agents.revert.playbackStarted",
                ),
        ).toBe(false);

        // Play on to the end
        const playOn = await runAgentCall(
            call("control_playback", { show: show.id, action: "play_on" }),
            tools(),
            signal(),
        );
        expect(playOn.result).toMatchObject({
            ok: true,
            current: { playing: true, what: { kind: "on" } },
        });
        expect(useAgentPlaybackStore.getState().playingAgent).toBe(
            "Claude Desktop",
        );

        // Pause playback
        const paused = await runAgentCall(
            call("control_playback", { show: show.id, action: "pause" }),
            tools(),
            signal(),
        );
        expect(paused.result).toMatchObject({
            ok: true,
            previous: { playing: true, what: { kind: "on" } },
            current: { playing: false, what: null },
        });
        expect(useAgentPlaybackStore.getState().playingAgent).toBeNull();
        expect(
            useAgentRevertStore
                .getState()
                .entries.some(
                    (e) => e.labelKey === "agents.revert.playbackStarted",
                ),
        ).toBe(false);

        // No undo step was created
        expect(await getCurrentUndoGroup(db)).toBe(groupBefore);
        expect(listHistorySteps().undo).toEqual([]);

        // Revert all playback changes restores speed=1 and loop=null
        await useAgentRevertStore.getState().revertAll();
        expect(usePlaybackSpeedStore.getState().speed).toBe(1);
        expect(useTimelineSelectionStore.getState().loop).toBeNull();
    });

    it("control_playback refuses empty params, Basic-mode loop, Home loop, and isolated loop-off", async ({
        db,
        marchersAndPages,
    }) => {
        void db;
        void marchersAndPages;
        const show = showOpened("Fall 2027");

        const empty = await runAgentCall(
            call("control_playback", { show: show.id }),
            tools(),
            signal(),
        );
        expect(empty.result).toMatchObject({
            ok: false,
            code: "invalid_params",
        });

        // Old action name "play_page" is rejected (renamed to "play")
        const oldName = await runAgentCall(
            call("control_playback", { show: show.id, action: "play_page" }),
            tools(),
            signal(),
        );
        expect(oldName.result).toMatchObject({
            ok: false,
            code: "invalid_params",
        });

        // At Home (beat 0): no range to loop
        const homeLoop = await runAgentCall(
            call("control_playback", { show: show.id, loop: true }),
            tools(),
            signal(),
        );
        expect(homeLoop.result).toMatchObject({
            ok: false,
            code: "edit_refused",
        });

        // Basic mode: turning loop on is Expert-only
        useEditorModeStore.setState({ mode: "basic" });
        useTimelineSelectionStore.getState().selectRange(1, 9);
        const basicLoop = await runAgentCall(
            call("control_playback", { show: show.id, loop: true }),
            tools(),
            signal(),
        );
        expect(basicLoop.result).toMatchObject({
            ok: false,
            code: "expert_only",
        });

        // Isolated move: turning loop off is refused
        useEditorModeStore.setState({ mode: "expert" });
        useTimelineSelectionStore
            .getState()
            .setStoredTimelines([
                { id: 1, start: 1, end: 9, marcherIds: new Set([1]) },
            ]);
        useTimelineSelectionStore.getState().isolate(1);
        const isoOff = await runAgentCall(
            call("control_playback", { show: show.id, loop: false }),
            tools(),
            signal(),
        );
        expect(isoOff.result).toMatchObject({
            ok: false,
            code: "edit_refused",
        });
    });

    it("go_to moves to a page id or beat, returns previous position, logs Revert, and refuses while playing", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const show = showOpened("Fall 2027");
        const { pages } = await readShowTiming(db);
        const flags = pageFlags(pages);
        const page1 = flags[0]!;
        const page2 = flags[1]!;
        const groupBefore = await getCurrentUndoGroup(db);

        // Move to page 2 by typed id
        const toPage2 = await runAgentCall(
            call("go_to", {
                show: show.id,
                page: encodeId("pg", page2.page.id),
            }),
            tools(),
            signal(),
        );
        expect(isJsonSafe(toPage2.result)).toBe(true);
        expect(toPage2.result).toMatchObject({
            ok: true,
            previous: {
                beat: 0,
                page_id: encodeId("pg", page1.page.id),
                count: 0,
            },
            current: {
                beat: page2.flag,
                page_id: encodeId("pg", page2.page.id),
                start_beat: page2.range!.start,
            },
        });
        expect(useTimelineSelectionStore.getState().playheadBeat).toBe(
            page2.flag,
        );

        // Move to a beat directly
        const midBeat = page2.range!.start + 2;
        const toBeat = await runAgentCall(
            call("go_to", { show: show.id, beat: midBeat }),
            tools(),
            signal(),
        );
        expect(toBeat.result).toMatchObject({
            ok: true,
            previous: { beat: page2.flag },
            current: { beat: midBeat },
        });
        expect(useTimelineSelectionStore.getState().playheadBeat).toBe(midBeat);

        // No undo step was created
        expect(await getCurrentUndoGroup(db)).toBe(groupBefore);

        // Revert restores back to Home (beat 0)
        await useAgentRevertStore.getState().revertAll();
        expect(useTimelineSelectionStore.getState().playheadBeat).toBe(0);

        // Refused while playing
        useIsPlayingStore.setState({ isPlaying: true });
        const whilePlaying = await runAgentCall(
            call("go_to", {
                show: show.id,
                page: encodeId("pg", page2.page.id),
            }),
            tools(),
            signal(),
        );
        expect(whilePlaying.result).toMatchObject({
            ok: false,
            code: "playing",
        });
        useIsPlayingStore.setState({ isPlaying: false });

        // Refuses bare number, missing target, conflicting target, and unknown page id
        const bare = await runAgentCall(
            call("go_to", { show: show.id, page: page2.page.id }),
            tools(),
            signal(),
        );
        expect(bare.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "page",
            expected: "a page id like pg_31",
        });

        const neither = await runAgentCall(
            call("go_to", { show: show.id }),
            tools(),
            signal(),
        );
        expect(neither.result).toMatchObject({
            ok: false,
            code: "invalid_params",
        });

        const both = await runAgentCall(
            call("go_to", {
                show: show.id,
                page: encodeId("pg", page2.page.id),
                beat: 2,
            }),
            tools(),
            signal(),
        );
        expect(both.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "beat",
        });

        const missing = await runAgentCall(
            call("go_to", { show: show.id, page: "pg_999999" }),
            tools(),
            signal(),
        );
        expect(missing.result).toMatchObject({
            ok: false,
            code: "not_found",
            param: "page",
            ids: ["pg_999999"],
        });
    });

    it("go_to sets a time selection, isolates a move and leaves it with fresh context tokens; isolated edits name the way out", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const { run, page2, page2Move, isolate } = await moveOnPage2(db);
        expect(page2.range).toEqual({ start: 9, end: 17 });
        const groupBefore = await getCurrentUndoGroup(db);

        // A range of counts: the start flag and the playhead go there
        const ranged = await run("go_to", {
            range: { start_beat: 9, end_beat: 13 },
        });
        expect(ranged).toMatchObject({
            ok: true,
            current: { beat: 13, start_beat: 9, isolated: false },
        });
        expect(useTimelineSelectionStore.getState().selection).toEqual({
            kind: "range",
            start: 9,
            end: 13,
        });
        expect(resolveContextToken(ranged.context as string).ok).toBe(true);
        expect(
            await run("go_to", { range: { start_beat: 9, end_beat: 9 } }),
        ).toMatchObject({ ok: false, param: "range.end_beat" });
        // Counts 0 and 1 are both the show's start: that range would be Home
        expect(
            await run("go_to", { range: { start_beat: 0, end_beat: 1 } }),
        ).toMatchObject({ ok: false, param: "range.end_beat" });

        // The page's own move, by a performer in it and a count, as the clip menu's Edit move
        const isolated = await run("go_to", isolate);
        expect(isolated).toMatchObject({
            ok: true,
            previous: { isolated: false },
            current: { isolated: true, beat: 17, start_beat: 9 },
        });
        expect(useTimelineSelectionStore.getState().isolation?.timelineId).toBe(
            page2Move.id,
        );
        expect(resolveContextToken(isolated.context as string).ok).toBe(true);

        // Edits are refused while isolated, saying how to leave
        const refused = await run("move_performers", {
            performers: ["m_1"],
            toward: "front",
            steps: 2,
            when: { page: encodeId("pg", page2.page.id) },
        });
        expect(refused).toMatchObject({ ok: false, code: "edit_refused" });
        expect(refused.reason).toContain("isolate set to null");
        expect(
            await run("control_playback", {
                loop: { start_beat: 1, end_beat: 9 },
            }),
        ).toMatchObject({ ok: false, code: "edit_refused", param: "loop" });

        const left = await run("go_to", { isolate: null });
        expect(left).toMatchObject({
            ok: true,
            previous: { isolated: true },
            current: { isolated: false },
        });
        expect(useTimelineSelectionStore.getState().isolation).toBeNull();

        // Revert walks back through leaving, isolating and the range, to Home
        await useAgentRevertStore.getState().revertAll();
        expect(useTimelineSelectionStore.getState().isolation).toBeNull();
        expect(useTimelineSelectionStore.getState().playheadBeat).toBe(0);
        expect(await getCurrentUndoGroup(db)).toBe(groupBefore);

        // Unknown performer, a page with no moves, two targets, and Basic
        expect(
            await run("go_to", {
                isolate: { ...isolate.isolate, performer: "m_9999" },
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "isolate.performer",
            ids: ["m_9999"],
        });
        expect(await run("go_to", { ...isolate, beat: 3 })).toMatchObject({
            ok: false,
            code: "invalid_params",
        });
        useEditorModeStore.setState({ mode: "basic" });
        expect(await run("go_to", isolate)).toMatchObject({
            ok: false,
            code: "expert_only",
        });
        expect(
            await run("go_to", { range: { start_beat: 1, end_beat: 4 } }),
        ).toMatchObject({ ok: false, code: "expert_only" });
    });

    it("control_playback sets the loop's ends, moving the time selection, with a fresh context token; Revert puts the window back", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const { run, page2 } = await moveOnPage2(db);
        const store = useTimelineSelectionStore.getState;
        const loop = { loop: { start_beat: 9, end_beat: 17 } };

        // Playing never moves the window, so its ends wait, with Stop too (it ends playback later)
        useIsPlayingStore.setState({ isPlaying: true });
        for (const args of [loop, { ...loop, action: "stop" }])
            expect(await run("control_playback", args)).toMatchObject({
                ok: false,
                code: "playing",
                param: "loop",
            });
        useIsPlayingStore.setState({ isPlaying: false });

        const result = await run("control_playback", loop);
        expect(result).toMatchObject({
            ok: true,
            previous: { loop: null },
            current: { loop: { start_beat: 9, end_beat: 17 } },
        });
        expect(store().selection).toEqual({ kind: "range", start: 9, end: 17 });
        // The page bridge picks it once pages load
        expect(selectedPageSync.pageToSelect?.id).toBe(page2.page.id);
        expect(resolveContextToken(result.context as string).ok).toBe(true);
        expect(await revertNewest()).toBeNull();
        expect(store()).toMatchObject({
            loop: null,
            selection: { kind: "home" },
            playheadBeat: 0,
        });

        // The same ends from Home still moved the window, so Revert takes it back there
        store().setLoop({ start: 9, end: 17 });
        store().selectHome();
        expect(await run("control_playback", loop)).toMatchObject({ ok: true });
        expect(store().selection).toEqual({ kind: "range", start: 9, end: 17 });
        expect(await revertNewest()).toBeNull();
        expect(store()).toMatchObject({
            loop: { start: 9, end: 17 },
            selection: { kind: "home" },
        });

        // Only in Expert, out of Preview and Edit music
        const refusals = [
            [
                () => useEditorModeStore.setState({ mode: "basic" }),
                "expert_only",
            ],
            [
                () => usePreviewModeStore.setState({ isPreview: true }),
                "read_only_view",
            ],
            [() => useTempoModeStore.setState({ on: true }), "edit_refused"],
        ] as const;
        for (const [enter, code] of refusals) {
            enter();
            expect(await run("control_playback", loop)).toMatchObject({
                ok: false,
                code,
            });
            useEditorModeStore.setState({ mode: "expert" });
            usePreviewModeStore.setState({ isPreview: false });
            useTempoModeStore.setState({ on: false });
        }
    });

    it("go_to changes nothing when the client cancels while it reads the show", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const { show, isolate } = await moveOnPage2(db);
        const { playheadBeat } = useTimelineSelectionStore.getState();
        for (const args of [isolate, { beat: 13 }]) {
            const client = new AbortController();
            const running = runAgentCall(
                call("go_to", { show: show.id, ...args }),
                tools(),
                client.signal,
            );
            client.abort();
            expect((await running).result).toMatchObject({
                ok: false,
                code: "cancelled",
            });
            expect(useTimelineSelectionStore.getState()).toMatchObject({
                isolation: null,
                playheadBeat,
            });
        }
    });

    it("go_to into a move drops the marchers it dims and its Revert goes back only where isolation shows", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const { run, page2Move, isolate } = await moveOnPage2(db);
        const store = useTimelineSelectionStore.getState;
        const [m1, , m3] = await sortedMarchers(db);

        // From nothing selected, with a loop: the dimmed marcher leaves the selection at once
        store().setLoop({ start: 1, end: 9 });
        store().selectNothing();
        setSelectedMarchers([m1!, m3!]);
        const isolated = await run("go_to", isolate);
        expect(getSelectedMarchers().map((m) => m.id)).toEqual([1]);
        expect(resolveContextToken(isolated.context as string).ok).toBe(true);
        // Revert leaves the move for nothing selected, the loop kept
        expect(await revertNewest()).toBeNull();
        expect(store()).toMatchObject({
            isolation: null,
            selection: { kind: "none" },
            loop: { start: 1, end: 9 },
        });

        // Another move over the same counts is another place to go back to
        const other = { id: -1, start: 9, end: 17, marcherIds: new Set([3]) };
        store().setStoredTimelines([page2Move, other]);
        store().isolate(other.id);
        expect(await run("go_to", isolate)).toMatchObject({ ok: true });
        expect(store().isolation?.timelineId).toBe(page2Move.id);
        expect(await revertNewest()).toBeNull();
        expect(store().isolation?.timelineId).toBe(other.id);

        // A range leaves the move and takes the loop along; its Revert puts both back
        expect(
            await run("go_to", { range: { start_beat: 17, end_beat: 25 } }),
        ).toMatchObject({ ok: true });
        expect(store()).toMatchObject({
            isolation: null,
            loop: { start: 17, end: 25 },
        });
        expect(await revertNewest()).toBeNull();
        expect(store()).toMatchObject({
            isolation: { timelineId: other.id },
            loop: { start: 1, end: 9 },
        });

        // Leaving drops the move's plan with it, so the next edit isn't refused as isolated
        useIsolationPlanStore.getState().set({
            timelineId: other.id,
            plan: {} as never,
            members: other.marcherIds,
        });
        expect(await run("go_to", { isolate: null })).toMatchObject({
            ok: true,
            previous: { isolated: true },
            current: { isolated: false },
        });
        expect(useIsolationPlanStore.getState().current).toBeNull();
        expect(isolationRefusal()).toBeUndefined();

        // Its Revert isolates again only where isolation shows, and only a move still there
        const blocked = [
            () => useEditorModeStore.setState({ mode: "basic" }),
            () => usePreviewModeStore.setState({ isPreview: true }),
            () => useTempoModeStore.setState({ on: true }),
        ];
        for (const enter of blocked) {
            enter();
            expect(await revertNewest()).toBe(
                tolgee.t("agents.revert.blocked.isolateMode"),
            );
            expect(store().isolation).toBeNull();
            useEditorModeStore.setState({ mode: "expert" });
            usePreviewModeStore.setState({ isPreview: false });
            useTempoModeStore.setState({ on: false });
        }
        store().setStoredTimelines([page2Move]);
        expect(await revertNewest()).toBe(
            tolgee.t("agents.revert.blocked.moveGone"),
        );
        store().setStoredTimelines([page2Move, other]);
        expect(await revertNewest()).toBeNull();
        expect(store().isolation?.timelineId).toBe(other.id);
    });

    it("go_to a page while a move is isolated keeps the page under the playhead selected", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const { run, pages, page2, isolate } = await moveOnPage2(db);
        const store = useTimelineSelectionStore.getState;
        selectedPageSync.pages = pages;
        expect(await run("go_to", isolate)).toMatchObject({ ok: true });
        store().seek(12);

        // The playhead goes as far toward page 3 as the move allows: page 2's flag
        const page3 = pageFlags(pages)[3]!;
        const toPage3 = await run("go_to", {
            page: encodeId("pg", page3.page.id),
        });
        const page2Id = encodeId("pg", page2.page.id);
        expect(toPage3).toMatchObject({
            ok: true,
            current: { beat: 17, page_id: page2Id, isolated: true },
        });
        expect(useSelectedPageStore.getState().selectedPage?.id).toBe(
            page2.page.id,
        );
    });

    it("a go_to that leaves the playhead where it was shows no from and to in the Revert drawer", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const { run, isolate } = await moveOnPage2(db);
        const newest = () => useAgentRevertStore.getState().entries[0]!;
        await run("go_to", { range: { start_beat: 9, end_beat: 17 } });
        expect(newest()).toMatchObject({ fromValue: 0, toValue: 17 });

        // Isolating the move that ends at the playhead changes the window, not the playhead
        expect(await run("go_to", isolate)).toMatchObject({
            ok: true,
            previous: { beat: 17 },
            current: { beat: 17 },
        });
        expect(useAgentRevertStore.getState().entries).toHaveLength(2);
        expect(newest()).not.toHaveProperty("fromValue");
        expect(newest()).not.toHaveProperty("toValue");
        expect(await revertNewest()).toBeNull();
        expect(useTimelineSelectionStore.getState().isolation).toBeNull();
    });

    it("go_to isolate waits for the timeline to load a move just made, but not forever", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const { show, run, page2Move, isolate } = await moveOnPage2(db);
        const store = useTimelineSelectionStore.getState;
        const find = vi.spyOn(moveEdits, "moveAt");
        const { moveAt } = moveEdits;
        /** Runs `then` a moment after the tool found the move in the show */
        const afterFound = (then: () => void) =>
            find.mockImplementationOnce(async (...args) => {
                const found = await moveAt(...args);
                setTimeout(then, 20);
                return found;
            });

        // The timeline reloads its moves after the edit is written, as React renders
        store().setStoredTimelines([]);
        afterFound(() => {
            store().selectRange(1, 9);
            store().setStoredTimelines([page2Move]);
        });
        expect(await run("go_to", isolate)).toMatchObject({
            ok: true,
            // Where the person was when it isolated, not when the call came in
            previous: { beat: 9, start_beat: 1 },
            current: { isolated: true, beat: 17 },
        });
        await run("go_to", { isolate: null });

        // Playback that starts while it waits is still refused
        store().setStoredTimelines([]);
        afterFound(() => {
            useIsPlayingStore.setState({ isPlaying: true });
            store().setStoredTimelines([page2Move]);
        });
        expect(await run("go_to", isolate)).toMatchObject({
            ok: false,
            code: "playing",
        });
        useIsPlayingStore.setState({ isPlaying: false });

        // So is a drag, which isolating would cancel
        store().setStoredTimelines([]);
        afterFound(() => {
            store().setStoredTimelines([page2Move]);
            store().beginScrub();
        });
        expect(await run("go_to", isolate)).toMatchObject({
            ok: false,
            code: "busy",
        });
        store().endScrub();

        // A move just retimed is still there with its old counts: it waits for the new ones
        store().setStoredTimelines([{ ...page2Move, end: 13 }]);
        afterFound(() => store().setStoredTimelines([page2Move]));
        expect(await run("go_to", isolate)).toMatchObject({
            ok: true,
            current: { isolated: true, start_beat: 9, beat: 17 },
        });
        await run("go_to", { isolate: null });

        // Stopping the call ends the wait
        store().setStoredTimelines([]);
        const stop = new AbortController();
        afterFound(() => stop.abort());
        const stopped = await runAgentCall(
            call("go_to", { show: show.id, ...isolate }),
            tools(),
            stop.signal,
        );
        expect(stopped.result).toMatchObject({ ok: false, code: "cancelled" });
        expect(store().isolation).toBeNull();

        // A timeline that never loads it: an answer, and nothing isolated
        store().setStoredTimelines([{ ...page2Move, end: 13 }]);
        expect(await run("go_to", isolate)).toMatchObject({
            ok: false,
            code: "edit_refused",
            reason: tolgee.t("timeline.errors.notReady"),
        });
        expect(store().isolation).toBeNull();
        find.mockRestore();
    });

    it("Revert puts back both timeline lines and the move selected, not only the range", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const { run, page2Move } = await moveOnPage2(db);
        const store = useTimelineSelectionStore.getState;

        // Nothing selected, with the lines on 1 and 9: behind the loop's start flag, so putting
        // back the playhead alone would swap them
        store().selectRange(1, 9);
        store().selectNothing();
        expect(
            await run("control_playback", {
                loop: { start_beat: 17, end_beat: 25 },
            }),
        ).toMatchObject({ ok: true });
        expect(await revertNewest()).toBeNull();
        expect(store()).toMatchObject({
            startBeat: 1,
            playheadBeat: 9,
            selection: { kind: "none" },
        });

        // A move split off page 2 shares its range: going to the range selects the page's move
        const split = { id: 9999, start: 9, end: 17, marcherIds: new Set([3]) };
        store().setStoredTimelines([page2Move, split]);
        store().selectRange(9, 17, split.id);
        const entries = useAgentRevertStore.getState().entries.length;
        const range = { range: { start_beat: 9, end_beat: 17 } };
        expect(await run("go_to", range)).toMatchObject({ ok: true });
        expect(selectedStoredTimeline(store())?.id).toBe(page2Move.id);
        expect(useAgentRevertStore.getState().entries).toHaveLength(
            entries + 1,
        );
        expect(await revertNewest()).toBeNull();
        expect(selectedStoredTimeline(store())?.id).toBe(split.id);

        // The same move by the same range is no change, so it adds no row
        store().selectRange(9, 17, page2Move.id);
        const before = useAgentRevertStore.getState().entries.length;
        expect(await run("go_to", range)).toMatchObject({ ok: true });
        expect(useAgentRevertStore.getState().entries).toHaveLength(before);
    });

    it("refuses when playback or Basic starts while the show is being read", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const { run, isolate } = await moveOnPage2(db);
        const store = useTimelineSelectionStore.getState;
        const loop = { loop: { start_beat: 9, end_beat: 17 } };
        const read = vi.spyOn(showTiming, "readShowTiming");
        read.mockImplementationOnce(async (...args) => {
            const timing = await readShowTiming(...args);
            useIsPlayingStore.setState({ isPlaying: true });
            return timing;
        });
        expect(await run("control_playback", loop)).toMatchObject({
            ok: false,
            code: "playing",
        });
        expect(store().loop).toBeNull();
        useIsPlayingStore.setState({ isPlaying: false });

        const find = vi.spyOn(moveEdits, "moveAt");
        const { moveAt } = moveEdits;
        find.mockImplementationOnce(async (...args) => {
            useEditorModeStore.setState({ mode: "basic" });
            return await moveAt(...args);
        });
        expect(await run("go_to", isolate)).toMatchObject({
            ok: false,
            code: "expert_only",
        });
        expect(store().isolation).toBeNull();
        read.mockRestore();
        find.mockRestore();
    });

    it("go_to sets ranges and isolates only where they show, but always leaves isolation", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const { run, page2Move, isolate } = await moveOnPage2(db);
        const store = useTimelineSelectionStore.getState;
        const range = { range: { start_beat: 9, end_beat: 13 } };
        const modes = [
            [
                () => useEditorModeStore.setState({ mode: "basic" }),
                "expert_only",
            ],
            [
                () => usePreviewModeStore.setState({ isPreview: true }),
                "read_only_view",
            ],
            [() => useTempoModeStore.setState({ on: true }), "edit_refused"],
        ] as const;
        for (const [enter, code] of modes) {
            enter();
            for (const args of [range, isolate])
                expect(await run("go_to", args)).toMatchObject({
                    ok: false,
                    code,
                });
            store().isolate(page2Move.id);
            expect(await run("go_to", { isolate: null })).toMatchObject({
                ok: true,
                current: { isolated: false },
            });
            useEditorModeStore.setState({ mode: "expert" });
            usePreviewModeStore.setState({ isPreview: false });
            useTempoModeStore.setState({ on: false });
        }
        useIsPlayingStore.setState({ isPlaying: true });
        for (const args of [range, isolate, { isolate: null }])
            expect(await run("go_to", args)).toMatchObject({
                ok: false,
                code: "playing",
            });
    });

    it("show_on_field defaults to highlight without touching selection, and clears on empty list", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const show = showOpened("Fall 2027");
        const marchers = await sortedMarchers(db);
        const [m1, m2, m3] = marchers;
        setSelectedMarchers([m1!]);

        const res = await runAgentCall(
            call("show_on_field", {
                show: show.id,
                performers: [encodeId("m", m2!.id), encodeId("m", m3!.id)],
            }),
            tools(),
            signal(),
        );
        expect(isJsonSafe(res.result)).toBe(true);
        expect(res.result).toMatchObject({
            ok: true,
            mode: "highlight",
            performers: [encodeId("m", m2!.id), encodeId("m", m3!.id)],
        });
        // Person's selection is untouched
        expect(getSelectedMarchers().map((m) => m.id)).toEqual([m1!.id]);
        // Highlight store holds the pointed-at marchers and agent name
        expect(useAgentHighlightStore.getState().highlight).toMatchObject({
            marcherIds: [m2!.id, m3!.id],
            agent: "Claude Desktop",
        });
        // Highlight makes no revert entry
        expect(useAgentRevertStore.getState().entries).toHaveLength(0);

        // Passing an empty array clears the highlight
        const cleared = await runAgentCall(
            call("show_on_field", { show: show.id, performers: [] }),
            tools(),
            signal(),
        );
        expect(cleared.result).toMatchObject({
            ok: true,
            mode: "highlight",
            performers: [],
        });
        expect(useAgentHighlightStore.getState().highlight).toBeNull();
    });

    it("show_on_field in select mode prunes locked and hidden ids, issues a fresh context token, logs Revert, and refuses while playing or mid-drag", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const show = showOpened("Fall 2027");
        const { beats } = await readShowTiming(db);
        const marchers = await sortedMarchers(db);
        const [m1, m2, m3, lockedMarcher] = marchers;
        await setLocked({
            db,
            marcherIds: [lockedMarcher!.id],
            locked: true,
        });

        // Create one locked equipment item and one user-hidden prop item
        const [lockedItem, hiddenProp] = await createItems({
            db,
            newItems: [
                {
                    kind: "equipment",
                    name: "Marimba",
                    locked: true,
                    home: [10, 10],
                    beatId: beats[0]!.id,
                    geometry: { outlineType: "rectangle", width: 2, depth: 1 },
                },
                {
                    kind: "prop",
                    name: "Stage",
                    locked: false,
                    home: [20, 10],
                    beatId: beats[0]!.id,
                    geometry: { outlineType: "rectangle", width: 2, depth: 2 },
                },
            ],
        });
        useUiSettingsStore.setState({
            uiSettings: {
                ...defaultSettings,
                hiddenPropIds: { [propViewKey(hiddenProp!)]: true },
            },
        });
        // Hide m3 via a Visible cue on the first timed beat (count 0 / Home)
        const firstTimedBeat = beats.find((b) => b.duration > 0)!;
        await createCues({
            db,
            newCues: [
                {
                    type: "visible",
                    beatId: firstTimedBeat.id,
                    value: "builtin:visible.off",
                    marcherIds: [m3!.id],
                },
            ],
        });
        // Also ensure legacy section appearance visibility stays compatible
        await createSectionAppearances({
            db,
            newItems: [{ section: m1!.section, visible: true }],
        });

        setSelectedMarchers([m1!]);
        const groupBefore = await getCurrentUndoGroup(db);

        // Select m2 (allowed), lockedItem (locked), hiddenProp (hidden), m3 (Visible cue off)
        const selected = await runAgentCall(
            call("show_on_field", {
                show: show.id,
                mode: "select",
                performers: [
                    encodeId("m", m2!.id),
                    encodeId("m", lockedItem!.marcher_id),
                    encodeId("m", lockedMarcher!.id),
                    encodeId("m", hiddenProp!.marcher_id),
                    encodeId("m", m3!.id),
                ],
            }),
            tools(),
            signal(),
        );
        expect(isJsonSafe(selected.result)).toBe(true);
        expect(selected.result).toMatchObject({
            ok: true,
            mode: "select",
            performers: [encodeId("m", m2!.id)],
            previous: [encodeId("m", m1!.id)],
            pruned: {
                locked: [
                    encodeId("m", lockedItem!.marcher_id),
                    encodeId("m", lockedMarcher!.id),
                ],
                hidden: [
                    encodeId("m", hiddenProp!.marcher_id),
                    encodeId("m", m3!.id),
                ],
            },
        });

        // Selection updated to m2 only, and the returned context token resolves cleanly
        expect(getSelectedMarchers().map((m) => m.id)).toEqual([m2!.id]);
        const token = (selected.result as { context: string }).context;
        expect(token).toMatch(/^cx_/);
        expect(
            resolveContextToken(token, currentContextSnapshot()),
        ).toMatchObject({
            ok: true,
            snapshot: { marcherIds: [m2!.id] },
        });

        // No undo step was created
        expect(await getCurrentUndoGroup(db)).toBe(groupBefore);

        // One-click Revert entry restores previous selection ([m1])
        const entries = useAgentRevertStore.getState().entries;
        expect(entries).toHaveLength(1);
        expect(entries[0]!.category).toBe("selection");
        await useAgentRevertStore.getState().revertEntry(entries[0]!.id);
        expect(getSelectedMarchers().map((m) => m.id)).toEqual([m1!.id]);

        // Refused while playing
        useIsPlayingStore.setState({ isPlaying: true });
        const whilePlaying = await runAgentCall(
            call("show_on_field", {
                show: show.id,
                mode: "select",
                performers: [encodeId("m", m2!.id)],
            }),
            tools(),
            signal(),
        );
        expect(whilePlaying.result).toMatchObject({
            ok: false,
            code: "playing",
        });
        expect(getSelectedMarchers().map((m) => m.id)).toEqual([m1!.id]);
        useIsPlayingStore.setState({ isPlaying: false });

        // Refused mid-drag on the field
        setActiveFieldEditor({
            pressing: vi.fn(() => true),
        } as unknown as FieldEditor);
        const midFieldDrag = await runAgentCall(
            call("show_on_field", {
                show: show.id,
                mode: "select",
                performers: [encodeId("m", m2!.id)],
            }),
            tools(),
            signal(),
        );
        expect(midFieldDrag.result).toMatchObject({
            ok: false,
            code: "busy",
        });
        expect(getSelectedMarchers().map((m) => m.id)).toEqual([m1!.id]);
        setActiveFieldEditor(null);

        // Refused mid-scrub on the timeline
        useTimelineSelectionStore.getState().beginScrub();
        const midScrub = await runAgentCall(
            call("show_on_field", {
                show: show.id,
                mode: "select",
                performers: [encodeId("m", m2!.id)],
            }),
            tools(),
            signal(),
        );
        expect(midScrub.result).toMatchObject({
            ok: false,
            code: "busy",
        });
        useTimelineSelectionStore.getState().endScrub();

        // Unknown id refused with not_found
        const unknown = await runAgentCall(
            call("show_on_field", {
                show: show.id,
                mode: "select",
                performers: ["m_999999"],
            }),
            tools(),
            signal(),
        );
        expect(unknown.result).toMatchObject({
            ok: false,
            code: "not_found",
            param: "performers",
            ids: ["m_999999"],
        });
    });

    it("control_playback refuses play and play_on while already playing without hijacking person playback", async ({
        db,
        marchersAndPages,
    }) => {
        void db;
        void marchersAndPages;
        const show = showOpened("Fall 2027");
        const timeline = useTimelineSelectionStore.getState();
        timeline.selectRange(1, 9);
        timeline.cue(4);
        timeline.setPlayback({ kind: "on" });
        useIsPlayingStore.setState({ isPlaying: true });
        expect(useAgentPlaybackStore.getState().playingAgent).toBeNull();

        // play while person is playing: refused with playing, speed/loop untouched, owner stays null
        const play = await runAgentCall(
            call("control_playback", {
                show: show.id,
                action: "play",
                speed: 0.5,
                loop: true,
            }),
            tools(),
            signal(),
        );
        expect(play.result).toMatchObject({
            ok: false,
            code: "playing",
        });
        expect(useIsPlayingStore.getState().isPlaying).toBe(true);
        expect(useTimelineSelectionStore.getState().cursorBeat).toBe(4);
        expect(usePlaybackSpeedStore.getState().speed).toBe(1);
        expect(useTimelineSelectionStore.getState().loop).toBeNull();
        expect(useAgentPlaybackStore.getState().playingAgent).toBeNull();
        expect(useAgentRevertStore.getState().entries).toHaveLength(0);

        // play_on while person is playing: also refused
        const playOn = await runAgentCall(
            call("control_playback", {
                show: show.id,
                action: "play_on",
            }),
            tools(),
            signal(),
        );
        expect(playOn.result).toMatchObject({
            ok: false,
            code: "playing",
        });
        expect(useAgentPlaybackStore.getState().playingAgent).toBeNull();
        expect(useAgentRevertStore.getState().entries).toHaveLength(0);
    });

    it("control_playback Started playback revert stops an active run, drops when the run ends, and never stops the person's later playback", async ({
        db,
        marchersAndPages,
    }) => {
        void db;
        void marchersAndPages;
        const show = showOpened("Fall 2027");
        useTimelineSelectionStore.getState().selectRange(1, 9);

        // Agent starts playback; clicking Revert while running stops it and drops the row
        const activeStart = await runAgentCall(
            call("control_playback", { show: show.id, action: "play" }),
            tools(),
            signal(),
        );
        expect(activeStart.result).toMatchObject({ ok: true });
        const activeEntry = useAgentRevertStore.getState().entries[0]!;
        expect(activeEntry.labelKey).toBe("agents.revert.playbackStarted");
        expect(
            await useAgentRevertStore.getState().revertEntry(activeEntry.id),
        ).toBe(true);
        expect(useIsPlayingStore.getState().isPlaying).toBe(false);
        expect(useAgentPlaybackStore.getState().playingAgent).toBeNull();
        expect(useAgentRevertStore.getState().entries).toHaveLength(0);

        // Agent starts playback again; ending the run drops the row immediately
        const started = await runAgentCall(
            call("control_playback", { show: show.id, action: "play_on" }),
            tools(),
            signal(),
        );
        expect(started.result).toMatchObject({ ok: true });
        const startEntry = useAgentRevertStore.getState().entries[0]!;
        expect(startEntry.labelKey).toBe("agents.revert.playbackStarted");

        // Person stops playback (or the run ends naturally): row drops instead of staying live
        useIsPlayingStore.setState({ isPlaying: false });
        expect(
            useAgentRevertStore
                .getState()
                .entries.find((e) => e.id === startEntry.id),
        ).toBeUndefined();

        // Person later starts their own playback
        useTimelineSelectionStore.getState().setPlayback({ kind: "on" });
        useIsPlayingStore.setState({ isPlaying: true });
        expect(useAgentPlaybackStore.getState().playingAgent).toBeNull();

        // Neither reverting the dropped id nor calling the old callback stops the person's playback
        expect(
            await useAgentRevertStore.getState().revertEntry(startEntry.id),
        ).toBe(false);
        await startEntry.revert();
        expect(useIsPlayingStore.getState().isPlaying).toBe(true);
    });

    it("control_playback refuses loop in Tempo mode, matches person Play in Basic mode, and reverts base speed when a speed key is held", async ({
        db,
        marchersAndPages,
    }) => {
        void db;
        void marchersAndPages;
        const show = showOpened("Fall 2027");
        useTimelineSelectionStore.getState().selectRange(1, 9);

        // Tempo mode refuses both loop: true and loop: false
        useTempoModeStore.setState({ on: true, loop: { from: 1, to: 9 } });
        const tempoLoopOn = await runAgentCall(
            call("control_playback", { show: show.id, loop: true }),
            tools(),
            signal(),
        );
        expect(tempoLoopOn.result).toMatchObject({
            ok: false,
            code: "edit_refused",
        });
        const tempoLoopOff = await runAgentCall(
            call("control_playback", { show: show.id, loop: false }),
            tools(),
            signal(),
        );
        expect(tempoLoopOff.result).toMatchObject({
            ok: false,
            code: "edit_refused",
        });
        useTempoModeStore.setState({ on: false, loop: null });

        // Basic mode play matches the person's Play (plays on from start flag, not preview)
        useEditorModeStore.setState({ mode: "basic" });
        useTimelineSelectionStore.getState().setStartStays(false);
        useTimelineSelectionStore.getState().selectRange(1, 9);
        const basicPlay = await runAgentCall(
            call("control_playback", { show: show.id, action: "play" }),
            tools(),
            signal(),
        );
        expect(basicPlay.result).toMatchObject({
            ok: true,
            current: {
                playing: true,
                what: { kind: "on" },
            },
        });
        useIsPlayingStore.setState({ isPlaying: false });
        useEditorModeStore.setState({ mode: "expert" });
        useTimelineSelectionStore.getState().setStartStays(true);

        // Speed revert restores base speed (1) even when `]` (faster hold -> 2x effective) was held
        usePlaybackSpeedStore.setState({ speed: 1, held: ["faster"] });
        const sped = await runAgentCall(
            call("control_playback", { show: show.id, speed: 0.5 }),
            tools(),
            signal(),
        );
        expect(sped.result).toMatchObject({
            ok: true,
            previous: { speed: 2 },
            current: { speed: 1 },
        });
        expect(usePlaybackSpeedStore.getState().speed).toBe(0.5);
        const speedEntry = useAgentRevertStore
            .getState()
            .entries.find(
                (e) => e.labelKey === "agents.settingNames.playback_speed",
            )!;
        expect(speedEntry.fromValue).toBe(1);
        expect(speedEntry.toValue).toBe(0.5);
        usePlaybackSpeedStore.setState({ held: [] });
        await useAgentRevertStore.getState().revertEntry(speedEntry.id);
        expect(usePlaybackSpeedStore.getState().speed).toBe(1);
    });

    it("Revert stays live with an error reason when blocked by playback, dragging, or mode, and succeeds once unblocked", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const show = showOpened("Fall 2027");
        const { pages } = await readShowTiming(db);
        const flags = pageFlags(pages);
        const page2 = flags[1]!;
        const marchers = await sortedMarchers(db);
        const [m1, m2] = marchers;
        setSelectedMarchers([m1!]);

        // 1. Selection revert blocked while playing and mid-drag
        await runAgentCall(
            call("show_on_field", {
                show: show.id,
                mode: "select",
                performers: [encodeId("m", m2!.id)],
            }),
            tools(),
            signal(),
        );
        const selEntryId = useAgentRevertStore.getState().entries[0]!.id;

        useIsPlayingStore.setState({ isPlaying: true });
        expect(
            await useAgentRevertStore.getState().revertEntry(selEntryId),
        ).toBe(false);
        const selAfterPlay = useAgentRevertStore
            .getState()
            .entries.find((e) => e.id === selEntryId)!;
        expect(selAfterPlay.reverted).toBe(false);
        expect(selAfterPlay.lastError).toBe("Stop playback first.");
        expect(getSelectedMarchers().map((m) => m.id)).toEqual([m2!.id]);

        useIsPlayingStore.setState({ isPlaying: false });
        setActiveFieldEditor({
            pressing: vi.fn(() => true),
        } as unknown as FieldEditor);
        expect(
            await useAgentRevertStore.getState().revertEntry(selEntryId),
        ).toBe(false);
        const selAfterDrag = useAgentRevertStore
            .getState()
            .entries.find((e) => e.id === selEntryId)!;
        expect(selAfterDrag.reverted).toBe(false);
        expect(selAfterDrag.lastError).toBe(
            "Finish dragging on the field or timeline first.",
        );
        setActiveFieldEditor(null);

        // Once unblocked, Revert succeeds and clears lastError
        expect(
            await useAgentRevertStore.getState().revertEntry(selEntryId),
        ).toBe(true);
        const selDone = useAgentRevertStore
            .getState()
            .entries.find((e) => e.id === selEntryId)!;
        expect(selDone.reverted).toBe(true);
        expect(selDone.lastError).toBeNull();
        expect(getSelectedMarchers().map((m) => m.id)).toEqual([m1!.id]);

        // 2. go_to revert blocked while playing
        await runAgentCall(
            call("go_to", {
                show: show.id,
                page: encodeId("pg", page2.page.id),
            }),
            tools(),
            signal(),
        );
        const goToEntryId = useAgentRevertStore.getState().entries[0]!.id;
        useIsPlayingStore.setState({ isPlaying: true });
        expect(
            await useAgentRevertStore.getState().revertEntry(goToEntryId),
        ).toBe(false);
        expect(
            useAgentRevertStore
                .getState()
                .entries.find((e) => e.id === goToEntryId)!.reverted,
        ).toBe(false);
        expect(useTimelineSelectionStore.getState().playheadBeat).toBe(
            page2.flag,
        );
        useIsPlayingStore.setState({ isPlaying: false });
        expect(
            await useAgentRevertStore.getState().revertEntry(goToEntryId),
        ).toBe(true);
        expect(useTimelineSelectionStore.getState().playheadBeat).toBe(0);

        // 3. loop revert blocked in Edit music mode, Basic mode, Preview, and isolated move (all person-facing reasons)
        useTimelineSelectionStore
            .getState()
            .selectRange(page2.range!.start, page2.range!.end);
        await runAgentCall(
            call("control_playback", { show: show.id, loop: true }),
            tools(),
            signal(),
        );
        const loopEntryId = useAgentRevertStore.getState().entries[0]!.id;
        useTempoModeStore.setState({ on: true });
        expect(
            await useAgentRevertStore.getState().revertEntry(loopEntryId),
        ).toBe(false);
        expect(
            useAgentRevertStore
                .getState()
                .entries.find((e) => e.id === loopEntryId)!,
        ).toMatchObject({
            reverted: false,
            lastError: "Finish editing music to revert the playback loop.",
        });
        useTempoModeStore.setState({ on: false });

        useEditorModeStore.setState({ mode: "basic" });
        expect(
            await useAgentRevertStore.getState().revertEntry(loopEntryId),
        ).toBe(false);
        expect(
            useAgentRevertStore
                .getState()
                .entries.find((e) => e.id === loopEntryId)!,
        ).toMatchObject({
            reverted: false,
            lastError: "Switch to Expert mode to revert the playback loop.",
        });
        useEditorModeStore.setState({ mode: "expert" });

        usePreviewModeStore.setState({ isPreview: true });
        expect(
            await useAgentRevertStore.getState().revertEntry(loopEntryId),
        ).toBe(false);
        expect(
            useAgentRevertStore
                .getState()
                .entries.find((e) => e.id === loopEntryId)!,
        ).toMatchObject({
            reverted: false,
            lastError: "Exit Preview to revert the playback loop.",
        });
        usePreviewModeStore.setState({ isPreview: false });

        expect(
            await useAgentRevertStore.getState().revertEntry(loopEntryId),
        ).toBe(true);
        expect(useTimelineSelectionStore.getState().loop).toBeNull();
    });

    it("show switch drops show-scoped Revert entries while keeping setting entries including playback speed", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const show = showOpened("Show A");
        const { pages } = await readShowTiming(db);
        const flags = pageFlags(pages);
        const page2 = flags[1]!;
        const marchers = await sortedMarchers(db);

        // Record a setting entry (app-wide) plus view, selection, show-scoped playback (loop), and app-wide speed
        recordAgentRevertEntry({
            category: "setting",
            agent: "Claude Desktop",
            madeAt: Date.now(),
            labelKey: "agents.settingNames.facing_arrows",
            fromValue: false,
            toValue: true,
            revert: () => {},
        });
        await runAgentCall(
            call("go_to", {
                show: show.id,
                page: encodeId("pg", page2.page.id),
            }),
            tools(),
            signal(),
        );
        await runAgentCall(
            call("show_on_field", {
                show: show.id,
                mode: "select",
                performers: [encodeId("m", marchers[0]!.id)],
            }),
            tools(),
            signal(),
        );
        await runAgentCall(
            call("control_playback", { show: show.id, loop: true }),
            tools(),
            signal(),
        );
        await runAgentCall(
            call("control_playback", { show: show.id, speed: 0.5 }),
            tools(),
            signal(),
        );
        expect(
            useAgentRevertStore.getState().entries.map((e) => e.category),
        ).toEqual(["setting", "playback", "selection", "view", "setting"]);

        // Opening another show drops loop/selection/view entries and preserves setting entries (including speed)
        showOpened("Show B");
        expect(
            useAgentRevertStore.getState().entries.map((e) => e.labelKey),
        ).toEqual([
            "agents.settingNames.playback_speed",
            "agents.settingNames.facing_arrows",
        ]);
        expect(usePlaybackSpeedStore.getState().speed).toBe(0.5);

        // Closing the show also keeps app-wide setting entries (including speed) and drops show-scoped ones
        recordAgentRevertEntry({
            category: "view",
            agent: "Claude Desktop",
            madeAt: Date.now(),
            labelKey: "agents.revert.goTo",
            revert: () => {},
        });
        showClosed();
        expect(
            useAgentRevertStore.getState().entries.map((e) => e.labelKey),
        ).toEqual([
            "agents.settingNames.playback_speed",
            "agents.settingNames.facing_arrows",
        ]);

        // Reverting the surviving speed entry after show switch restores speed to 1
        const speedEntry = useAgentRevertStore.getState().entries[0]!;
        expect(
            await useAgentRevertStore.getState().revertEntry(speedEntry.id),
        ).toBe(true);
        expect(usePlaybackSpeedStore.getState().speed).toBe(1);
    });

    it("show_on_field prunes performers hidden by legacy section appearances via buildAppearanceSteps", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const show = showOpened("Fall 2027");
        const marchers = await sortedMarchers(db);
        const hiddenSection = marchers[0]!.section;
        const hiddenIds = marchers
            .filter((m) => m.section === hiddenSection)
            .map((m) => m.id);
        const visibleMarcher = marchers.find(
            (m) => m.section !== hiddenSection,
        );
        await createSectionAppearances({
            db,
            newItems: [{ section: hiddenSection, visible: false }],
        });

        const requested = visibleMarcher
            ? [hiddenIds[0]!, visibleMarcher.id]
            : [hiddenIds[0]!];
        const res = await runAgentCall(
            call("show_on_field", {
                show: show.id,
                mode: "select",
                performers: requested.map((id) => encodeId("m", id)),
            }),
            tools(),
            signal(),
        );
        expect(res.result).toMatchObject({
            ok: true,
            performers: visibleMarcher
                ? [encodeId("m", visibleMarcher.id)]
                : [],
            pruned: {
                locked: [],
                hidden: [encodeId("m", hiddenIds[0]!)],
            },
        });
    });
});
