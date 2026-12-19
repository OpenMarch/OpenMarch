import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { withShowParam } from "@/commands/registry";
import { agentCommandResultSchema } from "@/commands/result";
import { refuse, runCommand } from "@/commands/runCommand";
import type { AnyCommand } from "@/commands/types";
import {
    removeMarchersCommand,
    verifyListedMarchers,
    type ListedMarcherSnapshot,
    type VerifyListedResult,
} from "@/commands/marchers";
import {
    applyPitPresetCommand,
    applyPitPresetInputSchema,
    planPitPresetForCommand,
    removePropsCommand,
    verifyListedProps,
    verifyPresetExpected,
    type ListedPropSnapshot,
    type PitPresetExpectedSnapshot,
} from "@/commands/props";
import { sectionDisplayName } from "@/components/marcher/sectionDisplayName";
import { getItems } from "@/db-functions/items";
import { getMarchers } from "@/db-functions/marcher";
import { compare, dbMarcherToMarcher } from "@/global/classes/Marcher";
import { isolationRefusal } from "@/commands/when";
import { isBasicMode } from "@/stores/EditorModeStore";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import { isPreviewMode } from "@/stores/PreviewModeStore";
import { pitFamily } from "@/view3d/core/pit/catalog";
import { idSchema } from "../agentIds";
import { createAgentRequest } from "../agentRequestStore";
import { agentRefusal, agentResult } from "../agentResults";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    type AgentToolSpec,
} from "../agentTool";
import { personRequestResultSchema, recheckShowRequest } from "./requestTools";

/**
 * Person-confirmed destructive removal tools (`remove_marchers`, `remove_props`, and
 * `apply_pit_preset` when replacing an existing preset):
 * Removing performers, props, or front ensemble equipment deletes their positions, outlines, paths,
 * cues, and holds from every page of the show, so removals require explicit confirmation on the
 * non-modal destructive request card (`requiresPerson`, `createAgentRequest`, fork #1649 / #1505).
 *
 * `remove_marchers`, `remove_props`, `delete_moves` and `delete_pages` (`moveTools.ts`) share
 * `createRemoveConfirmTool`, while `apply_pit_preset`
 * runs directly on a purely additive first apply and switches to the same destructive card pattern
 * whenever applying would remove or replace anything.
 */

const removeConfirmOutput = personRequestResultSchema();

interface CardCopy {
    readonly titleKey: string;
    readonly detailKey: string;
    readonly confirmLabelKey: string;
}

const idsFieldSchema = (uniqueMessage: string, description: string) =>
    z
        .array(idSchema("m"))
        .min(1)
        .max(500)
        .refine((ids) => new Set(ids).size === ids.length, {
            message: uniqueMessage,
        })
        .describe(description);

interface RemoveConfirmConfig<
    K extends string,
    TSnapshot extends { readonly id: number },
> {
    readonly toolName: string;
    readonly paramKey: K;
    /** `paramKey`'s ids, and any other choices the command takes as given */
    readonly params: z.ZodType<Record<K, number[]>>;
    readonly titleKey: string;
    readonly descriptionKey: string;
    readonly waitingSummaryKey: string;
    readonly listChangedKey: string;
    readonly blockedChangedKey: string;
    readonly command: AnyCommand;
    readonly loadSnapshots: (
        ids: readonly number[],
        schema: z.ZodType,
        input: Record<K, number[]>,
    ) => Promise<
        | { readonly snapshots: TSnapshot[] }
        | { readonly refusal: ReturnType<typeof agentRefusal> }
    >;
    readonly verifySnapshots: (
        snapshots: readonly TSnapshot[],
        input: Record<K, number[]>,
    ) => Promise<VerifyListedResult>;
    /** The card's line for one snapshot, or a line and the lines under it */
    readonly formatLine: (snapshot: TSnapshot) => string | string[];
    readonly cardCopy: (
        snapshots: readonly TSnapshot[],
        input: Record<K, number[]>,
    ) => CardCopy;
}

function checkRemovePreconditions(
    show: { readonly id: string } | null,
    expertOnly?: { readonly titleKey: string },
) {
    if (!show) {
        return refuse("no_show_open", tolgee.t("agents.refusals.noShowOpen"));
    }
    if (expertOnly && isBasicMode())
        return refuse(
            "expert_only",
            tolgee.t("commands.refusals.expertOnly", {
                command: tolgee.t(expertOnly.titleKey),
            }),
        );
    if (isPreviewMode()) {
        return refuse(
            "read_only_view",
            tolgee.t("commands.refusals.readOnlyView"),
        );
    }
    if (getIsPlaying()) {
        return refuse("playing", tolgee.t("commands.refusals.playing"));
    }
    return null;
}

async function recheckRemoveSnapshots<
    K extends string,
    TSnapshot extends { readonly id: number },
>(
    config: RemoveConfirmConfig<K, TSnapshot>,
    showId: string,
    snapshots: readonly TSnapshot[],
    input: Record<K, number[]>,
) {
    const showBlocked = recheckShowRequest(showId, {
        disallowPlaying: true,
        disallowPreview: true,
    });
    if (showBlocked) return showBlocked;

    const check = await config.verifySnapshots(snapshots, input);
    if (!check.ok) {
        return {
            refusal: agentRefusal(
                refuse(
                    check.reason === "missing" ? "not_found" : "stale_revision",
                    tolgee.t(config.listChangedKey),
                    { param: config.paramKey, ids: check.ids },
                ),
                config.params,
            ),
            personMessage: tolgee.t(config.blockedChangedKey),
        };
    }
    // Then the write's own checks, as a dry run: Expert only, isolation, a locked prop
    const dry = await runCommand(
        config.command,
        commandParams(config, snapshots, input),
        { surface: "agent", db, dryRun: true },
    );
    if (dry.result.ok) return null;
    return {
        refusal: agentRefusal(dry.result, config.params),
        personMessage: tolgee.t(
            isolationRefusal()
                ? "agents.request.blocked.isolated"
                : (BLOCKED_BY_CODE[dry.result.code] ??
                      config.blockedChangedKey),
        ),
    };
}

/** What the person reads when approving can't run, by the write's refusal */
const BLOCKED_BY_CODE: Partial<Record<string, string>> = {
    expert_only: "agents.request.blocked.expertOnly",
    locked: "agents.request.blocked.locked",
};

/** The command's parameters for the card's list: exactly the listed ids, checked as listed */
const commandParams = <K extends string, TSnapshot extends { id: number }>(
    config: RemoveConfirmConfig<K, TSnapshot>,
    snapshots: readonly TSnapshot[],
    input: Record<K, number[]>,
) => ({
    ...input,
    [config.paramKey]: snapshots.map((s) => s.id),
    expected: snapshots,
});

async function runRemoveConfirm<
    K extends string,
    TSnapshot extends { readonly id: number },
>(
    config: RemoveConfirmConfig<K, TSnapshot>,
    args: Record<string, unknown>,
    agent: string,
    requester: string,
    show: { readonly id: string } | null,
) {
    const parsed = checkAgentParams(config.params, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const blocked = checkRemovePreconditions(
        show,
        config.command.expertOnly === true ? config : undefined,
    );
    if (blocked) return { result: blocked };

    const input = parsed.data;
    const loaded = await config.loadSnapshots(
        input[config.paramKey],
        config.params,
        input,
    );
    if ("refusal" in loaded) return { result: loaded.refusal };
    const { snapshots } = loaded;
    const count = snapshots.length;
    const copy = config.cardCopy(snapshots, input);

    const created = createAgentRequest({
        tool: config.toolName,
        agent,
        requester,
        titleKey: copy.titleKey,
        titleParams: { count },
        detailKey: copy.detailKey,
        detailParams: { count },
        detailItems: snapshots.flatMap(config.formatLine),
        confirmLabelKey: copy.confirmLabelKey,
        confirmLabelParams: { count },
        destructive: true,
        recheck: () =>
            recheckRemoveSnapshots(config, show!.id, snapshots, input),
        execute: async () => {
            const outcome = await runCommand(
                config.command,
                commandParams(config, snapshots, input),
                { surface: "agent", agent, db },
            );
            return agentResult(outcome.result, config.command.params);
        },
    });

    if (!created.ok) return { result: created.refusal };
    return {
        result: {
            ok: true,
            status: "waiting_for_person",
            request_id: created.id,
            summary: tolgee.t(config.waitingSummaryKey, { count }),
        },
    };
}

export function createRemoveConfirmTool<
    K extends string,
    TSnapshot extends { readonly id: number },
>(config: RemoveConfirmConfig<K, TSnapshot>): AgentToolSpec {
    return {
        listing: listingOf({
            name: config.toolName,
            titleKey: config.titleKey,
            descriptionKey: config.descriptionKey,
            input: withShowParam(jsonSchemaOf(config.params, "input")),
            output: removeConfirmOutput,
            readOnly: false,
            destructive: true,
            idempotent: false,
        }),
        output: removeConfirmOutput,
        takesShow: true,
        requiresPerson: true,
        run: (args, { agent, requester, show }) =>
            runRemoveConfirm(config, args, agent, requester, show),
    };
}

// ---------------------------------------------------------------------------------------------
// remove_marchers

/** Formats one performer line on the confirmation card (drill number, optional name, section). */
export function formatRemoveMarcherLine(m: ListedMarcherSnapshot): string {
    const drillNumber = `${m.drill_prefix}${m.drill_order}`;
    const section = sectionDisplayName(m.section, tolgee.t);
    const name = m.name?.trim();
    return name
        ? `${drillNumber} · ${name} (${section})`
        : `${drillNumber} · ${section}`;
}

export function removeMarchersTool(): AgentToolSpec {
    return createRemoveConfirmTool<"marchers", ListedMarcherSnapshot>({
        toolName: "remove_marchers",
        paramKey: "marchers",
        params: z
            .object({
                marchers: idsFieldSchema(
                    "each marcher once",
                    "The marchers (performers) to remove, by id like m_41 (list_marchers gives them). Removing performers removes their positions, paths, cues, and holds on every page and requires the person's confirmation.",
                ),
            })
            .strict(),
        titleKey: "agents.tools.removeMarchers.title",
        descriptionKey: "agents.tools.removeMarchers.description",
        waitingSummaryKey: "agents.tools.removeMarchers.waiting",
        listChangedKey: "agents.tools.removeMarchers.listChanged",
        blockedChangedKey: "agents.request.blocked.marchersChanged",
        command: removeMarchersCommand,
        loadSnapshots: async (marcherIds, schema) => {
            const performers = await getMarchers({ db });
            const byId = new Map(performers.map((m) => [m.id, m]));
            const missing = marcherIds.filter((id) => !byId.has(id));
            if (missing.length > 0) {
                return {
                    refusal: agentRefusal(
                        refuse(
                            "not_found",
                            tolgee.t("agents.tools.removeMarchers.notFound"),
                            { param: "marchers", ids: missing },
                        ),
                        schema,
                    ),
                };
            }
            const snapshots: ListedMarcherSnapshot[] = marcherIds
                .map((id) => dbMarcherToMarcher(byId.get(id)!))
                .sort(compare)
                .map((m) => ({
                    id: m.id,
                    drill_prefix: m.drill_prefix,
                    drill_order: m.drill_order,
                    name: m.name ?? null,
                    section: m.section,
                }));
            return { snapshots };
        },
        verifySnapshots: (snapshots) => verifyListedMarchers(db, snapshots),
        formatLine: formatRemoveMarcherLine,
        cardCopy: () => ({
            titleKey: "agents.request.removeMarchers.title",
            detailKey: "agents.request.removeMarchers.detail",
            confirmLabelKey: "agents.request.removeMarchers.confirm",
        }),
    });
}

// ---------------------------------------------------------------------------------------------
// remove_props

/** Formats one prop or piece of equipment on the confirmation card (drill number, name, kind). */
export function formatRemovePropLine(p: ListedPropSnapshot): string {
    const drillNumber = `${p.drill_prefix}${p.drill_order}`;
    const family = p.kind === "equipment" ? pitFamily(p.model) : null;
    const category =
        p.kind === "equipment"
            ? family
                ? tolgee.t(family.labelKey)
                : tolgee.t("frontEnsemble.list.equipment")
            : p.surface_type
              ? tolgee.t(`props.surface.${p.surface_type}`)
              : tolgee.t("props.title");
    const name = p.name?.trim();
    return name
        ? `${drillNumber} · ${name} (${category})`
        : `${drillNumber} · ${category}`;
}

export function removePropsTool(): AgentToolSpec {
    return createRemoveConfirmTool<"props", ListedPropSnapshot>({
        toolName: "remove_props",
        paramKey: "props",
        params: z
            .object({
                props: idsFieldSchema(
                    "each prop once",
                    "The props or front ensemble equipment to remove, by id like m_41 (list_props gives them). Removing them deletes their positions, outlines, paths, cues, and holds on every page and requires the person's confirmation.",
                ),
            })
            .strict(),
        titleKey: "agents.tools.removeProps.title",
        descriptionKey: "agents.tools.removeProps.description",
        waitingSummaryKey: "agents.tools.removeProps.waiting",
        listChangedKey: "agents.tools.removeProps.listChanged",
        blockedChangedKey: "agents.request.blocked.propsChanged",
        command: removePropsCommand,
        loadSnapshots: async (propIds, schema) => {
            const items = await getItems({ db });
            const byId = new Map(items.map((item) => [item.marcher_id, item]));
            const missing = propIds.filter((id) => !byId.has(id));
            if (missing.length > 0) {
                return {
                    refusal: agentRefusal(
                        refuse(
                            "not_found",
                            tolgee.t("agents.tools.removeProps.notFound"),
                            { param: "props", ids: missing },
                        ),
                        schema,
                    ),
                };
            }
            const snapshots: ListedPropSnapshot[] = propIds
                .map((id) => byId.get(id)!)
                .sort((a, b) =>
                    compare(
                        dbMarcherToMarcher(a.marcher),
                        dbMarcherToMarcher(b.marcher),
                    ),
                )
                .map((item) => ({
                    id: item.marcher_id,
                    drill_prefix: item.marcher.drill_prefix,
                    drill_order: item.marcher.drill_order,
                    name: item.marcher.name ?? null,
                    kind: item.kind,
                    surface_type: item.surface_type ?? null,
                    model: item.model ?? null,
                }));
            return { snapshots };
        },
        verifySnapshots: (snapshots) => verifyListedProps(db, snapshots),
        formatLine: formatRemovePropLine,
        cardCopy: (snapshots) => {
            const allProps = snapshots.every((s) => s.kind === "prop");
            const allEquipment = snapshots.every((s) => s.kind === "equipment");
            const titleKey = allProps
                ? "agents.request.removeProps.titleProps"
                : allEquipment
                  ? "agents.request.removeProps.titleEquipment"
                  : "agents.request.removeProps.titleMixed";
            return {
                titleKey,
                detailKey: "agents.request.removeProps.detail",
                confirmLabelKey: "agents.request.removeProps.confirm",
            };
        },
    });
}

// ---------------------------------------------------------------------------------------------
// apply_pit_preset

function presetCardDetailKey(
    removedPerformers: number,
    movedPerformers: number,
): string {
    if (removedPerformers > 0)
        return "agents.request.applyPitPreset.detailWithRemovals";
    if (movedPerformers > 0)
        return "agents.request.applyPitPreset.detailWithMoves";
    return "agents.request.applyPitPreset.detailItemsOnly";
}

function formatPresetDetailItems(
    expected: PitPresetExpectedSnapshot,
): string[] {
    return [
        ...expected.items.map((item) =>
            tolgee.t("agents.request.applyPitPreset.removeItem", {
                item: formatRemovePropLine(item),
            }),
        ),
        ...expected.removedPerformers.map((performer) =>
            tolgee.t("agents.request.applyPitPreset.removePerformer", {
                performer: formatRemoveMarcherLine(performer),
            }),
        ),
        ...expected.movedPerformers.map((performer) =>
            tolgee.t("agents.request.applyPitPreset.movePerformer", {
                performer: formatRemoveMarcherLine(performer),
            }),
        ),
    ];
}

async function recheckPitPreset(
    showId: string,
    input: z.infer<typeof applyPitPresetInputSchema>,
    expected: PitPresetExpectedSnapshot,
) {
    const showBlocked = recheckShowRequest(showId, {
        disallowPlaying: true,
        disallowPreview: true,
    });
    if (showBlocked) return showBlocked;
    const now = await planPitPresetForCommand(input, db);
    const refusal =
        "refusal" in now
            ? now.refusal
            : verifyPresetExpected(now.impact, expected);
    if (!refusal) return null;
    return {
        refusal: agentRefusal(refusal, applyPitPresetInputSchema),
        personMessage: tolgee.t("agents.request.blocked.presetChanged"),
    };
}

function requestPitPresetConfirmation(
    input: z.infer<typeof applyPitPresetInputSchema>,
    expected: PitPresetExpectedSnapshot,
    agent: string,
    requester: string,
    showId: string,
) {
    const { items, removedPerformers, movedPerformers } = expected;
    const sizeLabel = tolgee.t(`frontEnsemble.presets.${input.size}`);
    const created = createAgentRequest({
        tool: "apply_pit_preset",
        agent,
        requester,
        titleKey: "agents.request.applyPitPreset.title",
        titleParams: { size: sizeLabel },
        detailKey: presetCardDetailKey(
            removedPerformers.length,
            movedPerformers.length,
        ),
        detailParams: {
            items: items.length,
            performers: removedPerformers.length,
            moved: movedPerformers.length,
        },
        detailItems: formatPresetDetailItems(expected),
        confirmLabelKey: "agents.request.applyPitPreset.confirm",
        destructive: true,
        recheck: () => recheckPitPreset(showId, input, expected),
        execute: async () => {
            const outcome = await runCommand(
                applyPitPresetCommand,
                { ...input, expected },
                { surface: "agent", agent, db },
            );
            return agentResult(outcome.result, applyPitPresetCommand.params);
        },
    });
    if (!created.ok) return { result: created.refusal };
    return {
        result: {
            ok: true,
            status: "waiting_for_person",
            request_id: created.id,
            summary: tolgee.t("agents.tools.applyPitPreset.waiting", {
                size: sizeLabel,
                items: items.length,
                performers: removedPerformers.length,
                moved: movedPerformers.length,
            }),
        },
    };
}

async function runApplyPitPresetTool(
    args: Record<string, unknown>,
    agent: string,
    requester: string,
    signal: AbortSignal,
    show: { readonly id: string } | null,
) {
    const parsed = checkAgentParams(applyPitPresetInputSchema, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const blocked = checkRemovePreconditions(show);
    if (blocked) return { result: blocked };

    const planned = await planPitPresetForCommand(parsed.data, db);
    if ("refusal" in planned) {
        return {
            result: agentRefusal(planned.refusal, applyPitPresetInputSchema),
        };
    }

    const { removedItems, removedPerformers, movedPerformers } = planned.impact;
    const expected: PitPresetExpectedSnapshot = {
        items: removedItems,
        removedPerformers,
        movedPerformers,
    };
    const hasDestructiveImpact =
        removedItems.length > 0 ||
        removedPerformers.length > 0 ||
        movedPerformers.length > 0;

    if (hasDestructiveImpact) {
        return requestPitPresetConfirmation(
            parsed.data,
            expected,
            agent,
            requester,
            show!.id,
        );
    }

    const outcome = await runCommand(
        applyPitPresetCommand,
        { ...parsed.data, expected },
        { surface: "agent", agent, signal, db },
    );
    return {
        result: agentResult(outcome.result, applyPitPresetCommand.params),
        ...(outcome.revision === undefined
            ? {}
            : { revision: outcome.revision }),
    };
}

export function applyPitPresetTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "apply_pit_preset",
            titleKey: "agents.tools.applyPitPreset.title",
            descriptionKey: "agents.tools.applyPitPreset.description",
            input: withShowParam(
                jsonSchemaOf(applyPitPresetInputSchema, "input"),
            ),
            output: agentCommandResultSchema,
            readOnly: false,
            destructive: true,
            idempotent: false,
        }),
        output: agentCommandResultSchema,
        takesShow: true,
        requiresPerson: true,
        run: (args, { agent, requester, signal, show }) =>
            runApplyPitPresetTool(args, agent, requester, signal, show),
    };
}
