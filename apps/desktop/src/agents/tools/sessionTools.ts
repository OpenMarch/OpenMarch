import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { withShowParam } from "@/commands/registry";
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
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useTempoModeStore } from "@/tempo/tempoModeStore";
import { readShowTiming } from "@/timeline/showTiming";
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

const controlPlaybackParams = z
    .object({
        action: z
            .enum(["play", "play_on", "pause", "stop"])
            .optional()
            .describe(
                'Transport action: "play" triggers Play in the current mode (like Space: playing the current page/window or loop in Expert mode, or playing on from the start flag in Basic mode), "play_on" triggers Play on from the start flag, "pause" pauses where playback is and moves the playhead there, "stop" stops and returns to where playback started. Starting playback is refused if already playing.',
            ),
        loop: z
            .boolean()
            .optional()
            .describe(
                "Turn looping on over the current edit window (Expert mode only, when a page/range is selected and not in Tempo mode) or off.",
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
        })
        .strict(),
    toolRefusalSchema,
]);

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

function validateControlPlaybackLoop(
    loop: boolean | undefined,
): AgentToolOutput | null {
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
        if (!state.isolation && state.selection.kind !== "range") {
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

function applyLoopSetting(loop: boolean): void {
    const state = useTimelineSelectionStore.getState();
    const isOn = state.loop !== null;
    if (loop === isOn) return;
    toggleTimelineLoop();
}

function restoreLoopFromRevert(
    prevLoop: { readonly start: number; readonly end: number } | null,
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
    state.setLoop(prevLoop);
}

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
    startedRunId,
    agent,
    madeAt,
}: {
    previous: AgentPlaybackState;
    current: AgentPlaybackState;
    prevBaseSpeed: number;
    nextBaseSpeed: number;
    prevLoop: { readonly start: number; readonly end: number } | null;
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
    if (prevLoopOn !== nextLoopOn) {
        recordAgentRevertEntry({
            category: "playback",
            agent,
            madeAt,
            labelKey: "agents.revert.playbackLoop",
            fromValue: prevLoopOn,
            toValue: nextLoopOn,
            revert: () => restoreLoopFromRevert(prevLoop),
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
    const prevLoop = useTimelineSelectionStore.getState().loop;

    if (speed !== undefined) usePlaybackSpeedStore.getState().setSpeed(speed);
    if (loop !== undefined) applyLoopSetting(loop);
    const startedRunId = applyPlaybackAction(action, previous.playing, agent);

    const nextBaseSpeed = usePlaybackSpeedStore.getState().speed;
    const current = readPlaybackState();
    recordPlaybackReverts({
        previous,
        current,
        prevBaseSpeed,
        nextBaseSpeed,
        prevLoop,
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
            "The page id to jump to, like pg_31 (from get_show_summary). Selects that page and moves the playhead to its end flag (or Home for the first page). Mutually exclusive with `beat`.",
        ).optional(),
        beat: z
            .number()
            .int()
            .min(0)
            .optional()
            .describe(
                "Whole count (beat index, 0 for Home) to move the playhead to. Mutually exclusive with `page`.",
            ),
    })
    .strict();

const goToPlaceSchema = z
    .object({
        beat: z.number(),
        page_id: z.string().nullable(),
        page_name: z.string().nullable(),
        count: z.number().nullable(),
        start_beat: z.number(),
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

function placeAtBeat(
    beat: number,
    startBeat: number,
    flags: readonly PageFlag<GoToTimingPage>[],
): z.infer<typeof goToPlaceSchema> {
    const first = flags[0];
    if (beat <= 0 && first) {
        return {
            beat,
            page_id: encodeId("pg", first.page.id),
            page_name: first.page.name,
            count: 0,
            start_beat: startBeat,
        };
    }
    const flag = flags.find(
        (f) => f.range && f.range.start < beat && beat <= f.range.end,
    );
    if (!flag?.range) {
        return {
            beat,
            page_id: null,
            page_name: null,
            count: null,
            start_beat: startBeat,
        };
    }
    return {
        beat,
        page_id: encodeId("pg", flag.page.id),
        page_name: flag.page.name,
        count: beat - flag.range.start,
        start_beat: startBeat,
    };
}

function validateGoToArgs(
    args: Record<string, unknown>,
):
    | { readonly page?: number; readonly beat?: number }
    | { readonly refusal: AgentToolOutput } {
    const parsed = checkAgentParams(goToParams, args);
    if ("refusal" in parsed) return { refusal: { result: parsed.refusal } };
    const { page, beat } = parsed.data;
    if (page === undefined && beat === undefined) {
        return {
            refusal: {
                result: agentRefusal(
                    refuse(
                        "invalid_params",
                        tolgee.t("agents.refusals.goToTargetRequired"),
                        {
                            param: "page",
                            expected:
                                "either page (like pg_31) or beat (an integer >= 0)",
                        },
                    ),
                ),
            },
        };
    }
    if (page !== undefined && beat !== undefined) {
        return {
            refusal: {
                result: agentRefusal(
                    refuse(
                        "invalid_params",
                        tolgee.t("agents.refusals.goToTargetConflict"),
                        {
                            param: "beat",
                            expected: "either page or beat, not both",
                        },
                    ),
                ),
            },
        };
    }
    return { page, beat };
}

function moveTimelineToPage(target: PageFlag<GoToTimingPage>): void {
    const store = useTimelineSelectionStore.getState();
    // Follow the same rules as `navigateTimelinePages` and `useTimelinePageBridge`
    if (store.isolation) {
        store.seek(target.flag);
    } else if (target.range) {
        store.selectRange(target.range.start, target.range.end);
        if (store.loop && !isPreviewMode()) {
            store.setLoop({
                start: target.range.start,
                end: target.range.end,
            });
        }
    } else {
        store.selectHome();
    }
    selectPage({ id: target.page.id });
}

function recordGoToRevert({
    previous,
    current,
    prevPlayhead,
    prevSelection,
    prevLoop,
    prevPageId,
    agent,
}: {
    previous: z.infer<typeof goToPlaceSchema>;
    current: z.infer<typeof goToPlaceSchema>;
    prevPlayhead: number;
    prevSelection: ReturnType<
        typeof useTimelineSelectionStore.getState
    >["selection"];
    prevLoop: ReturnType<typeof useTimelineSelectionStore.getState>["loop"];
    prevPageId: number | null;
    agent: string;
}): void {
    if (
        previous.beat === current.beat &&
        previous.start_beat === current.start_beat
    ) {
        return;
    }
    recordAgentRevertEntry({
        category: "view",
        agent,
        madeAt: Date.now(),
        labelKey: "agents.revert.goTo",
        fromValue: previous.beat,
        toValue: current.beat,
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
            const s = useTimelineSelectionStore.getState();
            if (prevSelection.kind === "home") s.selectHome();
            else if (prevSelection.kind === "range")
                s.selectRange(prevSelection.start, prevSelection.end);
            else s.seek(prevPlayhead);
            if (
                prevLoop &&
                !s.isolation &&
                !isPreviewMode() &&
                !isBasicMode()
            ) {
                s.setLoop(prevLoop);
            }
            if (prevPageId !== null) selectPage({ id: prevPageId });
        },
    });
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
    if (signal.aborted) {
        return {
            result: refuse(
                "cancelled",
                tolgee.t("commands.refusals.cancelled"),
            ),
        };
    }

    const { pages } = await readShowTiming(db);
    const flags = pageFlags(pages);
    const store = useTimelineSelectionStore.getState();
    const prevPlayhead = store.playheadBeat;
    const prevSelection = store.selection;
    const prevLoop = store.loop;
    const prevPageId = pageAtPlayhead(pages, prevPlayhead)?.id ?? null;
    const previous = placeAtBeat(prevPlayhead, store.startBeat, flags);

    if (validated.page !== undefined) {
        const target = flags.find((f) => f.page.id === validated.page);
        if (!target) {
            return {
                result: agentRefusal(
                    refuse(
                        "not_found",
                        tolgee.t("commands.refusals.notFound", {
                            param: "page",
                        }),
                        { param: "page", ids: [validated.page] },
                    ),
                    goToParams,
                ),
            };
        }
        moveTimelineToPage(target);
    } else if (validated.beat !== undefined) {
        store.seek(validated.beat);
        const afterSeek = useTimelineSelectionStore.getState();
        const targetPage = pageAtPlayhead(pages, afterSeek.playheadBeat);
        if (targetPage) selectPage({ id: targetPage.id });
    }

    const nextStore = useTimelineSelectionStore.getState();
    const current = placeAtBeat(
        nextStore.playheadBeat,
        nextStore.startBeat,
        flags,
    );
    recordGoToRevert({
        previous,
        current,
        prevPlayhead,
        prevSelection,
        prevLoop,
        prevPageId,
        agent,
    });

    return {
        result: {
            ok: true,
            summary: tolgee.t("agents.tools.goTo.summary", {
                beat: current.beat,
            }),
            previous,
            current,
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
