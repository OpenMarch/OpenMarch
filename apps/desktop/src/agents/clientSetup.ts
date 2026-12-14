// cspell:words mcpb MCPB anysphere deeplink
/**
 * How each agent app connects to OpenMarch (ADR 0022 §2 "Client setup"): the shortest way in for
 * each common client. A one-click install where the client has one (Cursor's and VS Code's install
 * links, an `.mcpb` bundle for Claude Desktop), otherwise a command or config to copy. Plain
 * functions of the relay command and the URL route, so main and the Settings window agree, and
 * tests can check them. The app never edits another app's config files.
 */

/** The server's name in every client's config */
export const AGENT_SERVER_NAME = "openmarch";

/** The command a client runs to start the relay (`OpenMarch --mcp-stdio`) */
export interface RelayCommand {
    readonly command: string;
    readonly args: readonly string[];
}

/** The URL route as a client reaches it */
export interface UrlRoute {
    readonly url: string;
    readonly token: string;
}

export type AgentClientId =
    | "claude-desktop"
    | "claudeCode"
    | "cursor"
    | "vscode"
    | "other";

/** What a client needs: the relay (the default) or the URL route */
export type AgentConnection =
    | { readonly kind: "relay"; readonly relay: RelayCommand }
    | { readonly kind: "url"; readonly route: UrlRoute };

/**
 * The relay command for this install. `execPath` is the app's executable; on Linux an AppImage is
 * named by `$APPIMAGE` (not the path inside its temporary mount) and a snap by `/snap/bin/<name>`.
 * Not packaged (development), Electron runs the app's folder. On Linux the relay also asks for
 * Chromium's headless platform, so it runs from a terminal with no display.
 */
export function relayCommandFor({
    platform,
    execPath,
    isPackaged,
    appPath,
    env,
}: {
    platform: NodeJS.Platform;
    execPath: string;
    isPackaged: boolean;
    appPath: string;
    env: Record<string, string | undefined>;
}): RelayCommand {
    let command = execPath;
    if (platform === "linux" && env.APPIMAGE) command = env.APPIMAGE;
    else if (platform === "linux" && env.SNAP && env.SNAP_NAME)
        command = `/snap/bin/${env.SNAP_NAME}`;
    const args = [
        ...(isPackaged ? [] : [appPath]),
        "--mcp-stdio",
        ...(platform === "linux" ? ["--ozone-platform=headless"] : []),
    ];
    return { command, args };
}

/** A client's server config entry (`command`/`args`, or `url` with the token header) */
function serverEntry(connection: AgentConnection): Record<string, unknown> {
    return connection.kind === "relay"
        ? {
              command: connection.relay.command,
              args: [...connection.relay.args],
          }
        : {
              url: connection.route.url,
              headers: { Authorization: `Bearer ${connection.route.token}` },
          };
}

/**
 * Quotes `arg` for a POSIX shell, or for PowerShell and cmd on Windows. The Windows arguments are a
 * program path, a URL and the token header, none of which can hold a double quote, so one there is
 * refused rather than escaped; a trailing backslash is doubled so it doesn't swallow the closing
 * quote.
 */
export function shellQuote(arg: string, platform: NodeJS.Platform): string {
    if (/^[A-Za-z0-9_./:=@%+-]+$/.test(arg)) return arg;
    if (platform === "win32") {
        if (arg.includes('"'))
            throw new Error("A Windows argument can't hold a double quote");
        return `"${arg.replace(/(\\+)$/, "$1$1")}"`;
    }
    return `'${arg.replace(/'/g, `'\\''`)}'`;
}

/** Cursor's install link: `cursor://…/mcp/install?name=…&config=<base64 JSON>` */
export function cursorInstallLink(connection: AgentConnection): string {
    const config = JSON.stringify(serverEntry(connection));
    const base64 = btoa(
        String.fromCharCode(...new TextEncoder().encode(config)),
    );
    return `cursor://anysphere.cursor-deeplink/mcp/install?name=${AGENT_SERVER_NAME}&config=${encodeURIComponent(base64)}`;
}

/** VS Code's install link: `vscode:mcp/install?<JSON>` */
export function vscodeInstallLink(connection: AgentConnection): string {
    const config =
        connection.kind === "relay"
            ? { name: AGENT_SERVER_NAME, ...serverEntry(connection) }
            : {
                  name: AGENT_SERVER_NAME,
                  type: "http",
                  ...serverEntry(connection),
              };
    return `vscode:mcp/install?${encodeURIComponent(JSON.stringify(config))}`;
}

/** The terminal command that adds OpenMarch to Claude Code, for every project */
export function claudeCodeCommand(
    connection: AgentConnection,
    platform: NodeJS.Platform,
): string {
    const q = (arg: string) => shellQuote(arg, platform);
    if (connection.kind === "relay")
        return [
            "claude mcp add --scope user",
            AGENT_SERVER_NAME,
            "--",
            q(connection.relay.command),
            ...connection.relay.args.map(q),
        ].join(" ");
    return [
        "claude mcp add --scope user --transport http",
        AGENT_SERVER_NAME,
        q(connection.route.url),
        "--header",
        q(`Authorization: Bearer ${connection.route.token}`),
    ].join(" ");
}

/** The JSON most other clients take (`mcpServers`), pretty-printed */
export function genericConfig(connection: AgentConnection): string {
    return JSON.stringify(
        { mcpServers: { [AGENT_SERVER_NAME]: serverEntry(connection) } },
        null,
        2,
    );
}

/** Where the Node relay sits inside the `.mcpb` bundle */
export const BUNDLED_RELAY_PATH = "server/relay.js";

/**
 * The `.mcpb` manifest for Claude Desktop (MCPB manifest 0.3): a `node` server whose entry is the
 * small bundled relay (ADR 0022, Implementation notes: "the `.mcpb` bundle holds the small Node
 * relay"), run by Claude Desktop's own Node. It is built when the person clicks, so it names this
 * install's socket; the relay's messages go in the app's language.
 */
export function mcpbManifest({
    version,
    description,
    socketPath,
    messages,
}: {
    version: string;
    description: string;
    socketPath: string;
    messages: { notRunning: string; connectionLost: string; notOwned: string };
}): Record<string, unknown> {
    return {
        manifest_version: "0.3",
        name: AGENT_SERVER_NAME,
        display_name: "OpenMarch", // i18n-ignore: product name
        version,
        description,
        author: { name: "OpenMarch", url: "https://openmarch.com" }, // i18n-ignore: product name
        server: {
            type: "node",
            entry_point: BUNDLED_RELAY_PATH,
            mcp_config: {
                command: "node",
                args: [
                    `\${__dirname}/${BUNDLED_RELAY_PATH}`,
                    "--socket",
                    socketPath,
                    "--not-running",
                    messages.notRunning,
                    "--connection-lost",
                    messages.connectionLost,
                    "--not-owned",
                    messages.notOwned,
                ],
            },
        },
        tools_generated: true,
        compatibility: { platforms: ["darwin"] },
    };
}
