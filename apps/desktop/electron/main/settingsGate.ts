import {
    DISCORD_PRESENCE_SETTING,
    DISCORD_SHOW_NAME_SETTING,
} from "../../src/discord/discordPresenceSettings";
import {
    AGENT_MAIN_SETTING_KEYS,
    isAllowedAgentMainSetting,
    PROTECTED_MAIN_SETTINGS,
    type SettingsSetFromAgentResult,
} from "../../src/settings/settingsChannels";
import { WINDOW_OPEN_ON_SETTINGS } from "../../src/settings/windowPlacementSettings";
import {
    AGENTS_SETTINGS,
    touchesAgentsSettings,
} from "./agents/agentsSettings";
import { automaticUpdatesAreEnabled } from "./update";
import { WORKING_COPY_SETTING } from "./workingCopyHost";

/**
 * Main-process gate for app settings (`electron-store`):
 * - `setFromRenderer` (`settings:set`) refuses protected keys unless the sender is the Settings
 *   window, so a bug or misuse in the editor window can never overwrite Agents, privacy/analytics,
 *   Discord status, Tolgee keys, or working-copy saves.
 * - `setFromAgent` (`settings:setFromAgent`) enforces a closed allowlist and value validation,
 *   runs side effects, and awaits completion before answering.
 * - `turnOffAgents` (`agents:turnOff`) and `setAnalyticsConsent` (`analytics:setConsent`) are
 *   narrow single-purpose channels for the two legitimate editor-window writes.
 *
 * No Electron imports: `electron/main/index.ts` passes store, window checks and callbacks so unit
 * tests exercise the real gate directly.
 */

export interface SettingsStoreLike {
    get(key: string): unknown;
    set(key: string, value: unknown): void;
}

export interface SettingsGateDeps<Sender> {
    readonly store: SettingsStoreLike;
    readonly isSettingsWindow: (sender: Sender) => boolean;
    readonly isEditorWindow?: (sender: Sender) => boolean;
    /** Sends `settings:changed` to every window other than `sender`. */
    readonly broadcastToOthers: (
        sender: Sender,
        change: Record<string, unknown>,
    ) => void;
    /** Sends `settings:changed` to every open window (including `sender`). */
    readonly broadcastToAll: (change: Record<string, unknown>) => void;
    readonly onEditorDisplayChanged?: () => void;
    readonly onView3dDisplayChanged?: () => void;
    readonly onLanguageChanged?: (language: unknown) => void;
    readonly onEditorModeChanged?: () => void;
    readonly onWorkingCopyDisabled?: () => void;
    readonly onAutomaticUpdatesChanged?: (enabled: boolean) => void;
    readonly onDiscordSettingsChanged?: () => void;
    readonly onAgentsSettingsChanged?: () => void | Promise<void>;
    readonly onRefused?: (message: string) => void;
}

export interface SettingsSetResult {
    readonly ok: boolean;
    readonly rejectedKeys?: readonly string[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value))
        return false;
    const proto = Object.getPrototypeOf(value) as unknown;
    return proto === Object.prototype || proto === null;
}

function runSideEffects<Sender>(
    deps: SettingsGateDeps<Sender>,
    settings: Record<string, unknown>,
) {
    if (WINDOW_OPEN_ON_SETTINGS.editor in settings)
        deps.onEditorDisplayChanged?.();
    if (WINDOW_OPEN_ON_SETTINGS.view3d in settings)
        deps.onView3dDisplayChanged?.();
    if (Object.prototype.hasOwnProperty.call(settings, "language"))
        deps.onLanguageChanged?.(settings.language);
    if (Object.prototype.hasOwnProperty.call(settings, "editorMode"))
        deps.onEditorModeChanged?.();
    if (settings[WORKING_COPY_SETTING] === false)
        deps.onWorkingCopyDisabled?.();
    if (Object.prototype.hasOwnProperty.call(settings, "automaticUpdates"))
        deps.onAutomaticUpdatesChanged?.(
            automaticUpdatesAreEnabled(settings.automaticUpdates),
        );
    if (
        DISCORD_PRESENCE_SETTING in settings ||
        DISCORD_SHOW_NAME_SETTING in settings
    )
        deps.onDiscordSettingsChanged?.();
    if (touchesAgentsSettings(settings)) void deps.onAgentsSettingsChanged?.();
}

function validateAgentPayload(
    payload: unknown,
    onRefused?: (message: string) => void,
):
    | { readonly entries: readonly [string, unknown][] }
    | SettingsSetFromAgentResult {
    if (!isPlainRecord(payload))
        return { ok: false, code: "invalid_params", rejectedKeys: [] };
    const entries = Object.entries(payload);
    if (entries.length === 0)
        return { ok: false, code: "invalid_params", rejectedKeys: [] };

    const protectedKeys: string[] = [];
    const invalidKeys: string[] = [];
    for (const [key, value] of entries) {
        if (!AGENT_MAIN_SETTING_KEYS.has(key)) {
            if (PROTECTED_MAIN_SETTINGS.has(key) || key === "editorMode")
                protectedKeys.push(key);
            else invalidKeys.push(key);
        } else if (!isAllowedAgentMainSetting(key, value)) {
            invalidKeys.push(key);
        }
    }
    if (protectedKeys.length > 0) {
        onRefused?.(
            `Refused settings:setFromAgent for protected key(s): ${protectedKeys.join(", ")}`,
        );
        return {
            ok: false,
            code: "setting_protected",
            rejectedKeys: protectedKeys,
        };
    }
    if (invalidKeys.length > 0) {
        return {
            ok: false,
            code: "invalid_params",
            rejectedKeys: invalidKeys,
        };
    }
    return { entries };
}

export function createSettingsGate<Sender>(deps: SettingsGateDeps<Sender>) {
    return {
        /**
         * Generic `settings:set` from any renderer. Refuses the write atomically if any key is
         * protected and the sender is not the Settings window.
         */
        setFromRenderer(sender: Sender, payload: unknown): SettingsSetResult {
            if (!isPlainRecord(payload)) return { ok: false };
            const protectedKeys = Object.keys(payload).filter((key) =>
                PROTECTED_MAIN_SETTINGS.has(key),
            );
            if (protectedKeys.length > 0 && !deps.isSettingsWindow(sender)) {
                deps.onRefused?.(
                    `Refused settings:set for protected key(s) from non-Settings window: ${protectedKeys.join(", ")}`,
                );
                return { ok: false, rejectedKeys: protectedKeys };
            }
            for (const [key, value] of Object.entries(payload))
                deps.store.set(key, value);
            deps.broadcastToOthers(sender, payload);
            runSideEffects(deps, payload);
            return { ok: true };
        },

        /**
         * Awaited `settings:setFromAgent` channel: checks the closed allowlist and strict value
         * validators in main before writing anything.
         */
        async setFromAgent(
            sender: Sender,
            payload: unknown,
        ): Promise<SettingsSetFromAgentResult> {
            if (deps.isEditorWindow && !deps.isEditorWindow(sender)) {
                deps.onRefused?.(
                    "Refused settings:setFromAgent from non-editor window",
                );
                return {
                    ok: false,
                    code: "setting_protected",
                    rejectedKeys: [],
                };
            }
            const validated = validateAgentPayload(payload, deps.onRefused);
            if ("ok" in validated) return validated;
            const record = payload as Record<string, unknown>;
            for (const [key, value] of validated.entries)
                deps.store.set(key, value);
            runSideEffects(deps, record);
            deps.broadcastToAll(record);
            return { ok: true };
        },

        /**
         * One-way `agents:turnOff` channel for the editor's AgentIndicator emergency button.
         * Can only turn the agents server off; never turns it on or writes any other key.
         */
        turnOffAgents(sender: Sender): void {
            const change = { [AGENTS_SETTINGS.enabled]: false };
            deps.store.set(AGENTS_SETTINGS.enabled, false);
            deps.broadcastToOthers(sender, change);
            void deps.onAgentsSettingsChanged?.();
        },

        /**
         * Narrow `analytics:setConsent` channel for the editor's first-run analytics question
         * (WelcomeFlow and automated test sessions). Writes only the boolean `optOutAnalytics`.
         */
        setAnalyticsConsent(sender: Sender, optOut: unknown): boolean {
            if (typeof optOut !== "boolean") return false;
            const change = { optOutAnalytics: optOut };
            deps.store.set("optOutAnalytics", optOut);
            deps.broadcastToOthers(sender, change);
            return true;
        },

        /**
         * Narrow `workingCopy:setSaves` channel for the editor's person-confirmed request card.
         * Writes only the boolean `workingCopySaves`, flushes any open working copy when turned
         * off, and broadcasts the change to every window.
         */
        setWorkingCopySaves(sender: Sender, enabled: unknown): boolean {
            if (deps.isEditorWindow && !deps.isEditorWindow(sender)) {
                deps.onRefused?.(
                    "Refused workingCopy:setSaves from non-editor window",
                );
                return false;
            }
            if (typeof enabled !== "boolean") return false;
            const change = { [WORKING_COPY_SETTING]: enabled };
            deps.store.set(WORKING_COPY_SETTING, enabled);
            if (!enabled) deps.onWorkingCopyDisabled?.();
            deps.broadcastToAll(change);
            return true;
        },
    };
}
