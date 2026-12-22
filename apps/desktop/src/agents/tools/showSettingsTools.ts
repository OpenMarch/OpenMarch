import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { queryClient } from "@/global/queryClient";
import { withShowParam } from "@/commands/registry";
import { refuse } from "@/commands/runCommand";
import { MIN_TEMPO_BPM } from "@/global/classes/Beat";
import {
    getWorkspaceSettingsParsed,
    updateWorkspaceSettingsParsed,
} from "@/db-functions/workspaceSettings";
import { workspaceSettingsKeys } from "@/hooks/queries/useWorkspaceSettings";
import { measureKeys } from "@/hooks/queries/useMeasures";
import { invalidatePageQueries } from "@/hooks/queries/usePages";
import { PROTECTED_SETTING_NAMES } from "@/settings/agentSettingsRegistry";
import type { WorkspaceSettings } from "@/settings/workspaceSettings";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import { isPreviewMode } from "@/stores/PreviewModeStore";
import type { SavedPerformerDefaults } from "@/view3d/core/performerDefaults";
import { agentRefusal } from "../agentResults";
import { openShow } from "../openShow";
import {
    recordAgentRevertEntry,
    RevertBlockedError,
    type RevertDisplayValue,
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

/**
 * `configure_show_settings` (council plan 2026-12-11, Structure and checks): the show's own
 * settings from the Show settings dialog (`WorkspaceSettingsModal`): its name and credits, the
 * defaults new pages, measures and tempos start from, the page and measure number offsets, and how
 * performers move by default. They live in the show file's workspace settings, which the person's
 * dialog saves outside undo, so this makes no undo step either: it returns the previous values and
 * logs each change in the Revert drawer, show-scoped (a Revert never writes into another show).
 *
 * Never the mobile production link (`otmProductionId`) or anything that sends to OpenMarch Mobile
 * (owner, binding): the write starts from the stored settings and changes only the keys below, so
 * the link is kept as it is. The music offset in that dialog is an undo step of its own
 * (`tempo_settings`) and isn't here.
 */

const PERFORMER_KEYS = {
    step_off_foot: "stepOffFoot",
    dot_mode: "dotMode",
    direction_change: "directionChange",
    hold_while_band_moves: "holdWhileBandMoves",
    percussion_travel: "percussionTravel",
} as const;

type PerformerKey = keyof typeof PERFORMER_KEYS;

const params = z
    .object({
        show_name: z
            .string()
            .max(200)
            .nullable()
            .optional()
            .describe(
                "The show's name, as the 3D View's video boards and exports show it. Empty or null uses the file name.",
            ),
        designer: z
            .string()
            .max(200)
            .nullable()
            .optional()
            .describe("Who designed the drill; empty or null for none."),
        client: z
            .string()
            .max(200)
            .nullable()
            .optional()
            .describe("Who the show is for; empty or null for none."),
        default_tempo: z
            .number()
            .min(MIN_TEMPO_BPM)
            .max(400)
            .optional()
            .describe("The tempo new counts start at, in beats per minute."),
        default_beats_per_measure: z
            .number()
            .int()
            .min(1)
            .max(64)
            .optional()
            .describe("Beats in a new measure."),
        default_new_page_counts: z
            .number()
            .int()
            .min(1)
            .max(1000)
            .optional()
            .describe("Counts in a new page."),
        page_number_offset: z
            .number()
            .int()
            .min(-10000)
            .max(10000)
            .optional()
            .describe(
                "The first page's number: 0 (the default) numbers pages 0, 1, 2; 1 starts at page 1.",
            ),
        first_page_letter: z
            .string()
            .regex(/^[A-Z]{0,2}$/)
            .nullable()
            .optional()
            .describe(
                "The first page's letter after its number, for a show that opens on a lettered page: A with number 43 names the first pages 43A, 43B. Empty or null for none.",
            ),
        measure_number_offset: z
            .number()
            .int()
            .min(-10000)
            .max(10000)
            .optional()
            .describe("The number the first measure gets."),
        performer_defaults: z
            .object({
                step_off_foot: z.enum(["left", "right"]).nullable().optional(),
                dot_mode: z.enum(["foot", "body"]).nullable().optional(),
                direction_change: z
                    .enum(["corner", "direct"])
                    .nullable()
                    .optional(),
                hold_while_band_moves: z
                    .enum(["stand", "markTime", "highMarkTime"])
                    .nullable()
                    .optional(),
                percussion_travel: z
                    .enum(["crab", "slide"])
                    .nullable()
                    .optional(),
            })
            .strict()
            .optional()
            .describe(
                "How performers move wherever no cue says otherwise, in the 3D View: the foot they step off on, what the dot marks, how they change direction, what a holding performer does while the band moves, and how percussion travels. null goes back to the app's default.",
            ),
    })
    .strict();

type Params = z.infer<typeof params>;

/** A setting the tool changes: its stored key, its dialog label and whether to show its values */
interface Entry {
    readonly param: string;
    readonly read: (s: WorkspaceSettings) => unknown;
    readonly write: (s: WorkspaceSettings, value: unknown) => WorkspaceSettings;
    readonly labelKey: string;
    /** Text the person wrote isn't shown in the drawer as a value */
    readonly showValues: boolean;
}

const topLevel = (
    param: keyof Params,
    key: keyof WorkspaceSettings,
    labelKey: string,
    showValues: boolean,
): Entry => ({
    param,
    read: (s) => s[key] ?? null,
    write: (s, value) => ({
        ...s,
        [key]: value === null || value === "" ? undefined : value,
    }),
    labelKey,
    showValues,
});

const TOP_LEVEL: Record<Exclude<keyof Params, "performer_defaults">, Entry> = {
    show_name: topLevel(
        "show_name",
        "projectName",
        "workspaceSettings.showInfo.projectName",
        false,
    ),
    designer: topLevel(
        "designer",
        "designer",
        "workspaceSettings.showInfo.designer",
        false,
    ),
    client: topLevel(
        "client",
        "client",
        "workspaceSettings.showInfo.client",
        false,
    ),
    default_tempo: topLevel(
        "default_tempo",
        "defaultTempo",
        "workspaceSettings.defaultTempo",
        true,
    ),
    default_beats_per_measure: topLevel(
        "default_beats_per_measure",
        "defaultBeatsPerMeasure",
        "workspaceSettings.defaultBeatsPerMeasure",
        true,
    ),
    default_new_page_counts: topLevel(
        "default_new_page_counts",
        "defaultNewPageCounts",
        "workspaceSettings.defaultNewPageCounts",
        true,
    ),
    page_number_offset: topLevel(
        "page_number_offset",
        "pageNumberOffset",
        "workspaceSettings.pageNumberOffset",
        true,
    ),
    first_page_letter: topLevel(
        "first_page_letter",
        "firstPageLetter",
        "workspaceSettings.firstPageLetter",
        true,
    ),
    measure_number_offset: topLevel(
        "measure_number_offset",
        "measurementOffset",
        "workspaceSettings.measurementOffset",
        true,
    ),
};

const performerEntry = (key: PerformerKey): Entry => {
    const stored = PERFORMER_KEYS[key];
    return {
        param: `performer_defaults.${key}`,
        read: (s) => s.performerDefaults?.[stored] ?? null,
        write: (s, value) => {
            const next: SavedPerformerDefaults = {
                ...(s.performerDefaults ?? {}),
            };
            if (value === null) delete next[stored];
            else (next as Record<string, unknown>)[stored] = value;
            return { ...s, performerDefaults: next };
        },
        labelKey: `workspaceSettings.performer.${stored}.label`,
        showValues: true,
    };
};

/** Each requested setting with the value it gets */
function requested(p: Params): { entry: Entry; value: unknown }[] {
    const out: { entry: Entry; value: unknown }[] = [];
    for (const [param, entry] of Object.entries(TOP_LEVEL)) {
        const value = p[param as keyof typeof TOP_LEVEL];
        if (value === undefined) continue;
        // Blank text means unset, as the dialog stores it
        out.push({
            entry,
            value:
                typeof value === "string" && value.trim() === "" ? null : value,
        });
    }
    for (const [key, value] of Object.entries(p.performer_defaults ?? {}))
        if (value !== undefined)
            out.push({ entry: performerEntry(key as PerformerKey), value });
    return out;
}

const valueSchema = z.union([z.string(), z.number(), z.null()]);

const output = z.discriminatedUnion("ok", [
    z
        .object({
            ok: z.literal(true),
            summary: z.string(),
            show: showSchema,
            /** The requested settings before and after, by parameter path */
            previous: z.record(z.string(), valueSchema),
            current: z.record(z.string(), valueSchema),
            /** The parameter paths whose value changed */
            changed: z.array(z.string()),
        })
        .strict(),
    toolRefusalSchema,
]);

/** A revert-drawer value: numbers and choices, never the person's own text */
const displayed = (
    entry: Entry,
    value: unknown,
): RevertDisplayValue | undefined =>
    entry.showValues &&
    (typeof value === "number" || typeof value === "string" || value === null)
        ? value
        : undefined;

/** Refreshes what reads the settings: the dialog, page names (page offset) and measure numbers */
async function refresh() {
    await queryClient.invalidateQueries({
        queryKey: workspaceSettingsKeys.all(),
    });
    await queryClient.invalidateQueries({ queryKey: measureKeys.all() });
    await invalidatePageQueries(queryClient);
}

/** An `invalid_params` refusal naming `param` and what it takes */
const invalid = (param: string, expected: string) =>
    agentRefusal(
        refuse(
            "invalid_params",
            tolgee.t("commands.refusals.invalidParams", { param }),
            { param, expected },
        ),
    );

/** The parameters this tool takes, for a refusal's `expected` */
const SETTING_PARAMS = [...Object.keys(TOP_LEVEL), "performer_defaults"].join(
    ", ",
);

/**
 * Puts one setting back as it was before the agent changed it, unless it changed again since:
 * then the person's (or another tool's) value stays and the drawer says why. A newer agent change
 * to the same setting reverts first under Revert all (newest first), which leaves `wrote` there.
 */
async function revertSetting(
    entry: Entry,
    was: unknown,
    wrote: unknown,
    showId: string | undefined,
) {
    const blocked = (key: string) => new RevertBlockedError(tolgee.t(key));
    const sameShow = () => openShow()?.id === showId;
    if (!sameShow()) throw blocked("agents.revert.blocked.otherShow");
    if (isPreviewMode()) throw blocked("agents.revert.blocked.previewChange");
    if (getIsPlaying()) throw blocked("agents.revert.blocked.playing");
    const now = await getWorkspaceSettingsParsed({ db });
    // The show may have changed while the settings were read
    if (!sameShow()) throw blocked("agents.revert.blocked.otherShow");
    const value = JSON.stringify(entry.read(now));
    if (value === JSON.stringify(was)) return;
    if (value !== JSON.stringify(wrote))
        throw blocked("agents.revert.blocked.changedSince");
    await updateWorkspaceSettingsParsed({
        db,
        settings: entry.write(now, was),
    });
    await refresh();
}

// eslint-disable-next-line max-lines-per-function -- checks, write, then one Revert entry per change
async function runConfigureShowSettings(
    args: Record<string, unknown>,
    { agent, signal }: AgentToolContext,
): Promise<AgentToolOutput> {
    // Like every edit, and before the parameters (ADR 0022 §4.4): not in Preview, not while playing
    if (isPreviewMode())
        return {
            result: refuse(
                "read_only_view",
                tolgee.t("commands.refusals.readOnlyView"),
            ),
        };
    if (getIsPlaying())
        return {
            result: refuse("playing", tolgee.t("commands.refusals.playing")),
        };
    // The mobile production link and the like are the person's (owner): say so, not just "unknown"
    const asked = Object.keys(args ?? {});
    const protectedKey = asked.find((key) => PROTECTED_SETTING_NAMES.has(key));
    if (protectedKey !== undefined)
        return {
            result: agentRefusal(
                refuse(
                    "invalid_params",
                    tolgee.t("agents.refusals.settingProtected"),
                    {
                        param: protectedKey,
                        expected: `a setting this tool takes: ${SETTING_PARAMS}`,
                    },
                ),
            ),
        };
    const parsed = checkAgentParams(params, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const defaults = parsed.data.performer_defaults;
    if (defaults && Object.keys(defaults).length === 0)
        return {
            result: invalid(
                "performer_defaults",
                `at least one of ${Object.keys(PERFORMER_KEYS).join(", ")}`,
            ),
        };
    const changes = requested(parsed.data);
    if (changes.length === 0)
        return {
            result: invalid(
                "show_name",
                `at least one setting to change: ${SETTING_PARAMS}`,
            ),
        };
    if (signal.aborted)
        return {
            result: refuse(
                "cancelled",
                tolgee.t("commands.refusals.cancelled"),
            ),
        };

    const before = await getWorkspaceSettingsParsed({ db });
    let next = before;
    for (const { entry, value } of changes) next = entry.write(next, value);
    const changed = changes.filter(
        ({ entry }) =>
            JSON.stringify(entry.read(before)) !==
            JSON.stringify(entry.read(next)),
    );
    if (changed.length > 0) {
        await updateWorkspaceSettingsParsed({ db, settings: next });
        await refresh();
    }

    const previous: Record<string, string | number | null> = {};
    const current: Record<string, string | number | null> = {};
    for (const { entry } of changes) {
        previous[entry.param] = entry.read(before) as string | number | null;
        current[entry.param] = entry.read(next) as string | number | null;
    }
    const madeAt = Date.now();
    const showId = openShow()?.id;
    for (const { entry } of changed) {
        const was = entry.read(before);
        const wrote = entry.read(next);
        const fromValue = displayed(entry, was);
        const toValue = displayed(entry, wrote);
        recordAgentRevertEntry({
            category: "show",
            agent,
            madeAt,
            labelKey: entry.labelKey,
            ...(fromValue !== undefined && toValue !== undefined
                ? { fromValue, toValue }
                : {}),
            // Only this setting goes back, read fresh, so a later change to another (or the
            // mobile link) is kept
            revert: () => revertSetting(entry, was, wrote, showId),
        });
    }
    return {
        result: {
            ok: true,
            summary: tolgee.t("agents.tools.configureShowSettings.summary", {
                count: changed.length,
            }),
            previous,
            current,
            changed: changed.map(({ entry }) => entry.param),
        },
    };
}

/** The `configure_show_settings` tool */
export function configureShowSettingsTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "configure_show_settings",
            titleKey: "agents.tools.configureShowSettings.title",
            descriptionKey: "agents.tools.configureShowSettings.description",
            input: withShowParam(jsonSchemaOf(params, "input")),
            output,
            readOnly: false,
            destructive: false,
            idempotent: true,
        }),
        output,
        takesShow: true,
        run: runConfigureShowSettings,
    };
}
