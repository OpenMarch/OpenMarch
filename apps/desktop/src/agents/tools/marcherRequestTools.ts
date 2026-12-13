import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { withShowParam } from "@/commands/registry";
import { refuse, runCommand } from "@/commands/runCommand";
import {
    removeMarchersCommand,
    verifyListedMarchers,
    type ListedMarcherSnapshot,
} from "@/commands/marchers";
import { sectionDisplayName } from "@/components/marcher/sectionDisplayName";
import { getMarchers } from "@/db-functions/marcher";
import { compare, dbMarcherToMarcher } from "@/global/classes/Marcher";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import { isPreviewMode } from "@/stores/PreviewModeStore";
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
 * Person-confirmed marcher removal (`remove_marchers`):
 * Removing performers deletes their positions, paths, cues, and holds on every page of the show,
 * so the owner requires explicit confirmation through the non-modal destructive request card
 * (`requiresPerson`, `createAgentRequest`, fork #1649 / #1505).
 *
 * - Lists every performer to be removed (drill number, name if set, section) with the total count.
 * - Uses the destructive card style, 400 ms click guard, trusted-click check, and no default focus.
 * - Re-checks on Approve that the same show is open, playback is stopped, Preview is off, and
 *   every listed performer still exists with the same drill number, name, and section.
 * - On approval, removes exactly those performers in one undoable step via `removeMarchersCommand`
 *   (matching `MarcherList`'s delete). Undo brings them and all their data back completely.
 */

const removeMarchersParams = z
    .object({
        marchers: z
            .array(idSchema("m"))
            .min(1)
            .max(500)
            .refine((ids) => new Set(ids).size === ids.length, {
                message: "each marcher once",
            })
            .describe(
                "The marchers (performers) to remove, by id like m_41 (list_marchers gives them). Removing performers removes their positions, paths, cues, and holds on every page and requires the person's confirmation.",
            ),
    })
    .strict();

const removeMarchersOutput = personRequestResultSchema();

/** Formats one performer line on the confirmation card (drill number, optional name, section). */
export function formatRemoveMarcherLine(m: ListedMarcherSnapshot): string {
    const drillNumber = `${m.drill_prefix}${m.drill_order}`;
    const section = sectionDisplayName(m.section, tolgee.t);
    const name = m.name?.trim();
    return name
        ? `${drillNumber} · ${name} (${section})`
        : `${drillNumber} · ${section}`;
}

async function recheckRemoveMarchers(
    showId: string,
    snapshots: readonly ListedMarcherSnapshot[],
) {
    const showBlocked = recheckShowRequest(showId, {
        disallowPlaying: true,
        disallowPreview: true,
    });
    if (showBlocked) return showBlocked;

    const check = await verifyListedMarchers(db, snapshots);
    if (!check.ok) {
        return {
            refusal: agentRefusal(
                refuse(
                    check.reason === "missing" ? "not_found" : "stale_revision",
                    tolgee.t("agents.tools.removeMarchers.listChanged"),
                    { param: "marchers", ids: check.ids },
                ),
                removeMarchersParams,
            ),
            personMessage: tolgee.t("agents.request.blocked.marchersChanged"),
        };
    }
    return null;
}

async function loadRemoveSnapshots(
    marcherIds: readonly number[],
): Promise<
    | { readonly snapshots: ListedMarcherSnapshot[] }
    | { readonly refusal: ReturnType<typeof agentRefusal> }
> {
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
                removeMarchersParams,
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
}

async function runRemoveMarchers(
    args: Record<string, unknown>,
    agent: string,
    requester: string,
    show: { readonly id: string } | null,
) {
    const parsed = checkAgentParams(removeMarchersParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    if (!show) {
        return {
            result: refuse(
                "no_show_open",
                tolgee.t("agents.refusals.noShowOpen"),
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
    if (getIsPlaying()) {
        return {
            result: refuse("playing", tolgee.t("commands.refusals.playing")),
        };
    }

    const loaded = await loadRemoveSnapshots(parsed.data.marchers);
    if ("refusal" in loaded) return { result: loaded.refusal };
    const { snapshots } = loaded;

    const count = snapshots.length;
    const created = createAgentRequest({
        tool: "remove_marchers",
        agent,
        requester,
        titleKey: "agents.request.removeMarchers.title",
        titleParams: { count },
        detailKey: "agents.request.removeMarchers.detail",
        detailParams: { count },
        detailItems: snapshots.map(formatRemoveMarcherLine),
        confirmLabelKey: "agents.request.removeMarchers.confirm",
        confirmLabelParams: { count },
        destructive: true,
        recheck: () => recheckRemoveMarchers(show.id, snapshots),
        execute: async () => {
            const outcome = await runCommand(
                removeMarchersCommand,
                {
                    marchers: snapshots.map((m) => m.id),
                    expected: snapshots,
                },
                { surface: "agent", agent, db },
            );
            return agentResult(outcome.result, removeMarchersCommand.params);
        },
    });

    if (!created.ok) return { result: created.refusal };
    return {
        result: {
            ok: true,
            status: "waiting_for_person",
            request_id: created.id,
            summary: tolgee.t("agents.tools.removeMarchers.waiting", { count }),
        },
    };
}

export function removeMarchersTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "remove_marchers",
            titleKey: "agents.tools.removeMarchers.title",
            descriptionKey: "agents.tools.removeMarchers.description",
            input: withShowParam(jsonSchemaOf(removeMarchersParams, "input")),
            output: removeMarchersOutput,
            readOnly: false,
            destructive: true,
            idempotent: false,
        }),
        output: removeMarchersOutput,
        takesShow: true,
        requiresPerson: true,
        run: (args, { agent, requester, show }) =>
            runRemoveMarchers(args, agent, requester, show),
    };
}
