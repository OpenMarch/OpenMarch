import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { withShowParam } from "@/commands/registry";
import { atSchema, moveAt, performerSchema } from "@/commands/moveEdits";
import type { CommandRefusal } from "@/commands/result";
import { refuse } from "@/commands/runCommand";
import { offFieldAt } from "@/cues/offField";
import { compileShowCues } from "@/cues/showCues";
import { getCues } from "@/db-functions/cues";
import { getFieldPropertiesInTransaction } from "@/db-functions/fieldEdits";
import { getItems } from "@/db-functions/items";
import { getMarcherRowsIncludingItems } from "@/db-functions/marcher";
import { getSectionAppearances } from "@/db-functions/sectionAppearance";
import { getMarcherIdsByTagIdMap, getTagAppearances } from "@/db-functions/tag";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { dbMarcherToMarcher, isPerformer } from "@/global/classes/Marcher";
import {
    buildAppearanceSteps,
    hiddenMarcherIdsAtBeat,
} from "@/services/appearance/appearanceSteps";
import { _calculateMapAllTagAppearanceIdsByPageId } from "@/services/appearance/tagAppearancePages";
import { isBasicMode } from "@/stores/EditorModeStore";
import { getIsPlaying, setIsPlaying } from "@/stores/IsPlayingStore";
import {
    effectivePlaybackSpeed,
    MAX_PLAYBACK_SPEED,
    MIN_PLAYBACK_SPEED,
    usePlaybackSpeedStore,
} from "@/stores/PlaybackSpeedStore";
import { isPreviewMode } from "@/stores/PreviewModeStore";
import {
    getSelectedMarchers,
    setSelectedMarchers,
} from "@/stores/SelectedMarchersStore";
import { selectPage } from "@/stores/SelectedPageStore";
import {
    displayedBeat,
    isMarcherDimmed,
    selectedStoredTimeline,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useTempoModeStore } from "@/tempo/tempoModeStore";
import { readShowTiming } from "@/timeline/showTiming";
import { useIsolationPlanStore } from "@/timeline/timelineIsolationPlan";
import {
    pageAtPlayhead,
    pageFlags,
    type PageFlag,
} from "@/timeline/timelinePlayhead";
import {
    loopBounds,
    pauseTimelinePlayback,
    playTimelineOn,
    stopTimelinePlayback,
    toggleTimelineLoop,
    toggleTimelinePlayback,
} from "@/timeline/timelineTransport";
import { deselectDimmedMarchers } from "@/timeline/useTimelineDimming";
import { isPropHidden } from "@/items/propViewSettings";
import { setAgentHighlight } from "../agentHighlightStore";
import { encodeId, encodeIds, idSchema } from "../agentIds";
import {
    clearAgentPlaybackOwner,
    setAgentPlaybackOwner,
    useAgentPlaybackStore,
} from "../agentPlaybackStore";
import { agentRefusal } from "../agentResults";
import {
    recordAgentRevertEntry,
    removeAgentRevertEntry,
    RevertBlockedError,
} from "../agentRevertStore";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    showSchema,
    toolRefusalSchema,
    type AgentToolContext,
    type AgentToolOutput,
    type AgentToolSpec,
} from "../agentTool";
import { currentContextSnapshot, issueContextToken } from "../contextToken";

/**
 * Session and visibility agent tools (council plan 2026-12-11, step 2; ADR 0022 amendments):
 * - `control_playback`: start/stop/pause playback, toggle loop, and set playback speed through
 *   the app's own timeline transport.
 * - `go_to`: move the playhead and selected page to a page id or beat, refused while playing.
 * - `show_on_field`: draw a temporary field highlight without changing selection (default), or
 *   replace the person's selection (refused while playing or mid-drag, pruning hidden/locked ids,
 *   returning the previous selection and a fresh `context` token, and logging a Revert entry).
 *
 * None of these tools writes to the show file or opens an undo step; state changes are logged in
 * the Revert drawer on `AgentIndicator` so the person can reverse them in one click.
 */

// ---------------------------------------------------------------------------------------------
// Shared playback state snapshot (also used by `get_context`)

export const playbackWhatSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("on") }).strict(),
    z
        .object({
            kind: z.literal("preview"),
            from_beat: z.number(),
            to_beat: z.number(),
            looping: z.boolean(),
        })
        .strict(),
]);

export const playbackStateSchema = z
    .object({
        playing: z.boolean(),
        what: playbackWhatSchema.nullable(),
        loop: z
            .object({
                start_beat: z.number(),
                end_beat: z.number(),
            })
            .strict()
            .nullable(),
        speed: z.number(),
    })
    .strict();

export type AgentPlaybackState = z.infer<typeof playbackStateSchema>;

/** Reads the app's current playback state as agents see it. */
export function readPlaybackState(): AgentPlaybackState {
    const playing = getIsPlaying();
    const timeline = useTimelineSelectionStore.getState();
    const what: AgentPlaybackState["what"] = !playing
        ? null
        : timeline.playback?.kind === "preview"
          ? {
                kind: "preview",
                from_beat: timeline.playback.from,
                to_beat: timeline.playback.to,
                looping: timeline.playback.once !== true,
            }
          : { kind: "on" };

    let loop: AgentPlaybackState["loop"] = null;
    if (!isPreviewMode()) {
        const tempo = useTempoModeStore.getState();
        if (tempo.on) {
            if (tempo.loop && tempo.loop.to > tempo.loop.from) {
                loop = { start_beat: tempo.loop.from, end_beat: tempo.loop.to };
            }
        } else {
            const bounds = loopBounds(timeline);
            if (bounds) {
                loop = { start_beat: bounds.from, end_beat: bounds.to };
            }
        }
    }

    return {
        playing,
        what,
        loop,
        speed: effectivePlaybackSpeed(usePlaybackSpeedStore.getState()),
    };
}

// ---------------------------------------------------------------------------------------------
// control_playback

const beatRangeSchema = z
    .object({
        start_beat: z
            .number()
            .int()
            .min(0)
            .describe("Where it starts: the start flag's whole count."),
        end_beat: z
            .number()
            .int()
            // Counts 0 and 1 are both the show's start (`normalizePlayheadBeat`): a range there is Home
            .min(2)
            .describe("Where it ends: the playhead's whole count, 2 or later."),
    })
    .strict()
    .refine((r) => r.end_beat > r.start_beat, {
        path: ["end_beat"],
        message: "a count after start_beat",
    });

const controlPlaybackParams = z
    .object({
        action: z
            .enum(["play", "play_on", "pause", "stop"])
            .optional()
            .describe(
                'Transport action: "play" triggers Play in the current mode (like Space: playing the current page/window or loop in Expert mode, or playing on from the start flag in Basic mode), "play_on" triggers Play on from the start flag, "pause" pauses where playback is and moves the playhead there, "stop" stops and returns to where playback started. Starting playback is refused if already playing.',
            ),
        loop: z
            .union([z.boolean(), beatRangeSchema])
            .optional()
            .describe(
                "true: loop the current time selection; false: stop looping; or the loop's ends, `{ start_beat, end_beat }`, which the time selection moves to as well (as dragging the loop's ends does). Expert mode only, not in Tempo mode or while a move is isolated; the ends not while playing. Setting the ends returns a fresh `context` token.",
            ),
        speed: z
            .number()
            .finite()
            .min(MIN_PLAYBACK_SPEED)
            .max(MAX_PLAYBACK_SPEED)
            .optional()
            .describe(
                `Playback speed multiplier from ${MIN_PLAYBACK_SPEED} to ${MAX_PLAYBACK_SPEED} (1 is normal speed).`,
            ),
    })
    .strict();

const controlPlaybackOutput = z.discriminatedUnion("ok", [
    z
        .object({
            ok: z.literal(true),
            summary: z.string(),
            show: showSchema,
            previous: playbackStateSchema,
            current: playbackStateSchema,
            context: z
                .string()
                .optional()
                .describe(
                    "With the loop's ends set: a fresh `context` token for the time selection now.",
                ),
        })
        .strict(),
    toolRefusalSchema,
]);

type LoopParam = z.infer<typeof controlPlaybackParams>["loop"];

function stopOrPausePlayback(kind: "pause" | "stop"): void {
    const state = useTimelineSelectionStore.getState();
    if (state.playback) {
        if (kind === "pause") pauseTimelinePlayback(setIsPlaying);
        else stopTimelinePlayback(setIsPlaying);
    } else if (getIsPlaying()) {
        setIsPlaying(false);
    }
    clearAgentPlaybackOwner();
}

function validateControlPlaybackLoop(loop: LoopParam): AgentToolOutput | null {
    if (loop === undefined) return null;
    if (useTempoModeStore.getState().on) {
        return {
            result: refuse(
                "edit_refused",
                tolgee.t("agents.refusals.loopTempoMode"),
            ),
        };
    }
    if (isPreviewMode()) {
        return {
            result: refuse(
                "read_only_view",
                tolgee.t("commands.refusals.readOnlyView"),
            ),
        };
    }
    const state = useTimelineSelectionStore.getState();
    if (loop) {
        if (isBasicMode()) {
            return {
                result: refuse(
                    "expert_only",
                    tolgee.t("commands.refusals.expertOnly", {
                        command: tolgee.t("actions.playback.toggleLoop"),
                    }),
                ),
            };
        }
        // Playing never moves the window (UI-26), so its ends wait until playback has ended
        if (typeof loop === "object" && (getIsPlaying() || state.playback)) {
            return {
                result: refuse(
                    "playing",
                    tolgee.t("commands.refusals.playing"),
                    { param: "loop" },
                ),
            };
        }
        // Its own ends need no time selection, and can't move an isolated move's
        if (typeof loop === "object" && state.isolation) {
            return {
                result: refuse(
                    "edit_refused",
                    tolgee.t("agents.refusals.loopIsolated"),
                    { param: "loop" },
                ),
            };
        }
        if (
            loop === true &&
            !state.isolation &&
            state.selection.kind !== "range"
        ) {
            return {
                result: refuse(
                    "edit_refused",
                    tolgee.t("agents.refusals.loopNeedsRange"),
                ),
            };
        }
        return null;
    }
    if (state.isolation) {
        return {
            result: refuse(
                "edit_refused",
                tolgee.t("agents.refusals.loopIsolated"),
            ),
        };
    }
    return null;
}

function applyLoopSetting(loop: NonNullable<LoopParam>): void {
    const state = useTimelineSelectionStore.getState();
    if (typeof loop === "object") {
        state.setLoop({ start: loop.start_beat, end: loop.end_beat });
        return;
    }
    const isOn = state.loop !== null;
    if (loop === isOn) return;
    toggleTimelineLoop();
}

/** The window a loop's ends moved (UI-26), for its Revert */
interface MovedWindow {
    readonly before: WindowBefore;
    readonly prevPageId: number | null;
}

function restoreLoopFromRevert(
    prevLoop: { readonly start: number; readonly end: number } | null,
    moved: MovedWindow | null,
): void {
    const state = useTimelineSelectionStore.getState();
    if (state.isolation) {
        throw new RevertBlockedError(
            tolgee.t("agents.revert.blocked.isolated"),
        );
    }
    if (useTempoModeStore.getState().on) {
        throw new RevertBlockedError(
            tolgee.t("agents.revert.blocked.editMusic"),
        );
    }
    if (isPreviewMode()) {
        throw new RevertBlockedError(tolgee.t("agents.revert.blocked.preview"));
    }
    if (isBasicMode()) {
        throw new RevertBlockedError(
            tolgee.t("agents.revert.blocked.expertOnly"),
        );
    }
    if (moved) restoreWindow(moved.before, moved.prevPageId, prevLoop);
    else state.setLoop(prevLoop);
}

/** A loop's counts for the Revert drawer, "9–17" */
const loopCounts = (loop: AgentPlaybackState["loop"]): string =>
    loop ? `${loop.start_beat}–${loop.end_beat}` : "";

/** Drops the ephemeral "Started playback" Revert row as soon as its playback run ends. */
function dropWhenPlaybackRunEnds(entryId: string, runId: number): void {
    const dropIfEnded = (): boolean => {
        if (useAgentPlaybackStore.getState().runId === runId) return false;
        removeAgentRevertEntry(entryId);
        return true;
    };
    if (dropIfEnded()) return;
    const unsubscribe = useAgentPlaybackStore.subscribe(() => {
        if (dropIfEnded()) unsubscribe();
    });
}

function recordPlaybackReverts({
    previous,
    current,
    prevBaseSpeed,
    nextBaseSpeed,
    prevLoop,
    moved,
    startedRunId,
    agent,
    madeAt,
}: {
    previous: AgentPlaybackState;
    current: AgentPlaybackState;
    prevBaseSpeed: number;
    nextBaseSpeed: number;
    prevLoop: { readonly start: number; readonly end: number } | null;
    moved: MovedWindow | null;
    startedRunId: number | null;
    agent: string;
    madeAt: number;
}): void {
    if (prevBaseSpeed !== nextBaseSpeed) {
        recordAgentRevertEntry({
            category: "setting",
            agent,
            madeAt,
            labelKey: "agents.settingNames.playback_speed",
            fromValue: prevBaseSpeed,
            toValue: nextBaseSpeed,
            revert: () => {
                usePlaybackSpeedStore.getState().setSpeed(prevBaseSpeed);
            },
        });
    }
    const prevLoopOn = previous.loop !== null;
    const nextLoopOn = current.loop !== null;
    const sameEnds =
        previous.loop?.start_beat === current.loop?.start_beat &&
        previous.loop?.end_beat === current.loop?.end_beat;
    const endsMoved = prevLoopOn && nextLoopOn;
    // Its ends can move the window though they stay (Home with the loop where it was)
    if (
        !sameEnds ||
        (moved &&
            !sameWindow(moved.before, useTimelineSelectionStore.getState()))
    ) {
        recordAgentRevertEntry({
            category: "playback",
            agent,
            madeAt,
            labelKey: "agents.revert.playbackLoop",
            // On or off; its counts when only its ends moved
            fromValue: endsMoved ? loopCounts(previous.loop) : prevLoopOn,
            toValue: endsMoved ? loopCounts(current.loop) : nextLoopOn,
            revert: () => restoreLoopFromRevert(prevLoop, moved),
        });
    }
    if (!previous.playing && current.playing && startedRunId !== null) {
        const entryId = recordAgentRevertEntry({
            category: "playback",
            agent,
            madeAt,
            labelKey: "agents.revert.playbackStarted",
            fromValue: false,
            toValue: true,
            revert: () => {
                const playback = useAgentPlaybackStore.getState();
                if (
                    getIsPlaying() &&
                    playback.playingAgent === agent &&
                    playback.runId === startedRunId
                ) {
                    stopOrPausePlayback("stop");
                }
            },
        });
        dropWhenPlaybackRunEnds(entryId, startedRunId);
    }
}

function applyPlaybackAction(
    action: "play" | "play_on" | "pause" | "stop" | undefined,
    wasPlaying: boolean,
    agent: string,
): number | null {
    if (action === "play") {
        toggleTimelinePlayback({ isPlaying: false, setIsPlaying });
        return !wasPlaying && getIsPlaying()
            ? setAgentPlaybackOwner(agent)
            : null;
    }
    if (action === "play_on") {
        playTimelineOn({ isPlaying: false, setIsPlaying });
        return !wasPlaying && getIsPlaying()
            ? setAgentPlaybackOwner(agent)
            : null;
    }
    if (action === "pause" || action === "stop") {
        stopOrPausePlayback(action);
    }
    return null;
}

async function runControlPlayback(
    args: Record<string, unknown>,
    { agent, signal }: AgentToolContext,
): Promise<AgentToolOutput> {
    const parsed = checkAgentParams(controlPlaybackParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const { action, loop, speed } = parsed.data;
    if (action === undefined && loop === undefined && speed === undefined) {
        return {
            result: agentRefusal(
                refuse(
                    "invalid_params",
                    tolgee.t("agents.refusals.playbackEmpty"),
                    {
                        param: "action",
                        expected: "at least one of action, loop, or speed",
                    },
                ),
            ),
        };
    }
    if ((action === "play" || action === "play_on") && getIsPlaying()) {
        return {
            result: refuse("playing", tolgee.t("commands.refusals.playing")),
        };
    }
    // The loop's ends move the window, and the page with it. Read before the checks, so playback
    // or a mode change during the read is still refused
    const pages =
        loop && typeof loop === "object"
            ? (await readShowTiming(db)).pages
            : null;
    const loopRefusal = validateControlPlaybackLoop(loop);
    if (loopRefusal) return loopRefusal;
    if (signal.aborted) {
        return {
            result: refuse(
                "cancelled",
                tolgee.t("commands.refusals.cancelled"),
            ),
        };
    }

    const previous = readPlaybackState();
    const prevBaseSpeed = usePlaybackSpeedStore.getState().speed;
    const before = useTimelineSelectionStore.getState();
    const moved = pages
        ? {
              before,
              prevPageId:
                  pageAtPlayhead(pages, before.playheadBeat)?.id ?? null,
          }
        : null;

    if (speed !== undefined) usePlaybackSpeedStore.getState().setSpeed(speed);
    if (loop !== undefined) applyLoopSetting(loop);
    if (pages) selectPageAtPlayhead(pages);
    const startedRunId = applyPlaybackAction(action, previous.playing, agent);

    const nextBaseSpeed = usePlaybackSpeedStore.getState().speed;
    const current = readPlaybackState();
    recordPlaybackReverts({
        previous,
        current,
        prevBaseSpeed,
        nextBaseSpeed,
        prevLoop: before.loop,
        moved,
        startedRunId,
        agent,
        madeAt: Date.now(),
    });

    const summaryKey = current.playing
        ? "agents.tools.controlPlayback.summaryPlaying"
        : "agents.tools.controlPlayback.summaryStopped";
    return {
        result: {
            ok: true,
            summary: tolgee.t(summaryKey, { speed: current.speed }),
            previous,
            current,
            ...(typeof loop === "object"
                ? { context: issueContextToken(currentContextSnapshot()) }
                : {}),
        },
    };
}

function controlPlaybackTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "control_playback",
            titleKey: "agents.tools.controlPlayback.title",
            descriptionKey: "agents.tools.controlPlayback.description",
            input: withShowParam(jsonSchemaOf(controlPlaybackParams, "input")),
            output: controlPlaybackOutput,
            readOnly: false,
            destructive: false,
            idempotent: false,
        }),
        output: controlPlaybackOutput,
        takesShow: true,
        run: runControlPlayback,
    };
}

// ---------------------------------------------------------------------------------------------
// go_to

const goToParams = z
    .object({
        page: idSchema(
            "pg",
            "The page id to jump to, like pg_31 (from get_show_summary). Selects that page and moves the playhead to its end flag (or Home for the first page). While a move is isolated, the playhead goes only as far toward it as the move allows, and the page it lands on is selected.",
        ).optional(),
        beat: z
            .number()
            .int()
            .min(0)
            .optional()
            .describe(
                "Whole count (beat index, 0 for Home) to move the playhead to.",
            ),
        range: beatRangeSchema
            .optional()
            .describe(
                "Sets the time selection to these counts, as dragging a range on the timeline does: the start flag on start_beat, the playhead on end_beat. A loop that is on follows it. Expert mode only; ends any isolation.",
            ),
        isolate: z
            .object({ performer: performerSchema, at: atSchema })
            .strict()
            .nullable()
            .optional()
            .describe(
                "Isolates a move (the clip menu's Edit move): the move `performer` is in at `at`, its own before its page's. The window becomes the move, everyone else is dimmed, and position edits are refused until isolation ends. `null` leaves isolation (the isolation bar's Done). Expert mode only.",
            ),
    })
    .strict();

type GoToParams = z.infer<typeof goToParams>;
/** The targets go_to takes, one per call */
const GO_TO_TARGETS = ["page", "beat", "range", "isolate"] as const;

const goToPlaceSchema = z
    .object({
        beat: z.number(),
        page_id: z.string().nullable(),
        page_name: z.string().nullable(),
        count: z.number().nullable(),
        start_beat: z.number(),
        isolated: z.boolean(),
    })
    .strict();

const goToOutput = z.discriminatedUnion("ok", [
    z
        .object({
            ok: z.literal(true),
            summary: z.string(),
            show: showSchema,
            previous: goToPlaceSchema,
            current: goToPlaceSchema,
            context: z
                .string()
                .describe(
                    "A fresh `context` token for the time selection now, for `when` on the next edit.",
                ),
        })
        .strict(),
    toolRefusalSchema,
]);

interface GoToTimingPage {
    readonly id: number;
    readonly name: string;
    readonly counts: number;
    readonly beats: readonly { readonly index: number }[];
}

/** Where the playhead is, as go_to reports it */
function placeNow(
    flags: readonly PageFlag<GoToTimingPage>[],
): z.infer<typeof goToPlaceSchema> {
    const {
        playheadBeat: beat,
        startBeat,
        isolation,
    } = useTimelineSelectionStore.getState();
    const base = { beat, start_beat: startBeat, isolated: isolation !== null };
    const first = flags[0];
    if (beat <= 0 && first) {
        return {
            ...base,
            page_id: encodeId("pg", first.page.id),
            page_name: first.page.name,
            count: 0,
        };
    }
    const flag = flags.find(
        (f) => f.range && f.range.start < beat && beat <= f.range.end,
    );
    if (!flag?.range)
        return { ...base, page_id: null, page_name: null, count: null };
    return {
        ...base,
        page_id: encodeId("pg", flag.page.id),
        page_name: flag.page.name,
        count: beat - flag.range.start,
    };
}

/** A go_to refusal as the agent reads it */
const goToRefusal = (refusal: CommandRefusal): AgentToolOutput => ({
    result: agentRefusal(refusal, goToParams),
});

function validateGoToArgs(
    args: Record<string, unknown>,
): { readonly params: GoToParams } | { readonly refusal: AgentToolOutput } {
    const parsed = checkAgentParams(goToParams, args);
    if ("refusal" in parsed) return { refusal: { result: parsed.refusal } };
    const given = GO_TO_TARGETS.filter((k) => parsed.data[k] !== undefined);
    if (given.length === 1) return { params: parsed.data };
    return {
        refusal: goToRefusal(
            given.length === 0
                ? refuse(
                      "invalid_params",
                      tolgee.t("agents.refusals.goToTargetRequired"),
                      {
                          param: "page",
                          expected: "one of page, beat, range or isolate",
                      },
                  )
                : refuse(
                      "invalid_params",
                      tolgee.t("agents.refusals.goToTargetConflict"),
                      {
                          param: given[1],
                          expected: "only one of page, beat, range or isolate",
                      },
                  ),
        ),
    };
}

function moveTimelineToPage(
    target: PageFlag<GoToTimingPage>,
    pages: Parameters<typeof pageAtPlayhead>[0],
): void {
    const store = useTimelineSelectionStore.getState();
    if (store.isolation) {
        // As `useTimelinePageBridge` does: the playhead goes as far toward the page as the isolated
        // move allows, and the selected page is the one it lands on
        store.seek(target.flag);
        selectPageAtPlayhead(pages);
        return;
    }
    // As `navigateTimelinePages` does
    if (target.range) {
        selectRangeAndLoop(target.range.start, target.range.end);
    } else {
        store.selectHome();
    }
    selectPage({ id: target.page.id });
}

/** The window on `[start, end)`, and the loop with it when it's on (UI-26) */
function selectRangeAndLoop(start: number, end: number): void {
    const store = useTimelineSelectionStore.getState();
    store.selectRange(start, end);
    if (store.loop && !isPreviewMode()) store.setLoop({ start, end });
}

/** Selects the page under the playhead, as the timeline's page bridge does */
function selectPageAtPlayhead(pages: Parameters<typeof pageAtPlayhead>[0]) {
    const page = pageAtPlayhead(
        pages,
        useTimelineSelectionStore.getState().playheadBeat,
    );
    if (page) selectPage({ id: page.id });
}

type TimelineState = ReturnType<typeof useTimelineSelectionStore.getState>;
/** The window a Revert puts back */
type WindowBefore = Pick<
    TimelineState,
    | "startBeat"
    | "playheadBeat"
    | "selection"
    | "loop"
    | "isolation"
    | "windowTimelineId"
    | "storedTimelines"
>;

/**
 * Whether the window is where `before` had it: its lines, its kind, the move isolated and the move
 * selected (several can share one range, UI-25)
 */
const sameWindow = (before: WindowBefore, now: WindowBefore): boolean =>
    before.startBeat === now.startBeat &&
    before.playheadBeat === now.playheadBeat &&
    before.selection.kind === now.selection.kind &&
    before.isolation?.timelineId === now.isolation?.timelineId &&
    selectedStoredTimeline(before)?.id === selectedStoredTimeline(now)?.id;

/**
 * The isolated move's plan goes when isolation does: the editor clears it once React renders,
 * and an agent's next edit must not wait on that (`isolationRefusal`, `editingPositionAt`)
 */
function dropEndedIsolationPlan(): void {
    if (!useTimelineSelectionStore.getState().isolation)
        useIsolationPlanStore.getState().set(null);
}

/**
 * Puts the window back as `before` had it, with the page that was selected, and `loop` (`null`
 * turns it off; left out, the loop stays). Refused where the person couldn't do it themselves.
 */
function restoreWindow(
    before: WindowBefore,
    prevPageId: number | null,
    loop?: WindowBefore["loop"],
): void {
    if (getIsPlaying())
        throw new RevertBlockedError(tolgee.t("agents.revert.blocked.playing"));
    if (isMidDrag())
        throw new RevertBlockedError(
            tolgee.t("agents.revert.blocked.dragging"),
        );
    const store = useTimelineSelectionStore.getState;
    const { selection, playheadBeat, isolation } = before;
    // Isolation is Expert's, and Preview and Edit music don't show it
    if (
        isolation &&
        (isBasicMode() || isPreviewMode() || useTempoModeStore.getState().on)
    )
        throw new RevertBlockedError(
            tolgee.t("agents.revert.blocked.isolateMode"),
        );
    if (
        isolation &&
        !store().storedTimelines?.some((t) => t.id === isolation.timelineId)
    )
        throw new RevertBlockedError(
            tolgee.t("agents.revert.blocked.moveGone"),
        );
    if (isolation) {
        // Back into the move, with the window it leaves to
        store().isolate(isolation.timelineId, isolation.restore);
        // The loop leaving goes back to; isolated, setting it leaves the window
        if (loop !== undefined) store().setLoop(loop);
        store().seek(playheadBeat);
    } else {
        store().exitIsolation();
        // The loop first: in Expert, setting it moves the window to it (UI-26)
        if (loop !== undefined && !isPreviewMode() && !isBasicMode())
            store().setLoop(loop);
        if (selection.kind === "home") store().selectHome();
        else if (selection.kind === "range")
            store().selectRange(
                selection.start,
                selection.end,
                before.windowTimelineId ?? undefined,
            );
        else {
            // Both lines at once: in Expert, `seek` would swap them around the start flag
            store().setLines(before.startBeat, playheadBeat);
            store().selectNothing();
        }
    }
    dropEndedIsolationPlan();
    if (prevPageId !== null) selectPage({ id: prevPageId });
}

function recordGoToRevert({
    previous,
    current,
    before,
    prevPageId,
    agent,
}: {
    previous: z.infer<typeof goToPlaceSchema>;
    current: z.infer<typeof goToPlaceSchema>;
    before: WindowBefore;
    prevPageId: number | null;
    agent: string;
}): void {
    if (sameWindow(before, useTimelineSelectionStore.getState())) return;
    recordAgentRevertEntry({
        category: "view",
        agent,
        madeAt: Date.now(),
        labelKey: "agents.revert.goTo",
        // Isolating, leaving it or a new start flag can leave the playhead where it was
        ...(previous.beat === current.beat
            ? {}
            : { fromValue: previous.beat, toValue: current.beat }),
        // A loop that was on followed the window (UI-26), so it goes back with it
        revert: () =>
            restoreWindow(before, prevPageId, before.loop ?? undefined),
    });
}

/** The refusal when the client has cancelled the call: asked again after each wait */
const cancelledRefusal = (signal: AbortSignal): CommandRefusal | null =>
    signal.aborted
        ? refuse("cancelled", tolgee.t("commands.refusals.cancelled"))
        : null;

type IsolateTarget = NonNullable<GoToParams["isolate"]>;

/** The longest go_to waits for the timeline to load the move to isolate */
const MOVE_LOAD_WAIT_MS = 2_000;

type FoundMove = Exclude<
    Awaited<ReturnType<typeof moveAt>>,
    { refusal: unknown }
>;

/** Whether the timeline shows `move` as the show has it: a retimed one keeps its old counts there */
const isMoveLoaded = ({ id, start, end }: FoundMove): boolean =>
    useTimelineSelectionStore
        .getState()
        .storedTimelines?.some(
            (t) => t.id === id && t.start === start && t.end === end,
        ) === true;

/**
 * Settles once the timeline has loaded `move`, or after `MOVE_LOAD_WAIT_MS` or an abort without
 * it. The timeline's moves reload after an edit when React next renders
 * (`useTimelineSelectionHost`), which `timelineResolverSettled` doesn't cover.
 */
function moveLoaded(move: FoundMove, signal: AbortSignal): Promise<void> {
    if (isMoveLoaded(move) || signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
        const finish = () => {
            clearTimeout(timer);
            unsubscribe();
            signal.removeEventListener("abort", finish);
            resolve();
        };
        const timer = setTimeout(finish, MOVE_LOAD_WAIT_MS);
        const unsubscribe = useTimelineSelectionStore.subscribe(() => {
            if (isMoveLoaded(move)) finish();
        });
        signal.addEventListener("abort", finish, { once: true });
    });
}

/** The move `isolate` names, once the timeline has loaded it; a refusal if it doesn't in time */
async function moveToIsolate(
    { performer, at }: IsolateTarget,
    signal: AbortSignal,
): ReturnType<typeof moveAt> {
    const find = async () => {
        const found = await moveAt(db, performer, at);
        if (!("refusal" in found) || !found.refusal.param) return found;
        const { refusal } = found;
        return {
            refusal: { ...refusal, param: `isolate.${refusal.param}` },
        };
    };
    const found = await find();
    if ("refusal" in found) return found;
    await moveLoaded(found, signal);
    if (isMoveLoaded(found) || signal.aborted) return found;
    // An edit or undo during the wait may have changed the move or taken it away
    const now = await find();
    if ("refusal" in now || isMoveLoaded(now)) return now;
    return {
        refusal: refuse("edit_refused", tolgee.t("timeline.errors.notReady")),
    };
}

/** Isolates the move `id`, which `isolate` named; a refusal if it can't */
function applyIsolate(
    id: number,
    isolate: IsolateTarget,
): CommandRefusal | null {
    // Playback, a drag or a mode change may have started while the move was read
    if (getIsPlaying())
        return refuse("playing", tolgee.t("commands.refusals.playing"));
    if (isMidDrag())
        return refuse("busy", tolgee.t("agents.refusals.dragging"));
    const modeRefusal = goToModeRefusal({ isolate });
    if (modeRefusal) return modeRefusal;
    useTimelineSelectionStore.getState().isolate(id);
    if (useTimelineSelectionStore.getState().isolation?.timelineId !== id)
        return refuse("edit_refused", tolgee.t("timeline.errors.notReady"));
    // Dimmed marchers leave the selection now, not when React next renders, so the `context`
    // token go_to returns stays good
    deselectDimmedMarchers();
    return null;
}

/**
 * Basic has no time selection of its own and no isolation (UI-19); Preview only plays; Edit music
 * shows measures, with one playhead and no moves
 */
function goToModeRefusal(params: GoToParams): CommandRefusal | null {
    // Leaving isolation is always fine
    if (params.range === undefined && !params.isolate) return null;
    if (isBasicMode())
        return refuse(
            "expert_only",
            tolgee.t("commands.refusals.expertOnly", {
                command: tolgee.t("agents.tools.goTo.title"),
            }),
            { param: params.range ? "range" : "isolate" },
        );
    if (isPreviewMode())
        return refuse(
            "read_only_view",
            tolgee.t("commands.refusals.readOnlyView"),
        );
    if (useTempoModeStore.getState().on)
        return refuse(
            "edit_refused",
            tolgee.t("agents.refusals.goToTempoMode"),
            { param: params.range ? "range" : "isolate" },
        );
    return null;
}

async function runGoTo(
    args: Record<string, unknown>,
    { agent, signal }: AgentToolContext,
): Promise<AgentToolOutput> {
    if (getIsPlaying()) {
        return {
            result: refuse("playing", tolgee.t("commands.refusals.playing")),
        };
    }
    const validated = validateGoToArgs(args);
    if ("refusal" in validated) return validated.refusal;
    const { params } = validated;
    const modeRefusal = goToModeRefusal(params);
    if (modeRefusal) return goToRefusal(modeRefusal);
    // Before anything is read about where the person is, which may change during the wait
    const move = params.isolate
        ? await moveToIsolate(params.isolate, signal)
        : null;
    if (move && "refusal" in move) return goToRefusal(move.refusal);
    const { pages } = await readShowTiming(db);
    const cancelled = cancelledRefusal(signal);
    if (cancelled) return { result: cancelled };
    const flags = pageFlags(pages);
    const before = useTimelineSelectionStore.getState();
    const prevPageId = pageAtPlayhead(pages, before.playheadBeat)?.id ?? null;
    const previous = placeNow(flags);

    if (params.page !== undefined) {
        const target = flags.find((f) => f.page.id === params.page);
        if (!target) {
            return goToRefusal(
                refuse(
                    "not_found",
                    tolgee.t("commands.refusals.notFound", { param: "page" }),
                    { param: "page", ids: [params.page] },
                ),
            );
        }
        moveTimelineToPage(target, pages);
    } else {
        if (params.beat !== undefined) before.seek(params.beat);
        else if (params.range)
            selectRangeAndLoop(params.range.start_beat, params.range.end_beat);
        else if (params.isolate && move) {
            const refusal = applyIsolate(move.id, params.isolate);
            if (refusal) return goToRefusal(refusal);
        } else before.exitIsolation();
        selectPageAtPlayhead(pages);
    }
    dropEndedIsolationPlan();

    const current = placeNow(flags);
    recordGoToRevert({ previous, current, before, prevPageId, agent });

    return {
        result: {
            ok: true,
            summary: tolgee.t(
                params.isolate
                    ? "agents.tools.goTo.summaryIsolated"
                    : params.isolate === null && previous.isolated
                      ? "agents.tools.goTo.summaryLeftIsolation"
                      : "agents.tools.goTo.summary",
                { beat: current.beat },
            ),
            previous,
            current,
            context: issueContextToken(currentContextSnapshot()),
        },
    };
}

function goToTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "go_to",
            titleKey: "agents.tools.goTo.title",
            descriptionKey: "agents.tools.goTo.description",
            input: withShowParam(jsonSchemaOf(goToParams, "input")),
            output: goToOutput,
            readOnly: false,
            destructive: false,
            idempotent: true,
        }),
        output: goToOutput,
        takesShow: true,
        run: runGoTo,
    };
}

// ---------------------------------------------------------------------------------------------
// show_on_field

const showOnFieldParams = z
    .object({
        performers: z
            .array(idSchema("m", "A marcher or prop id, like m_41."))
            .describe(
                'Marcher or prop ids to highlight or select on the field (like ["m_1", "m_2"]). In "select" mode an empty array clears the selection; in "highlight" mode it clears any active agent highlight.',
            ),
        mode: z
            .enum(["highlight", "select"])
            .optional()
            .describe(
                'Default "highlight": draws a short highlight on the field that clears on the person\'s next click or after a few seconds, without touching their selection. "select" replaces the person\'s selection (refused while playing or mid-drag, prunes hidden/locked ids, returns the previous selection and a fresh `context` token, and logs a Revert entry).',
            ),
    })
    .strict();

const showOnFieldOutput = z.discriminatedUnion("ok", [
    z
        .object({
            ok: z.literal(true),
            summary: z.string(),
            show: showSchema,
            mode: z.enum(["highlight", "select"]),
            performers: z.array(z.string()),
            previous: z.array(z.string()).optional(),
            pruned: z
                .object({
                    locked: z.array(z.string()),
                    hidden: z.array(z.string()),
                })
                .strict()
                .optional(),
            context: z.string().optional(),
        })
        .strict(),
    toolRefusalSchema,
]);

/** Whether the person is mid-drag on the field or scrubbing/dragging a timeline line. */
function isMidDrag(): boolean {
    if (activeFieldEditor()?.pressing() === true) return true;
    const timeline = useTimelineSelectionStore.getState();
    return timeline.scrubbing || timeline.lineDrag !== null;
}

async function addVisibleCueHiddenIds({
    requestedIds,
    performers,
    items,
    timing,
    cues,
    beat,
    hidden,
}: {
    requestedIds: readonly number[];
    performers: ReturnType<typeof dbMarcherToMarcher>[];
    items: Awaited<ReturnType<typeof getItems>>;
    timing: Awaited<ReturnType<typeof readShowTiming>>;
    cues: Awaited<ReturnType<typeof getCues>>;
    beat: number;
    hidden: Set<number>;
}): Promise<void> {
    if (!cues.some((cue) => cue.type === "visible")) return;
    const propIds = new Set(
        items
            .filter((item) => item.kind === "prop")
            .map((item) => item.marcher_id),
    );
    const compiled = compileShowCues(
        performers,
        timing.beats,
        cues,
        [],
        propIds,
    );
    const offAt = offFieldAt(
        { ...compiled, cues, marchers: performers, propIds },
        timing.beats,
    );
    if (!offAt) return;
    for (const id of requestedIds) {
        if (offAt(id, beat)) hidden.add(id);
    }
}

/**
 * Computes which marcher/prop ids are locked or hidden at the beat the field currently shows,
 * matching the field editor and `SelectedMarchersProvider`:
 * - locked performers and items (`marchers.locked`, `items.locked`)
 * - dimmed/locked marchers outside an isolated timeline (`isMarcherDimmed`)
 * - user-hidden props (`UiSettingsStore.hiddenPropIds`)
 * - off-field marchers/props from Visible cues (when `showHiddenOnField` is off)
 * - legacy hidden section or tag appearances via `buildAppearanceSteps` + `hiddenMarcherIdsAtBeat`
 */
async function readLockedAndHiddenIds(
    requestedIds: readonly number[],
    marcherRows: readonly ReturnType<typeof dbMarcherToMarcher>[],
): Promise<{
    readonly locked: ReadonlySet<number>;
    readonly hidden: ReadonlySet<number>;
}> {
    const locked = new Set<number>();
    const hidden = new Set<number>();
    if (requestedIds.length === 0) return { locked, hidden };

    const timeline = useTimelineSelectionStore.getState();
    const beat = displayedBeat(timeline);
    const uiSettings = useUiSettingsStore.getState().uiSettings;
    const hiddenPropIds = uiSettings.hiddenPropIds ?? {};
    const showHiddenOnField = uiSettings.showHiddenOnField === true;

    const [
        items,
        timing,
        cues,
        sectionAppearances,
        tagAppearances,
        marcherIdsByTagId,
        fieldProperties,
    ] = await Promise.all([
        getItems({ db }),
        readShowTiming(db),
        getCues({ db }).catch(() => []),
        getSectionAppearances({ db }),
        getTagAppearances({ db }),
        getMarcherIdsByTagIdMap({ db }),
        getFieldPropertiesInTransaction({ tx: db }),
    ]);

    for (const item of items) {
        if (item.locked) locked.add(item.marcher_id);
        if (isPropHidden(hiddenPropIds, item)) hidden.add(item.marcher_id);
    }
    for (const row of marcherRows)
        if (row.locked && isPerformer(row)) locked.add(row.id);
    for (const id of requestedIds) {
        if (isMarcherDimmed(timeline, id)) locked.add(id);
    }

    const performers = marcherRows.filter(isPerformer);
    if (!showHiddenOnField) {
        await addVisibleCueHiddenIds({
            requestedIds,
            performers,
            items,
            timing,
            cues,
            beat,
            hidden,
        });
    }

    if (timing.pages.length > 0) {
        const steps = buildAppearanceSteps({
            flags: pageFlags(timing.pages).map((f) => ({
                pageId: f.page.id,
                flag: f.flag,
            })),
            marchers: performers,
            sectionAppearances,
            marcherIdsByTagId,
            tagAppearances,
            tagAppearanceIdsByPageId: _calculateMapAllTagAppearanceIdsByPageId({
                tagAppearances,
                pagesInOrder: timing.pages,
            }),
            fieldProperties,
        });
        for (const id of hiddenMarcherIdsAtBeat(steps, beat)) hidden.add(id);
    }

    return { locked, hidden };
}

const sameIdOrder = (a: readonly number[], b: readonly number[]): boolean =>
    a.length === b.length && a.every((id, i) => id === b[i]);

async function applyAgentSelection({
    dedupedIds,
    marcherRows,
    byId,
    agent,
}: {
    dedupedIds: readonly number[];
    marcherRows: readonly ReturnType<typeof dbMarcherToMarcher>[];
    byId: ReadonlyMap<number, ReturnType<typeof dbMarcherToMarcher>>;
    agent: string;
}): Promise<AgentToolOutput> {
    const { locked, hidden } = await readLockedAndHiddenIds(
        dedupedIds,
        marcherRows,
    );
    const prunedLocked: number[] = [];
    const prunedHidden: number[] = [];
    const keptIds: number[] = [];
    for (const id of dedupedIds) {
        if (locked.has(id)) prunedLocked.push(id);
        else if (hidden.has(id)) prunedHidden.push(id);
        else keptIds.push(id);
    }

    const previousMarchers = getSelectedMarchers();
    const previousIds = previousMarchers.map((m) => m.id);
    const nextMarchers = keptIds.map((id) => byId.get(id)!);
    setSelectedMarchers(nextMarchers);

    if (!sameIdOrder(previousIds, keptIds)) {
        const restoreMarchers = [...previousMarchers];
        recordAgentRevertEntry({
            category: "selection",
            agent,
            madeAt: Date.now(),
            labelKey: "agents.revert.selection",
            labelParams: { count: nextMarchers.length },
            revert: () => {
                if (getIsPlaying()) {
                    throw new RevertBlockedError(
                        tolgee.t("agents.revert.blocked.playing"),
                    );
                }
                if (isMidDrag()) {
                    throw new RevertBlockedError(
                        tolgee.t("agents.revert.blocked.dragging"),
                    );
                }
                setSelectedMarchers(restoreMarchers);
            },
        });
    }

    return {
        result: {
            ok: true,
            summary: tolgee.t("agents.tools.showOnField.summarySelect", {
                count: nextMarchers.length,
            }),
            mode: "select",
            performers: encodeIds("m", keptIds),
            previous: encodeIds("m", previousIds),
            pruned: {
                locked: encodeIds("m", prunedLocked),
                hidden: encodeIds("m", prunedHidden),
            },
            context: issueContextToken(currentContextSnapshot()),
        },
    };
}

async function runShowOnField(
    args: Record<string, unknown>,
    { agent, signal }: AgentToolContext,
): Promise<AgentToolOutput> {
    const parsed = checkAgentParams(showOnFieldParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const mode = parsed.data.mode ?? "highlight";
    const dedupedIds = [...new Set(parsed.data.performers)];

    if (mode === "select") {
        if (getIsPlaying()) {
            return {
                result: refuse(
                    "playing",
                    tolgee.t("commands.refusals.playing"),
                ),
            };
        }
        if (isMidDrag()) {
            return {
                result: refuse("busy", tolgee.t("agents.refusals.dragging")),
            };
        }
    }

    if (signal.aborted) {
        return {
            result: refuse(
                "cancelled",
                tolgee.t("commands.refusals.cancelled"),
            ),
        };
    }

    const marcherRows = (await getMarcherRowsIncludingItems({ db })).map(
        dbMarcherToMarcher,
    );
    const byId = new Map(marcherRows.map((m) => [m.id, m]));
    const missing = dedupedIds.filter((id) => !byId.has(id));
    if (missing.length > 0) {
        return {
            result: agentRefusal(
                refuse(
                    "not_found",
                    tolgee.t("commands.refusals.notFound", {
                        param: "performers",
                    }),
                    { param: "performers", ids: missing },
                ),
                showOnFieldParams,
            ),
        };
    }

    if (mode === "highlight") {
        setAgentHighlight(dedupedIds, agent);
        return {
            result: {
                ok: true,
                summary: tolgee.t("agents.tools.showOnField.summaryHighlight", {
                    count: dedupedIds.length,
                }),
                mode: "highlight",
                performers: encodeIds("m", dedupedIds),
            },
        };
    }

    return applyAgentSelection({ dedupedIds, marcherRows, byId, agent });
}

function showOnFieldTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "show_on_field",
            titleKey: "agents.tools.showOnField.title",
            descriptionKey: "agents.tools.showOnField.description",
            input: withShowParam(jsonSchemaOf(showOnFieldParams, "input")),
            output: showOnFieldOutput,
            readOnly: false,
            destructive: false,
            idempotent: true,
        }),
        output: showOnFieldOutput,
        takesShow: true,
        run: runShowOnField,
    };
}

/** The session and visibility tools (`control_playback`, `go_to`, `show_on_field`). */
export function sessionTools(): AgentToolSpec[] {
    return [controlPlaybackTool(), goToTool(), showOnFieldTool()];
}
