import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { refuse } from "@/commands/runCommand";
import { encodeId, encodeIds } from "../agentIds";
import { withTimelineWriteLock } from "@/db-functions/history";
import {
    newestUndoGroup,
    readStepReport,
    type StepReport,
} from "@/db-functions/historyReport";
import {
    listPlacedSteps,
    locateStep,
    stepInGroup,
    type HistoryActor,
    type PlacedStep,
} from "@/db-functions/historySteps";
import { getItems } from "@/db-functions/items";
import { isBasicMode } from "@/stores/EditorModeStore";
import { isPreviewMode } from "@/stores/PreviewModeStore";
import { getSelectedPage } from "@/stores/SelectedPageStore";
import {
    useTimelineSelectionStore,
    type TimelineEditSelection,
} from "@/stores/TimelineSelectionStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags, type PageFlag } from "@/timeline/timelinePlayhead";
import { currentContextSnapshot, issueContextToken } from "../contextToken";
import { playbackStateSchema, readPlaybackState } from "./sessionTools";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    readResultSchema,
    type AgentToolResult,
    type AgentToolSpec,
} from "../agentTool";

/**
 * The context and history read tools (fork #1600, ADR 0022 §3): `get_context` (what the person has
 * selected, the time selection as pages and counts, the playhead and the mode),
 * `get_recent_changes` (the newest undo steps from anyone, with what each changed) and
 * `describe_step` (one of the agent's own steps). They read only and never open a history step.
 */

const noParams = z.object({}).strict();

const ok = (
    summary: string,
    data: Record<string, unknown>,
): AgentToolResult => ({ ok: true, summary, ...data });

// ---------------------------------------------------------------------------------------------
// The time selection as pages and counts

/** The page fields these tools read: `Page` from `readShowTiming` */
interface TimingPage {
    readonly id: number;
    readonly name: string;
    readonly counts: number;
    readonly order: number;
    readonly beats: readonly { readonly index: number }[];
}

export interface CoveredPage {
    id: number;
    name: string;
    counts: number;
    /** The page's counts the range covers, 1-based and inclusive; 0 to 0 for the first page */
    covered_counts: { from: number; to: number };
    /** Whether the range covers all of the page */
    whole: boolean;
}

export interface PlayheadPlace {
    beat: number;
    /** The page whose box holds the playhead (its flag counts as the page); null past the last */
    page_id: number | null;
    page_name: string | null;
    /** The count in that page, 1 to its counts; 0 on the first page (Home) */
    count: number | null;
}

/**
 * The pages a time selection covers, in show order. A range `[start, end)` covers the counts
 * whose arrival beats are `start + 1` to `end` (the playhead is where movers arrive). Home covers
 * the first page.
 */
export function pagesCovered(
    selection: TimelineEditSelection,
    flags: readonly PageFlag<TimingPage>[],
): CoveredPage[] {
    if (selection.kind === "none") return [];
    if (selection.kind === "home") {
        const first = flags[0];
        return first
            ? [
                  {
                      id: first.page.id,
                      name: first.page.name,
                      counts: first.page.counts,
                      covered_counts: { from: 0, to: 0 },
                      whole: true,
                  },
              ]
            : [];
    }
    const covered: CoveredPage[] = [];
    for (const { page, range } of flags) {
        if (!range) continue;
        if (range.end <= selection.start || range.start >= selection.end)
            continue;
        const from = Math.max(selection.start, range.start) - range.start + 1;
        const to = Math.min(selection.end, range.end) - range.start;
        covered.push({
            id: page.id,
            name: page.name,
            counts: page.counts,
            covered_counts: { from, to },
            whole: selection.start <= range.start && selection.end >= range.end,
        });
    }
    return covered;
}

/** Where the playhead is: its page and count (a flag counts as the end of its page) */
export function playheadPlace(
    beat: number,
    flags: readonly PageFlag<TimingPage>[],
): PlayheadPlace {
    const first = flags[0];
    if (beat <= 0 && first)
        return {
            beat,
            page_id: first.page.id,
            page_name: first.page.name,
            count: 0,
        };
    const flag = flags.find(
        (f) => f.range && f.range.start < beat && beat <= f.range.end,
    );
    if (!flag?.range)
        return { beat, page_id: null, page_name: null, count: null };
    return {
        beat,
        page_id: flag.page.id,
        page_name: flag.page.name,
        count: beat - flag.range.start,
    };
}

// ---------------------------------------------------------------------------------------------
// get_context

/** The time selection as `get_context` returns it: page ids as agents see them */
function timeAsAgentSees(
    time: TimelineEditSelection,
    covered: readonly CoveredPage[],
    playhead: PlayheadPlace,
    isolation: { start: number; end: number } | null,
) {
    return {
        kind: time.kind,
        start_beat: time.kind === "range" ? time.start : null,
        end_beat: time.kind === "range" ? time.end : null,
        pages: covered.map((page) => ({
            ...page,
            id: encodeId("pg", page.id),
        })),
        playhead: {
            ...playhead,
            page_id:
                playhead.page_id === null
                    ? null
                    : encodeId("pg", playhead.page_id),
        },
        isolated_move: isolation
            ? { start_beat: isolation.start, end_beat: isolation.end }
            : null,
    };
}

const coveredPageSchema = z
    .object({
        id: z.string(),
        name: z.string(),
        counts: z.number(),
        covered_counts: z.object({ from: z.number(), to: z.number() }).strict(),
        whole: z.boolean(),
    })
    .strict();

const contextOutput = readResultSchema({
    context: z.string(),
    mode: z.enum(["basic", "expert"]),
    playing: z.boolean(),
    playback: playbackStateSchema,
    preview: z.boolean(),
    selection: z
        .object({
            marcher_ids: z.array(z.string()),
            prop_ids: z.array(z.string()),
        })
        .strict(),
    selected_page: z
        .object({ id: z.string(), name: z.string() })
        .strict()
        .nullable(),
    time: z
        .object({
            kind: z.enum(["home", "range", "none"]),
            start_beat: z.number().nullable(),
            end_beat: z.number().nullable(),
            pages: z.array(coveredPageSchema),
            playhead: z
                .object({
                    beat: z.number(),
                    page_id: z.string().nullable(),
                    page_name: z.string().nullable(),
                    count: z.number().nullable(),
                })
                .strict(),
            isolated_move: z
                .object({ start_beat: z.number(), end_beat: z.number() })
                .strict()
                .nullable(),
        })
        .strict(),
});

function timeSummary(selection: TimelineEditSelection, pages: number): string {
    if (selection.kind === "home")
        return tolgee.t("agents.tools.context.timeHome");
    if (selection.kind === "none")
        return tolgee.t("agents.tools.context.timeNone");
    return tolgee.t("agents.tools.context.timeRange", { count: pages });
}

function contextTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "get_context",
            titleKey: "agents.tools.context.title",
            descriptionKey: "agents.tools.context.description",
            input: jsonSchemaOf(noParams, "input"),
            output: contextOutput,
            readOnly: true,
            idempotent: false,
        }),
        output: contextOutput,
        takesShow: false,
        run: async (args) => {
            const parsed = checkAgentParams(noParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            // Read the person's context first, at once, so the token freezes what is returned
            const snapshot = currentContextSnapshot();
            const timeline = useTimelineSelectionStore.getState();
            const selectedPage = getSelectedPage();
            const [{ pages }, items] = await Promise.all([
                readShowTiming(db),
                getItems({ db }),
            ]);
            const propIds = new Set(items.map((item) => item.marcher_id));
            const flags = pageFlags(pages);
            const covered = pagesCovered(snapshot.time, flags);
            const selection = {
                marcher_ids: encodeIds(
                    "m",
                    snapshot.marcherIds.filter((id) => !propIds.has(id)),
                ),
                prop_ids: encodeIds(
                    "m",
                    snapshot.marcherIds.filter((id) => propIds.has(id)),
                ),
            };
            const playhead = playheadPlace(timeline.playheadBeat, flags);
            const playback = readPlaybackState();
            const count = snapshot.marcherIds.length;
            return {
                result: ok(
                    `${tolgee.t("agents.tools.context.selectionSummary", { count })} ${timeSummary(snapshot.time, covered.length)}`,
                    {
                        context: issueContextToken(snapshot),
                        mode: isBasicMode() ? "basic" : "expert",
                        playing: playback.playing,
                        playback,
                        preview: isPreviewMode(),
                        selection,
                        selected_page: selectedPage
                            ? {
                                  id: encodeId("pg", selectedPage.id),
                                  name: selectedPage.name,
                              }
                            : null,
                        time: timeAsAgentSees(
                            snapshot.time,
                            covered,
                            playhead,
                            timeline.isolation,
                        ),
                    },
                ),
            };
        },
    };
}

// ---------------------------------------------------------------------------------------------
// Steps and their changes

const changesSchema = z.record(
    z.string(),
    z
        .object({
            added: z.number().int(),
            changed: z.number().int(),
            removed: z.number().int(),
        })
        .strict(),
);

const actorSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("person") }).strict(),
    z.object({ kind: z.literal("agent"), name: z.string() }).strict(),
]);

const stepFields = {
    label: z.string().nullable(),
    actor: actorSchema,
    page_id: z.string().nullable(),
    /** True while the step is applied; false once it was undone (Redo would put it back) */
    applied: z.boolean(),
    made_at: z.string(),
    changes: changesSchema.nullable(),
};

const actorOf = (actor: HistoryActor) =>
    actor.kind === "agent"
        ? { kind: "agent" as const, name: actor.name }
        : { kind: "person" as const };

/** What a placed step changed; null when its history rows can't be read */
async function changesOf(placed: {
    stack: PlacedStep["stack"];
    group: number;
}): Promise<StepReport | null> {
    try {
        return await readStepReport(db, placed.stack, placed.group);
    } catch (error) {
        console.error("Reading a step's changes failed", error);
        return null;
    }
}

const stepData = async (placed: PlacedStep) => ({
    label: placed.step.label,
    actor: actorOf(placed.step.actor),
    page_id:
        placed.step.pageId === null ? null : encodeId("pg", placed.step.pageId),
    applied: placed.stack === "undo",
    made_at: new Date(placed.step.madeAt).toISOString(),
    changes: await changesOf(placed),
});

// get_recent_changes

const recentParams = z
    .object({
        limit: z
            .number()
            .int()
            .min(1)
            .max(50)
            .optional()
            .describe(
                "How many steps to list, newest first. 10 when left out.",
            ),
    })
    .strict();

const recentOutput = readResultSchema({
    steps: z.array(z.object(stepFields).strict()),
});

function recentChangesTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "get_recent_changes",
            titleKey: "agents.tools.recentChanges.title",
            descriptionKey: "agents.tools.recentChanges.description",
            input: jsonSchemaOf(recentParams, "input"),
            output: recentOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: recentOutput,
        takesShow: false,
        run: async (args) => {
            const parsed = checkAgentParams(recentParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const limit = parsed.data.limit ?? 10;
            // One moment: no write is half done while the steps and their rows are read
            const steps = await withTimelineWriteLock(async () => {
                const placed = listPlacedSteps().slice(0, limit);
                const read = [];
                for (const step of placed) read.push(await stepData(step));
                return read;
            });
            return {
                result: ok(
                    tolgee.t("agents.tools.recentChanges.summary", {
                        count: steps.length,
                    }),
                    { steps },
                ),
            };
        },
    };
}

// describe_step

const describeParams = z
    .object({
        step: z
            .string()
            .min(1)
            .max(200)
            .describe("The `step` id from the result of one of your changes."),
    })
    .strict();

const describeOutput = readResultSchema({
    ...stepFields,
    /** Whether `undo_my_last_change` can take it back now: applied and the newest step */
    can_undo: z.boolean(),
});

function describeStepTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "describe_step",
            titleKey: "agents.tools.describeStep.title",
            descriptionKey: "agents.tools.describeStep.description",
            input: jsonSchemaOf(describeParams, "input"),
            output: describeOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: describeOutput,
        takesShow: false,
        run: async (args) => {
            const parsed = checkAgentParams(describeParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const described = await withTimelineWriteLock(async () => {
                const location = locateStep(parsed.data.step);
                if (location.where === "unknown") return null;
                const step = stepInGroup(location.where, location.group);
                if (!step) return null;
                const placed = {
                    stack: location.where,
                    group: location.group,
                    step,
                };
                const top =
                    location.where === "undo"
                        ? await newestUndoGroup(db)
                        : null;
                return {
                    ...(await stepData(placed)),
                    can_undo: top === location.group,
                };
            });
            if (!described)
                return {
                    result: refuse(
                        "unknown_step",
                        tolgee.t("agents.refusals.unknownStep"),
                    ),
                };
            return {
                result: ok(
                    tolgee.t(
                        described.applied
                            ? "agents.tools.describeStep.summaryApplied"
                            : "agents.tools.describeStep.summaryUndone",
                    ),
                    described,
                ),
            };
        },
    };
}

/** The context and history read tools, in the order agents see them */
export function contextTools(): AgentToolSpec[] {
    return [contextTool(), recentChangesTool(), describeStepTool()];
}
