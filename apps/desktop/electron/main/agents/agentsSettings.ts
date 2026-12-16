import { DEFAULT_AGENTS_PORT } from "./httpRoute";

/**
 * The Agents settings, kept with the app's settings (electron-store), so the choice survives
 * restarts (ADR 0022 §1). Agents can't change any of them (§7): only the Settings window writes
 * them, through `settings:set`.
 */
export const AGENTS_SETTINGS = {
    /** The server is on: the socket route listens (off by default) */
    enabled: "agentsEnabled",
    /** "Also allow connections by URL" (off by default) */
    urlEnabled: "agentsUrlEnabled",
    /** The URL route's port */
    port: "agentsPort",
    /** Folders agents may read imports from (#1505), empty by default */
    allowedFolders: "agentsAllowedFolders",
} as const;

export interface AgentsSettings {
    readonly enabled: boolean;
    readonly urlEnabled: boolean;
    readonly port: number;
    readonly allowedFolders: readonly string[];
}

const isPort = (value: unknown): value is number =>
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1024 &&
    value <= 65535;

/** The settings from the store's raw values, with anything unexpected read as the default */
export function readAgentsSettings(
    get: (key: string) => unknown,
): AgentsSettings {
    const folders = get(AGENTS_SETTINGS.allowedFolders);
    const port = get(AGENTS_SETTINGS.port);
    return {
        enabled: get(AGENTS_SETTINGS.enabled) === true,
        urlEnabled: get(AGENTS_SETTINGS.urlEnabled) === true,
        port: isPort(port) ? port : DEFAULT_AGENTS_PORT,
        allowedFolders: Array.isArray(folders)
            ? folders.filter((f): f is string => typeof f === "string")
            : [],
    };
}

/** Whether `settings` (a `settings:set` payload) changes any Agents setting */
export function touchesAgentsSettings(
    settings: Record<string, unknown>,
): boolean {
    return Object.values(AGENTS_SETTINGS).some((key) => key in settings);
}
