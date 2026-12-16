// cspell:words mcpb MCPB anysphere deeplink
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { T, useTranslate } from "@tolgee/react";
import { getButtonClassName, Input, Switch } from "@openmarch/ui";
import {
    CheckIcon,
    CopyIcon,
    FolderPlusIcon,
    XIcon,
} from "@phosphor-icons/react";
import SettingRow from "@/settings/SettingRow";
import SettingsPanel from "@/settings/SettingsPanel";
import {
    claudeCodeCommand,
    genericConfig,
    type AgentConnection,
} from "@/agents/clientSetup";
import type {
    AgentsActivityEvent,
    AgentsClientSetup,
    AgentsInstallRequest,
    AgentsStatusResponse,
    RouteState,
} from "@/agents/settingsProtocol";
import { agentDisplayName } from "@/agents/runAgentCall";

/**
 * Settings > Experimental > AI agents (ADR 0022 §1, §2, §7): the switch that lets agents work on the open show (off by
 * default), how each common agent app connects (a one-click install where the app has one, else a
 * command or config to copy), whether the server is ready, the opt-in URL route with its token, and
 * the folders agents may read. Desktop only. Agents can change none of this.
 */

const SETTING = {
    enabled: "agentsEnabled",
    urlEnabled: "agentsUrlEnabled",
    port: "agentsPort",
    allowedFolders: "agentsAllowedFolders",
} as const;

const DEFAULT_PORT = 6272;

interface Saved {
    enabled: boolean;
    urlEnabled: boolean;
    port: number;
    allowedFolders: string[];
}

function save(
    settings: Partial<Record<(typeof SETTING)[keyof typeof SETTING], unknown>>,
) {
    window.electron.send("settings:set", settings);
}

/** The saved Agents settings, read once */
function useSaved(): [Saved | null, (next: Partial<Saved>) => void] {
    const [saved, setSaved] = useState<Saved | null>(null);
    useEffect(() => {
        let mounted = true;
        void Promise.all(
            Object.values(SETTING).map((key) =>
                window.electron.invoke("settings:get", key),
            ),
        ).then(([enabled, urlEnabled, port, folders]: unknown[]) => {
            if (!mounted) return;
            setSaved({
                enabled: enabled === true,
                urlEnabled: urlEnabled === true,
                port: typeof port === "number" ? port : DEFAULT_PORT,
                allowedFolders: Array.isArray(folders)
                    ? folders.filter((f): f is string => typeof f === "string")
                    : [],
            });
        });
        return () => {
            mounted = false;
        };
    }, []);
    const update = useCallback((next: Partial<Saved>) => {
        setSaved((current) => (current ? { ...current, ...next } : current));
        save({
            ...(next.enabled === undefined
                ? {}
                : { [SETTING.enabled]: next.enabled }),
            ...(next.urlEnabled === undefined
                ? {}
                : { [SETTING.urlEnabled]: next.urlEnabled }),
            ...(next.port === undefined ? {} : { [SETTING.port]: next.port }),
            ...(next.allowedFolders === undefined
                ? {}
                : { [SETTING.allowedFolders]: next.allowedFolders }),
        });
    }, []);
    return [saved, update];
}

/** The server's status, its client setup and the agents at work, kept current */
function useServer(): {
    status: AgentsStatusResponse | null;
    setup: AgentsClientSetup | null;
    working: readonly (string | null)[];
    refresh: () => void;
} {
    const api = window.electron.agents;
    const [status, setStatus] = useState<AgentsStatusResponse | null>(null);
    const [setup, setSetup] = useState<AgentsClientSetup | null>(null);
    const [working, setWorking] = useState<readonly (string | null)[]>([]);
    const refresh = useCallback(() => {
        void api.status().then(setStatus);
        void api.clientSetup().then(setSetup);
    }, [api]);
    useEffect(() => {
        refresh();
        const stopStatus = api.onStatus(() => refresh());
        const stopActivity = api.onActivity((event: AgentsActivityEvent) =>
            setWorking(event.working),
        );
        return () => {
            stopStatus();
            stopActivity();
        };
    }, [api, refresh]);
    return { status, setup, working, refresh };
}

/** A secondary pill at the app's body size (`getButtonClassName` and the size after the merge) */
function PillButton({
    onClick,
    children,
    variant = "secondary",
    ...rest
}: {
    onClick: () => void;
    children: ReactNode;
    variant?: "secondary" | "ghost";
    "aria-label"?: string;
    content?: "icon";
}) {
    const { content, ...aria } = rest;
    return (
        <button
            type="button"
            className={`${getButtonClassName({ variant, size: "compact", content })} text-body`}
            onClick={onClick}
            {...aria}
        >
            {children}
        </button>
    );
}

/** A button that copies `text` and says so for a moment */
function CopyButton({ text, label }: { text: string; label?: ReactNode }) {
    const { t } = useTranslate();
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = setTimeout(() => setCopied(false), 1500);
        return () => clearTimeout(timer);
    }, [copied]);
    return (
        <PillButton
            onClick={() => {
                void navigator.clipboard
                    .writeText(text)
                    .then(() => setCopied(true));
            }}
        >
            {copied ? (
                <CheckIcon size={16} aria-hidden />
            ) : (
                <CopyIcon size={16} aria-hidden />
            )}
            {copied
                ? t("agents.settings.copied")
                : (label ?? t("agents.settings.copy"))}
        </PillButton>
    );
}

/** Text shown as code, selectable, wrapping */
function Code({ children, testId }: { children: string; testId?: string }) {
    return (
        <code
            data-testid={testId}
            className="bg-fg-2 border-stroke rounded-6 text-sub block max-w-full border px-8 py-4 font-mono break-all whitespace-pre-wrap select-text"
        >
            {children}
        </code>
    );
}

/** Why a route didn't start, in one sentence */
function failureKey(state: RouteState): string | null {
    if (state.state !== "failed") return null;
    switch (state.reason) {
        case "port_in_use":
            return "agents.settings.status.portInUse";
        case "path_too_long":
            return "agents.settings.status.pathTooLong";
        case "folder":
            return "agents.settings.status.folder";
        case "in_use":
            return "agents.settings.status.inUse";
        case "connection_file":
            return "agents.settings.status.connectionFile";
        default:
            return "agents.settings.status.error";
    }
}

function StatusLine({
    status,
    working,
}: {
    status: AgentsStatusResponse;
    working: readonly (string | null)[];
}) {
    const { t } = useTranslate();
    const socketFailure = failureKey(status.socket);
    const ready = status.socket.state === "on" || status.url.state === "on";
    let text: string;
    let tone = "text-text-subtitle";
    if (socketFailure) {
        text = t(socketFailure, { port: status.url.port });
        tone = "text-red";
    } else if (working.length > 0)
        text = t("agents.settings.status.working", {
            names: working.map((name) => agentDisplayName(name)).join(", "),
        });
    else if (status.socket.state === "unsupported" && status.url.state !== "on")
        text = t("agents.settings.status.windowsNeedsUrl");
    else if (ready) text = t("agents.settings.status.ready");
    else text = t("agents.settings.status.starting");
    return (
        <p data-testid="agents-status" className={`text-sub ${tone}`}>
            {text}
        </p>
    );
}

/** One way in for one agent app */
function ClientRow({
    name,
    description,
    children,
}: {
    name: ReactNode;
    description?: ReactNode;
    children: ReactNode;
}) {
    return (
        <SettingRow label={name} description={description}>
            <div className="flex flex-wrap items-center justify-end gap-8">
                {children}
            </div>
        </SettingRow>
    );
}

function ConnectPanel({ setup }: { setup: AgentsClientSetup }) {
    const { t } = useTranslate();
    const [failed, setFailed] = useState(false);
    const route: AgentsInstallRequest["route"] = setup.relay ? "relay" : "url";
    const connection: AgentConnection | null = setup.relay
        ? { kind: "relay", relay: setup.relay }
        : setup.url
          ? { kind: "url", route: setup.url }
          : null;
    if (!connection) return null;
    const platform = setup.platform as NodeJS.Platform;
    const install = (client: AgentsInstallRequest["client"]) => {
        setFailed(false);
        void window.electron.agents
            .install({ client, route })
            .then((opened) => setFailed(!opened));
    };
    const command = claudeCodeCommand(connection, platform);
    return (
        <SettingsPanel heading={<T keyName="agents.settings.connect" />}>
            {/* Claude Desktop's bundle runs the relay over the socket: macOS only for now */}
            {setup.relay && platform === "darwin" && (
                <ClientRow
                    name="Claude Desktop" // i18n-ignore: product name
                    description={
                        <T keyName="agents.settings.connect.installDialog" />
                    }
                >
                    <PillButton onClick={() => install("claude-desktop")}>
                        <T
                            keyName="agents.settings.connect.add"
                            params={{ app: "Claude Desktop" }}
                        />
                    </PillButton>
                </ClientRow>
            )}
            <ClientRow
                name="Cursor" // i18n-ignore: product name
                description={
                    <T keyName="agents.settings.connect.installDialog" />
                }
            >
                <PillButton onClick={() => install("cursor")}>
                    <T
                        keyName="agents.settings.connect.add"
                        params={{ app: "Cursor" }}
                    />
                </PillButton>
            </ClientRow>
            <ClientRow
                name="VS Code" // i18n-ignore: product name
                description={
                    <T keyName="agents.settings.connect.installDialog" />
                }
            >
                <PillButton onClick={() => install("vscode")}>
                    <T
                        keyName="agents.settings.connect.add"
                        params={{ app: "VS Code" }}
                    />
                </PillButton>
            </ClientRow>
            <SettingRow
                stacked
                label="Claude Code" // i18n-ignore: product name
                description={<T keyName="agents.settings.connect.claudeCode" />}
            >
                <div className="flex flex-col items-start gap-8">
                    <Code testId="agents-claude-code-command">{command}</Code>
                    <CopyButton text={command} />
                </div>
            </SettingRow>
            <SettingRow
                stacked
                label={<T keyName="agents.settings.connect.other" />}
                description={
                    <T keyName="agents.settings.connect.otherDescription" />
                }
            >
                <div className="flex flex-col items-start gap-8">
                    <Code>{genericConfig(connection)}</Code>
                    <CopyButton text={genericConfig(connection)} />
                </div>
            </SettingRow>
            {failed && (
                <p role="alert" className="text-sub text-red py-12">
                    {t("agents.settings.connect.notOpened")}
                </p>
            )}
        </SettingsPanel>
    );
}

function UrlPanel({
    saved,
    update,
    status,
    setup,
}: {
    saved: Saved;
    update: (next: Partial<Saved>) => void;
    status: AgentsStatusResponse;
    setup: AgentsClientSetup | null;
}) {
    const { t } = useTranslate();
    const [port, setPort] = useState(String(saved.port));
    useEffect(() => setPort(String(saved.port)), [saved.port]);
    const commitPort = () => {
        const value = Number(port);
        if (Number.isInteger(value) && value >= 1024 && value <= 65535)
            update({ port: value });
        else setPort(String(saved.port));
    };
    const urlFailure = failureKey(status.url);
    return (
        <SettingsPanel heading={<T keyName="agents.settings.url" />}>
            <SettingRow
                label={<T keyName="agents.settings.url.toggle" />}
                description={<T keyName="agents.settings.url.description" />}
                htmlFor="agents-url-enabled"
            >
                <Switch
                    id="agents-url-enabled"
                    checked={saved.urlEnabled}
                    onCheckedChange={(checked) =>
                        update({ urlEnabled: checked })
                    }
                />
            </SettingRow>
            {saved.urlEnabled && (
                <>
                    <SettingRow
                        label={<T keyName="agents.settings.url.port" />}
                        description={
                            urlFailure ? (
                                <span className="text-red">
                                    {t(urlFailure, { port: status.url.port })}
                                </span>
                            ) : undefined
                        }
                        htmlFor="agents-port"
                    >
                        <Input
                            id="agents-port"
                            compact
                            inputMode="numeric"
                            className="w-96 text-right"
                            value={port}
                            onChange={(event) => setPort(event.target.value)}
                            onBlur={commitPort}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") commitPort();
                            }}
                        />
                    </SettingRow>
                    {setup?.url && (
                        <>
                            <SettingRow
                                stacked
                                label={
                                    <T keyName="agents.settings.url.address" />
                                }
                            >
                                <div className="flex flex-col items-start gap-8">
                                    <Code testId="agents-url">
                                        {setup.url.url}
                                    </Code>
                                    <CopyButton text={setup.url.url} />
                                </div>
                            </SettingRow>
                            <SettingRow
                                label={
                                    <T keyName="agents.settings.url.token" />
                                }
                                description={
                                    <T keyName="agents.settings.url.tokenDescription" />
                                }
                            >
                                <div className="flex flex-wrap items-center justify-end gap-8">
                                    <CopyButton
                                        text={setup.url.token}
                                        label={t(
                                            "agents.settings.url.copyToken",
                                        )}
                                    />
                                    <PillButton
                                        onClick={() =>
                                            void window.electron.agents.newToken()
                                        }
                                    >
                                        <T keyName="agents.settings.url.newToken" />
                                    </PillButton>
                                </div>
                            </SettingRow>
                        </>
                    )}
                </>
            )}
        </SettingsPanel>
    );
}

function FoldersPanel({
    saved,
    update,
}: {
    saved: Saved;
    update: (next: Partial<Saved>) => void;
}) {
    const { t } = useTranslate();
    const add = () =>
        void window.electron.agents.chooseFolder().then((folder) => {
            if (folder && !saved.allowedFolders.includes(folder))
                update({ allowedFolders: [...saved.allowedFolders, folder] });
        });
    return (
        <SettingsPanel heading={<T keyName="agents.settings.folders" />}>
            <div className="flex flex-col gap-8 py-12">
                <p className="text-sub text-text-subtitle">
                    <T keyName="agents.settings.folders.description" />
                </p>
                {saved.allowedFolders.length === 0 ? (
                    <p
                        className="text-body text-text-subtitle"
                        data-testid="agents-no-folders"
                    >
                        <T keyName="agents.settings.folders.none" />
                    </p>
                ) : (
                    <ul
                        className="flex flex-col gap-4"
                        data-testid="agents-folders"
                    >
                        {saved.allowedFolders.map((folder) => (
                            <li
                                key={folder}
                                className="hover:bg-fg-2 rounded-4 flex items-center justify-between gap-8 px-8 py-4"
                            >
                                <span
                                    className="text-body min-w-0 truncate"
                                    title={folder}
                                >
                                    {folder}
                                </span>
                                <PillButton
                                    variant="ghost"
                                    content="icon"
                                    aria-label={t(
                                        "agents.settings.folders.remove",
                                    )}
                                    onClick={() =>
                                        update({
                                            allowedFolders:
                                                saved.allowedFolders.filter(
                                                    (f) => f !== folder,
                                                ),
                                        })
                                    }
                                >
                                    <XIcon size={16} />
                                </PillButton>
                            </li>
                        ))}
                    </ul>
                )}
                <div>
                    <PillButton variant="secondary" onClick={add}>
                        <FolderPlusIcon size={16} aria-hidden />
                        <T keyName="agents.settings.folders.add" />
                    </PillButton>
                </div>
            </div>
        </SettingsPanel>
    );
}

export default function AgentsSettings() {
    const [saved, update] = useSaved();
    const { status, setup, working } = useServer();
    if (!saved) return null;
    return (
        <div className="flex flex-col gap-16">
            <SettingsPanel>
                <SettingRow
                    label={<T keyName="agents.settings.toggle" />}
                    description={
                        <T keyName="agents.settings.toggleDescription" />
                    }
                    htmlFor="agents-enabled"
                >
                    <Switch
                        id="agents-enabled"
                        checked={saved.enabled}
                        onCheckedChange={(checked) =>
                            update({ enabled: checked })
                        }
                    />
                </SettingRow>
                {saved.enabled && status && (
                    <div className="py-12">
                        <StatusLine status={status} working={working} />
                    </div>
                )}
            </SettingsPanel>
            <p className="text-sub text-text-subtitle">
                <T keyName="agents.settings.limits" />
            </p>
            {saved.enabled && setup && <ConnectPanel setup={setup} />}
            {saved.enabled && status && (
                <UrlPanel
                    saved={saved}
                    update={update}
                    status={status}
                    setup={setup}
                />
            )}
            {saved.enabled && <FoldersPanel saved={saved} update={update} />}
        </div>
    );
}
