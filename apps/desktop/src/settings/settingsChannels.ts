import {
    DISCORD_PRESENCE_SETTING,
    DISCORD_SHOW_NAME_SETTING,
} from "../discord/discordPresenceSettings";
import { APP_LANGUAGES } from "../utilities/languages";
import { VIEW3D_AUTO_OPEN_SETTING } from "../view3d/sync/protocol";

/**
 * Shared IPC channel names and allowlists for app settings stored in main's electron-store.
 * Plain TypeScript only: main, preload, renderer and the web build all import this file.
 */

/** Renderer to main (invoke): writes allowlisted app settings on behalf of an AI agent. */
export const SETTINGS_SET_FROM_AGENT_CHANNEL = "settings:setFromAgent";

/** Editor window to main (send): one-way kill switch that turns the AI agents server off. */
export const AGENTS_TURN_OFF_CHANNEL = "agents:turnOff";

/** Editor window to main (send): saves the person's first-run analytics consent choice (`boolean`). */
export const ANALYTICS_SET_CONSENT_CHANNEL = "analytics:setConsent";

/**
 * Editor window to main (invoke): sets `workingCopySaves` (`boolean`) after the person confirms an
 * agent's `request_working_copy_saves` request card. Keeps `workingCopySaves` off `settings:set`
 * and `settings:setFromAgent`.
 */
export const WORKING_COPY_SET_SAVES_CHANNEL = "workingCopy:setSaves";

/** Main-process keys that agents can never change, and plain `settings:set` refuses outside Settings. */
export const PROTECTED_MAIN_SETTINGS: ReadonlySet<string> = new Set([
    "agentsEnabled",
    "agentsUrlEnabled",
    "agentsPort",
    "agentsAllowedFolders",
    "optOutAnalytics",
    DISCORD_PRESENCE_SETTING,
    DISCORD_SHOW_NAME_SETTING,
    "tolgeeDevTools",
    "tolgeeApiKey",
    "workingCopySaves",
    "automaticUpdates",
]);

/** Valid language codes accepted for the `language` setting. */
const VALID_LANGUAGE_CODES: ReadonlySet<string> = new Set(
    APP_LANGUAGES.map((lang) => lang.code),
);

/**
 * Closed allowlist of main-process (`electron-store`) settings that `settings:setFromAgent`
 * accepts, paired with a strict value check per key. Anything absent from this table is refused
 * in main regardless of what the renderer sends.
 */
export const AGENT_MAIN_SETTINGS_VALIDATORS: Readonly<
    Record<string, (value: unknown) => boolean>
> = {
    theme: (value) => value === "light" || value === "dark",
    language: (value) =>
        typeof value === "string" && VALID_LANGUAGE_CODES.has(value),
    [VIEW3D_AUTO_OPEN_SETTING]: (value) => typeof value === "boolean",
};

/** Keys in `electron-store` that an agent is allowed to write through `settings:setFromAgent`. */
export const AGENT_MAIN_SETTING_KEYS: ReadonlySet<string> = new Set(
    Object.keys(AGENT_MAIN_SETTINGS_VALIDATORS),
);

/** Whether `key` is on the agent allowlist and `value` satisfies its strict validator. */
export function isAllowedAgentMainSetting(
    key: string,
    value: unknown,
): boolean {
    const validator = Object.prototype.hasOwnProperty.call(
        AGENT_MAIN_SETTINGS_VALIDATORS,
        key,
    )
        ? AGENT_MAIN_SETTINGS_VALIDATORS[key]
        : undefined;
    return validator !== undefined && validator(value);
}

export type SettingsSetFromAgentResult =
    | { readonly ok: true }
    | {
          readonly ok: false;
          readonly code: "setting_protected" | "invalid_params";
          readonly rejectedKeys: readonly string[];
      };
