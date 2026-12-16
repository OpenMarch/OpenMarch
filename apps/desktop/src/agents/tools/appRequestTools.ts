import { createElement } from "react";
import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { queryClient } from "@/global/queryClient";
import { withShowParam } from "@/commands/registry";
import { refuse } from "@/commands/runCommand";
import { useAuthStore } from "@/auth/AuthStore";
import { MobileExportModalContents } from "@/components/mobile/MobileExportModal";
import { useMobileUploadDraftStore } from "@/components/mobile/mobileUploadDraftStore";
import {
    getShowAssetBlobSizes,
    getShowAssetReferences,
    getShowAssets,
    valuesNamedInHistory,
} from "@/db-functions/showAssets";
import { getWorkspaceSettingsParsed } from "@/db-functions/workspaceSettings";
import type { UpdateState } from "@/global/updates";
import {
    armedModelValues,
    removeUnusedShowAssets,
    showAssetKeys,
} from "@/hooks/queries/useShowAssets";
import { WORKING_COPY_SET_SAVES_CHANNEL } from "@/settings/settingsChannels";
import {
    HISTORY_CHECKED_ASSET_KINDS,
    keptForHistory,
    removableCount,
    removableLines,
    showAssetUse,
    sizeParts,
    type RemovableLine,
} from "@/showAssets/assetUse";
import { showAssetRefValue, type ShowAssetRef } from "@/showAssets/ref";
import { isBasicMode, useEditorModeStore } from "@/stores/EditorModeStore";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import { isPreviewMode } from "@/stores/PreviewModeStore";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { isWebBuild } from "@/utilities/webBuild";
import { createAgentRequest } from "../agentRequestStore";
import { agentRefusal } from "../agentResults";
import { recordAgentRevertEntry } from "../agentRevertStore";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    showSchema,
    toolRefusalSchema,
    type AgentToolSpec,
} from "../agentTool";
import { personRequestResultSchema, recheckShowRequest } from "./requestTools";

/**
 * App-level and show-boundary agent tools built on the person-confirm request card (council plan
 * 2026-12-11, step 3; ADR 0022 amendment decision 11):
 * - `request_editor_mode`: asks the person to switch between Basic and Expert mode.
 * - `request_working_copy_saves`: asks the person to turn working-copy saves on or off.
 * - `remove_unused_assets`: asks the person to confirm removing unused show assets (not undoable).
 * - `check_for_updates`: checks and reports the desktop updater's status (no confirmation needed).
 * - `install_update`: asks the person to install a downloaded update and restart OpenMarch.
 * - `upload_to_mobile`: prepares OpenMarch Mobile upload and asks the person to open Mobile Export
 *   and press Upload (never uploads without the person).
 */

const WORKING_COPY_SETTING = "workingCopySaves";

function formatAssetSize(bytes: number): string {
    const { value, unit } = sizeParts(bytes);
    return tolgee.t(`assets.size.${unit}`, { value });
}

async function readAuthIsAuthenticated(): Promise<boolean> {
    const store = useAuthStore.getState();
    if (store.isAuthenticated) return true;
    if (store.isLoading && window.electron?.auth?.getState) {
        try {
            const state = await window.electron.auth.getState();
            useAuthStore.getState().setAuthState(state);
            return Boolean(state?.isAuthenticated);
        } catch {
            return false;
        }
    }
    return false;
}

// ---------------------------------------------------------------------------------------------
// request_editor_mode

const requestEditorModeParams = z
    .object({
        mode: z
            .enum(["basic", "expert"])
            .describe("The editor mode to switch to: basic or expert."),
    })
    .strict();

const requestEditorModeOutput = personRequestResultSchema({
    mode: z.enum(["basic", "expert"]),
    changed: z.boolean(),
});

async function runRequestEditorMode(
    args: Record<string, unknown>,
    agent: string,
    requester: string,
) {
    const parsed = checkAgentParams(requestEditorModeParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const { mode } = parsed.data;
    const current = isBasicMode() ? "basic" : "expert";
    if (current === mode) {
        return {
            result: {
                ok: true,
                status: "done",
                mode,
                changed: false,
                summary: tolgee.t(
                    mode === "expert"
                        ? "agents.tools.requestEditorMode.alreadyExpert"
                        : "agents.tools.requestEditorMode.alreadyBasic",
                ),
            },
        };
    }

    const created = createAgentRequest({
        tool: "request_editor_mode",
        agent,
        requester,
        titleKey:
            mode === "expert"
                ? "agents.request.editorMode.toExpertTitle"
                : "agents.request.editorMode.toBasicTitle",
        detailKey:
            mode === "expert"
                ? "agents.request.editorMode.toExpertDetail"
                : "agents.request.editorMode.toBasicDetail",
        confirmLabelKey:
            mode === "expert"
                ? "agents.request.editorMode.confirmExpert"
                : "agents.request.editorMode.confirmBasic",
        recheck: () => null,
        execute: () => applyApprovedEditorMode(mode, agent),
    });

    if (!created.ok) return { result: created.refusal };
    return {
        result: {
            ok: true,
            status: "waiting_for_person",
            request_id: created.id,
            summary: tolgee.t(
                mode === "expert"
                    ? "agents.tools.requestEditorMode.waitingExpert"
                    : "agents.tools.requestEditorMode.waitingBasic",
            ),
        },
    };
}

function applyApprovedEditorMode(mode: "basic" | "expert", agent: string) {
    const previous = isBasicMode() ? "basic" : "expert";
    const changed = previous !== mode;
    useEditorModeStore.getState().setMode(mode);
    if (changed) {
        recordAgentRevertEntry({
            category: "setting",
            agent,
            madeAt: Date.now(),
            labelKey: "agents.revert.editorMode",
            fromValue: previous,
            toValue: mode,
            revert: () => {
                useEditorModeStore.getState().setMode(previous);
            },
        });
    }
    return {
        ok: true,
        mode,
        previous,
        changed,
        summary: tolgee.t(
            mode === "expert"
                ? "agents.tools.requestEditorMode.doneExpert"
                : "agents.tools.requestEditorMode.doneBasic",
        ),
    };
}

function requestEditorModeTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "request_editor_mode",
            titleKey: "agents.tools.requestEditorMode.title",
            descriptionKey: "agents.tools.requestEditorMode.description",
            input: jsonSchemaOf(requestEditorModeParams, "input"),
            output: requestEditorModeOutput,
            readOnly: false,
            destructive: false,
            idempotent: true,
        }),
        output: requestEditorModeOutput,
        takesShow: false,
        worksWithoutShow: true,
        requiresPerson: true,
        run: (args, { agent, requester }) =>
            runRequestEditorMode(args, agent, requester),
    };
}

// ---------------------------------------------------------------------------------------------
// request_working_copy_saves

const requestWorkingCopySavesParams = z
    .object({
        enabled: z
            .boolean()
            .describe(
                "True to save shows through a working copy, or false to write every change straight to the show file.",
            ),
    })
    .strict();

const requestWorkingCopySavesOutput = personRequestResultSchema({
    enabled: z.boolean(),
    changed: z.boolean(),
});

async function applyApprovedWorkingCopySaves(enabled: boolean) {
    const before =
        (await window.electron.invoke("settings:get", WORKING_COPY_SETTING)) !==
        false;
    const written = (await window.electron.invoke(
        WORKING_COPY_SET_SAVES_CHANNEL,
        enabled,
    )) as boolean;
    if (!written) {
        return refuse(
            "internal_error",
            tolgee.t("commands.refusals.internalError"),
        );
    }
    return {
        ok: true,
        enabled,
        previous: before,
        changed: before !== enabled,
        summary: tolgee.t(
            enabled
                ? "agents.tools.requestWorkingCopySaves.doneOn"
                : "agents.tools.requestWorkingCopySaves.doneOff",
        ),
    };
}

async function runRequestWorkingCopySaves(
    args: Record<string, unknown>,
    agent: string,
    requester: string,
) {
    const parsed = checkAgentParams(requestWorkingCopySavesParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    if (typeof window.electron?.invoke !== "function") {
        return {
            result: refuse(
                "not_ready",
                tolgee.t("agents.refusals.desktopSettingUnavailable"),
            ),
        };
    }
    const { enabled } = parsed.data;
    const stored = await window.electron.invoke(
        "settings:get",
        WORKING_COPY_SETTING,
    );
    const current = stored !== false;
    if (current === enabled) {
        return {
            result: {
                ok: true,
                status: "done",
                enabled: current,
                changed: false,
                summary: tolgee.t(
                    enabled
                        ? "agents.tools.requestWorkingCopySaves.alreadyOn"
                        : "agents.tools.requestWorkingCopySaves.alreadyOff",
                ),
            },
        };
    }

    const created = createAgentRequest({
        tool: "request_working_copy_saves",
        agent,
        requester,
        titleKey: enabled
            ? "agents.request.workingCopy.enableTitle"
            : "agents.request.workingCopy.disableTitle",
        detailKey: enabled
            ? "agents.request.workingCopy.enableDetail"
            : "agents.request.workingCopy.disableDetail",
        confirmLabelKey: enabled
            ? "agents.request.workingCopy.confirmEnable"
            : "agents.request.workingCopy.confirmDisable",
        destructive: !enabled,
        recheck: () =>
            typeof window.electron?.invoke === "function"
                ? null
                : {
                      refusal: agentRefusal(
                          refuse(
                              "not_ready",
                              tolgee.t(
                                  "agents.refusals.desktopSettingUnavailable",
                              ),
                          ),
                      ),
                      personMessage: tolgee.t(
                          "agents.request.blocked.desktopUnavailable",
                      ),
                  },
        execute: () => applyApprovedWorkingCopySaves(enabled),
    });

    if (!created.ok) return { result: created.refusal };
    return {
        result: {
            ok: true,
            status: "waiting_for_person",
            request_id: created.id,
            summary: tolgee.t(
                enabled
                    ? "agents.tools.requestWorkingCopySaves.waitingOn"
                    : "agents.tools.requestWorkingCopySaves.waitingOff",
            ),
        },
    };
}

function requestWorkingCopySavesTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "request_working_copy_saves",
            titleKey: "agents.tools.requestWorkingCopySaves.title",
            descriptionKey: "agents.tools.requestWorkingCopySaves.description",
            input: jsonSchemaOf(requestWorkingCopySavesParams, "input"),
            output: requestWorkingCopySavesOutput,
            readOnly: false,
            destructive: false,
            idempotent: true,
        }),
        output: requestWorkingCopySavesOutput,
        takesShow: false,
        worksWithoutShow: true,
        requiresPerson: true,
        run: (args, { agent, requester }) =>
            runRequestWorkingCopySaves(args, agent, requester),
    };
}

// ---------------------------------------------------------------------------------------------
// remove_unused_assets

const removeUnusedAssetsParams = z.object({}).strict();

const removeUnusedAssetsOutput = personRequestResultSchema({
    removed: z.number().int(),
    freed_bytes: z.number().int(),
});

async function inspectUnusedAssets() {
    const [assets, sizes, references] = await Promise.all([
        getShowAssets({ db }),
        getShowAssetBlobSizes({ db }),
        getShowAssetReferences({ db }),
    ]);
    const historyCandidates = assets
        .filter((asset) => HISTORY_CHECKED_ASSET_KINDS.has(asset.kind))
        .map(showAssetRefValue);
    let inHistory: Set<string> | undefined;
    try {
        inHistory = await valuesNamedInHistory({
            db,
            values: historyCandidates,
        });
    } catch {
        // Same safety rule as AssetsView: if history can't be read, keep every history-checked asset.
        inHistory = undefined;
    }
    return showAssetUse(
        assets,
        sizes,
        [...references, ...armedModelValues()],
        keptForHistory(historyCandidates, inHistory),
    );
}

function formatRemovableLine(line: RemovableLine): string {
    const label = line.olderOnly
        ? tolgee.t(
              line.allOlder
                  ? "assets.removeUnused.olderVersions"
                  : "assets.removeUnused.otherVersions",
              { count: line.count, name: line.name },
          )
        : line.count > 1
          ? tolgee.t("assets.removeUnused.versions", {
                count: line.count,
                name: line.name,
            })
          : line.name;
    return `${label} (${formatAssetSize(line.bytes)})`;
}

async function executeRemoveUnusedAssets(refs: readonly ShowAssetRef[]) {
    const { removed, freedBytes } = await removeUnusedShowAssets(refs);
    await queryClient.invalidateQueries({ queryKey: showAssetKeys.all() });
    return {
        ok: true,
        removed,
        freed_bytes: freedBytes,
        summary:
            removed === 0
                ? tolgee.t("agents.tools.removeUnusedAssets.noneUnused")
                : tolgee.t("agents.tools.removeUnusedAssets.done", {
                      count: removed,
                      size: formatAssetSize(freedBytes),
                  }),
    };
}

async function runRemoveUnusedAssets(
    args: Record<string, unknown>,
    agent: string,
    requester: string,
    show: { readonly id: string } | null,
) {
    const parsed = checkAgentParams(removeUnusedAssetsParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    if (!show) {
        return {
            result: refuse(
                "no_show_open",
                tolgee.t("agents.refusals.noShowOpen"),
            ),
        };
    }
    if (getIsPlaying()) {
        return {
            result: refuse("playing", tolgee.t("commands.refusals.playing")),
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

    const assetUse = await inspectUnusedAssets();
    if (assetUse.unused.length === 0) {
        return {
            result: {
                ok: true,
                status: "done",
                removed: 0,
                freed_bytes: 0,
                summary: tolgee.t("agents.tools.removeUnusedAssets.noneUnused"),
            },
        };
    }

    const lines = removableLines(assetUse.unused, assetUse.assets);
    const tally = removableCount(lines);
    const listedRefs: ShowAssetRef[] = assetUse.unused.map((row) => ({
        id: row.asset.id,
        versionHash: row.asset.versionHash,
    }));
    const sizeText = formatAssetSize(assetUse.unusedBytes);
    const created = createAgentRequest({
        tool: "remove_unused_assets",
        agent,
        requester,
        titleKey:
            tally.unit === "versions"
                ? "agents.request.removeUnusedAssets.titleVersions"
                : "agents.request.removeUnusedAssets.title",
        titleParams: { count: tally.count, size: sizeText },
        detailKey: "agents.request.removeUnusedAssets.detail",
        detailItems: lines.map(formatRemovableLine),
        confirmLabelKey: "agents.request.removeUnusedAssets.confirm",
        destructive: true,
        recheck: () =>
            recheckShowRequest(show.id, {
                disallowPlaying: true,
                disallowPreview: true,
            }),
        execute: () => executeRemoveUnusedAssets(listedRefs),
    });

    if (!created.ok) return { result: created.refusal };
    return {
        result: {
            ok: true,
            status: "waiting_for_person",
            request_id: created.id,
            summary: tolgee.t("agents.tools.removeUnusedAssets.waiting", {
                count: assetUse.unused.length,
                size: sizeText,
            }),
        },
    };
}

function removeUnusedAssetsTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "remove_unused_assets",
            titleKey: "agents.tools.removeUnusedAssets.title",
            descriptionKey: "agents.tools.removeUnusedAssets.description",
            input: withShowParam(
                jsonSchemaOf(removeUnusedAssetsParams, "input"),
            ),
            output: removeUnusedAssetsOutput,
            readOnly: false,
            destructive: true,
            idempotent: true,
        }),
        output: removeUnusedAssetsOutput,
        takesShow: true,
        requiresPerson: true,
        run: (args, { agent, requester, show }) =>
            runRemoveUnusedAssets(args, agent, requester, show),
    };
}

// ---------------------------------------------------------------------------------------------
// check_for_updates

const checkForUpdatesParams = z.object({}).strict();

const checkForUpdatesOutput = z.discriminatedUnion("ok", [
    z
        .object({
            ok: z.literal(true),
            summary: z.string(),
            show: showSchema.optional(),
            status: z.enum([
                "unsupported",
                "idle",
                "checking",
                "up_to_date",
                "available",
                "downloading",
                "downloaded",
                "error",
            ]),
            current_version: z.string(),
            channel: z.enum(["stable", "nightly"]),
            available_version: z.string().optional(),
            download_percent: z.number().optional(),
            unsupported_reason: z
                .enum(["development", "snap", "linuxPackage", "noFeed"])
                .optional(),
            ready_to_install: z.boolean(),
            needs_move_to_applications: z.boolean(),
            automatic_download: z.boolean(),
        })
        .strict(),
    toolRefusalSchema,
]);

function summarizeUpdateState(state: UpdateState): {
    readonly status:
        | "unsupported"
        | "idle"
        | "checking"
        | "up_to_date"
        | "available"
        | "downloading"
        | "downloaded"
        | "error";
    readonly summary: string;
    readonly available_version?: string;
    readonly download_percent?: number;
    readonly unsupported_reason?:
        | "development"
        | "snap"
        | "linuxPackage"
        | "noFeed";
} {
    const { phase } = state;
    switch (phase.kind) {
        case "unsupported":
            return {
                status: "unsupported",
                unsupported_reason: phase.reason,
                summary: tolgee.t("agents.tools.checkForUpdates.unsupported", {
                    version: state.currentVersion,
                }),
            };
        case "idle":
        case "checking":
        case "upToDate":
            return {
                status: phase.kind === "upToDate" ? "up_to_date" : phase.kind,
                summary: tolgee.t("agents.tools.checkForUpdates.upToDate", {
                    version: state.currentVersion,
                }),
            };
        case "available":
            return {
                status: "available",
                available_version: phase.version,
                summary: tolgee.t("agents.tools.checkForUpdates.available", {
                    version: phase.version,
                }),
            };
        case "downloading":
            return {
                status: "downloading",
                available_version: phase.version,
                download_percent: Math.round(phase.percent),
                summary: tolgee.t("agents.tools.checkForUpdates.downloading", {
                    version: phase.version,
                    percent: Math.round(phase.percent),
                }),
            };
        case "downloaded":
            return {
                status: "downloaded",
                available_version: phase.version,
                summary: tolgee.t("agents.tools.checkForUpdates.downloaded", {
                    version: phase.version,
                }),
            };
        case "error":
            return {
                status: "error",
                ...(phase.version ? { available_version: phase.version } : {}),
                summary: tolgee.t("agents.tools.checkForUpdates.error"),
            };
    }
}

function checkForUpdatesTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "check_for_updates",
            titleKey: "agents.tools.checkForUpdates.title",
            descriptionKey: "agents.tools.checkForUpdates.description",
            input: jsonSchemaOf(checkForUpdatesParams, "input"),
            output: checkForUpdatesOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: checkForUpdatesOutput,
        takesShow: false,
        worksWithoutShow: true,
        run: async (args) => {
            const parsed = checkAgentParams(checkForUpdatesParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const updates = isWebBuild ? undefined : window.electron?.updates;
            if (!updates) {
                return {
                    result: refuse(
                        "not_ready",
                        tolgee.t("agents.refusals.updaterUnavailable"),
                    ),
                };
            }
            const state = await updates.check();
            if (!state) {
                return {
                    result: refuse(
                        "not_ready",
                        tolgee.t("agents.refusals.updaterUnavailable"),
                    ),
                };
            }
            const mapped = summarizeUpdateState(state);
            return {
                result: {
                    ok: true,
                    summary: mapped.summary,
                    status: mapped.status,
                    current_version: state.currentVersion,
                    channel: state.channel,
                    ...(mapped.available_version !== undefined
                        ? { available_version: mapped.available_version }
                        : {}),
                    ...(mapped.download_percent !== undefined
                        ? { download_percent: mapped.download_percent }
                        : {}),
                    ...(mapped.unsupported_reason !== undefined
                        ? { unsupported_reason: mapped.unsupported_reason }
                        : {}),
                    ready_to_install:
                        state.phase.kind === "downloaded" &&
                        !state.needsMoveToApplications,
                    needs_move_to_applications: state.needsMoveToApplications,
                    automatic_download: state.automaticDownload,
                },
            };
        },
    };
}

// ---------------------------------------------------------------------------------------------
// install_update

const installUpdateParams = z.object({}).strict();
const installUpdateOutput = personRequestResultSchema();

function updateInstallBlockReason(state: UpdateState | null): {
    readonly agentReason: string;
    readonly personReason: string;
} | null {
    if (!state) {
        return {
            agentReason: tolgee.t("agents.refusals.updaterUnavailable"),
            personReason: tolgee.t("agents.request.blocked.updaterUnavailable"),
        };
    }
    if (state.phase.kind === "unsupported") {
        return {
            agentReason: tolgee.t("agents.refusals.updateUnsupported"),
            personReason: tolgee.t("agents.request.blocked.updateUnsupported"),
        };
    }
    if (state.needsMoveToApplications) {
        return {
            agentReason: tolgee.t("agents.refusals.updateNeedsMove"),
            personReason: tolgee.t("agents.request.blocked.updateNeedsMove"),
        };
    }
    if (state.phase.kind === "available") {
        return {
            agentReason: tolgee.t("agents.refusals.updateNotDownloaded", {
                version: state.phase.version,
            }),
            personReason: tolgee.t("agents.request.blocked.updateNotReady"),
        };
    }
    if (state.phase.kind === "downloading") {
        return {
            agentReason: tolgee.t("agents.refusals.updateDownloading", {
                version: state.phase.version,
                percent: Math.round(state.phase.percent),
            }),
            personReason: tolgee.t("agents.request.blocked.updateNotReady"),
        };
    }
    if (state.phase.kind !== "downloaded") {
        return {
            agentReason: tolgee.t("agents.refusals.noUpdateReady"),
            personReason: tolgee.t("agents.request.blocked.updateNotReady"),
        };
    }
    return null;
}

async function runInstallUpdate(
    args: Record<string, unknown>,
    agent: string,
    requester: string,
) {
    const parsed = checkAgentParams(installUpdateParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const updates = isWebBuild ? undefined : window.electron?.updates;
    if (!updates) {
        return {
            result: refuse(
                "not_ready",
                tolgee.t("agents.refusals.updaterUnavailable"),
            ),
        };
    }
    const state = await updates.getState();
    const blocked = updateInstallBlockReason(state);
    if (blocked || !state || state.phase.kind !== "downloaded") {
        return {
            result: refuse(
                "not_ready",
                blocked?.agentReason ??
                    tolgee.t("agents.refusals.noUpdateReady"),
            ),
        };
    }
    const version = state.phase.version;

    const created = createAgentRequest({
        tool: "install_update",
        agent,
        requester,
        titleKey: "agents.request.installUpdate.title",
        titleParams: { version },
        detailKey: "agents.request.installUpdate.detail",
        confirmLabelKey: "agents.request.installUpdate.confirm",
        destructive: true,
        recheck: async () => {
            const liveUpdates = isWebBuild
                ? undefined
                : window.electron?.updates;
            const fresh = liveUpdates ? await liveUpdates.getState() : null;
            const reason = updateInstallBlockReason(fresh);
            if (reason) {
                return {
                    refusal: agentRefusal(
                        refuse("not_ready", reason.agentReason),
                    ),
                    personMessage: reason.personReason,
                };
            }
            if (
                !fresh ||
                fresh.phase.kind !== "downloaded" ||
                fresh.phase.version !== version
            ) {
                return {
                    refusal: agentRefusal(
                        refuse(
                            "not_ready",
                            tolgee.t("agents.refusals.updateVersionChanged", {
                                version,
                            }),
                        ),
                    ),
                    personMessage: tolgee.t(
                        "agents.request.blocked.updateVersionChanged",
                        { version },
                    ),
                };
            }
            return null;
        },
        execute: async () => {
            await updates.install();
            return {
                ok: true,
                version,
                summary: tolgee.t("agents.tools.installUpdate.done", {
                    version,
                }),
            };
        },
    });

    if (!created.ok) return { result: created.refusal };
    return {
        result: {
            ok: true,
            status: "waiting_for_person",
            request_id: created.id,
            summary: tolgee.t("agents.tools.installUpdate.waiting", {
                version,
            }),
        },
    };
}

function installUpdateTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "install_update",
            titleKey: "agents.tools.installUpdate.title",
            descriptionKey: "agents.tools.installUpdate.description",
            input: jsonSchemaOf(installUpdateParams, "input"),
            output: installUpdateOutput,
            readOnly: false,
            destructive: true,
            idempotent: false,
        }),
        output: installUpdateOutput,
        takesShow: false,
        worksWithoutShow: true,
        requiresPerson: true,
        run: (args, { agent, requester }) =>
            runInstallUpdate(args, agent, requester),
    };
}

// ---------------------------------------------------------------------------------------------
// upload_to_mobile

const uploadToMobileParams = z
    .object({
        title: z
            .string()
            .trim()
            .min(1)
            .max(120)
            .optional()
            .describe(
                "Optional revision title to pre-fill in OpenMarch Mobile export.",
            ),
    })
    .strict();

const uploadToMobileOutput = personRequestResultSchema();

async function recheckMobileUpload(showId: string) {
    const showBlocked = recheckShowRequest(showId, {
        disallowPlaying: true,
        disallowPreview: true,
    });
    if (showBlocked) return showBlocked;
    if (!(await readAuthIsAuthenticated())) {
        return {
            refusal: agentRefusal(
                refuse(
                    "not_ready",
                    tolgee.t("agents.refusals.mobileNotSignedIn"),
                ),
            ),
            personMessage: tolgee.t("agents.request.blocked.mobileNotSignedIn"),
        };
    }
    const latestSettings = await getWorkspaceSettingsParsed({ db });
    if (latestSettings.otmProductionId == null) {
        return {
            refusal: agentRefusal(
                refuse(
                    "not_ready",
                    tolgee.t("agents.refusals.mobileNotLinked"),
                ),
            ),
            personMessage: tolgee.t("agents.request.blocked.mobileNotLinked"),
        };
    }
    return null;
}

function openPreparedMobileUpload(
    productionId: number,
    title: string | undefined,
) {
    // Never uploads on its own: pre-fills the revision title and opens the app's own Mobile
    // Export sidebar so the person reviews production status and presses Push / Publish themselves.
    useMobileUploadDraftStore.getState().setPendingTitle(title ?? null);
    const sidebar = useSidebarModalStore.getState();
    sidebar.setContent(
        createElement(MobileExportModalContents),
        "mobile-export",
    );
    sidebar.setOpen(true);
    return {
        ok: true,
        opened: "mobile-export",
        production_id: productionId,
        ...(title ? { title } : {}),
        summary: tolgee.t("agents.tools.uploadToMobile.done"),
    };
}

async function runUploadToMobile(
    args: Record<string, unknown>,
    agent: string,
    requester: string,
    show: { readonly id: string } | null,
) {
    const parsed = checkAgentParams(uploadToMobileParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    if (!show) {
        return {
            result: refuse(
                "no_show_open",
                tolgee.t("agents.refusals.noShowOpen"),
            ),
        };
    }
    if (getIsPlaying()) {
        return {
            result: refuse("playing", tolgee.t("commands.refusals.playing")),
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
    if (!(await readAuthIsAuthenticated())) {
        return {
            result: refuse(
                "not_ready",
                tolgee.t("agents.refusals.mobileNotSignedIn"),
            ),
        };
    }
    const workspaceSettings = await getWorkspaceSettingsParsed({ db });
    const productionId = workspaceSettings.otmProductionId;
    if (productionId == null) {
        return {
            result: refuse(
                "not_ready",
                tolgee.t("agents.refusals.mobileNotLinked"),
            ),
        };
    }

    const title = parsed.data.title;
    // Never place the agent's `title` prose on the trusted request card; it is pre-filled into
    // the editable revision title input inside Mobile Export for the person to review or edit.
    const created = createAgentRequest({
        tool: "upload_to_mobile",
        agent,
        requester,
        titleKey: "agents.request.uploadToMobile.title",
        detailKey: "agents.request.uploadToMobile.detail",
        confirmLabelKey: "agents.request.uploadToMobile.confirm",
        recheck: () => recheckMobileUpload(show.id),
        execute: () => openPreparedMobileUpload(productionId, title),
    });

    if (!created.ok) return { result: created.refusal };
    return {
        result: {
            ok: true,
            status: "waiting_for_person",
            request_id: created.id,
            summary: tolgee.t("agents.tools.uploadToMobile.waiting"),
        },
    };
}

function uploadToMobileTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "upload_to_mobile",
            titleKey: "agents.tools.uploadToMobile.title",
            descriptionKey: "agents.tools.uploadToMobile.description",
            input: withShowParam(jsonSchemaOf(uploadToMobileParams, "input")),
            output: uploadToMobileOutput,
            readOnly: false,
            destructive: true,
            idempotent: false,
        }),
        output: uploadToMobileOutput,
        takesShow: true,
        requiresPerson: true,
        run: (args, { agent, requester, show }) =>
            runUploadToMobile(args, agent, requester, show),
    };
}

/** App-level and show-boundary tools wired through person confirmation (plus `check_for_updates`). */
export function appRequestTools(): AgentToolSpec[] {
    return [
        requestEditorModeTool(),
        requestWorkingCopySavesTool(),
        removeUnusedAssetsTool(),
        checkForUpdatesTool(),
        installUpdateTool(),
        uploadToMobileTool(),
    ];
}
