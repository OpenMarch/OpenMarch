// cspell:words mcpb MCPB anysphere deeplink
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { strToU8, zipSync } from "fflate";
import {
    BUNDLED_RELAY_PATH,
    mcpbManifest,
    cursorInstallLink,
    relayCommandFor,
    vscodeInstallLink,
    type AgentConnection,
} from "../../../src/agents/clientSetup";
import {
    AGENTS_CHOOSE_FOLDER_CHANNEL,
    AGENTS_CLIENT_SETUP_CHANNEL,
    AGENTS_INSTALL_CHANNEL,
    type AgentsClientSetup,
    type AgentsInstallRequest,
} from "../../../src/agents/settingsProtocol";
import { t } from "../i18n";
import { MCP_PATH } from "./httpRoute";
import type { AgentsController } from "./agentsController";

/**
 * Client setup for Settings > Experimental > AI agents (ADR 0022 §2 "Client setup"): the relay command for this
 * install, the URL route with its token, one-click installs through each client's own install
 * dialog (Cursor's and VS Code's links, Claude Desktop's `.mcpb`), and the folder picker for the
 * folders agents may read. The app never edits another app's config files. Only the Settings
 * window and the editor reach these; agents can't.
 */

/** This install's relay command */
export function relayCommand() {
    return relayCommandFor({
        platform: process.platform,
        execPath: process.execPath,
        isPackaged: app.isPackaged,
        appPath: app.getAppPath(),
        env: process.env,
    });
}

/** The relay script bundled for `.mcpb` (vite builds it alone, as one file) */
const bundledRelayScript = () => join(__dirname, "../relay/relayNode.js");

function setupOf(controller: AgentsController): AgentsClientSetup {
    const status = controller.status();
    const token = controller.currentToken();
    return {
        platform: process.platform,
        relay: controller.socketPath ? relayCommand() : null,
        url:
            status.url.state === "on" && token
                ? {
                      url: `http://127.0.0.1:${status.url.port}${MCP_PATH}`,
                      token,
                  }
                : null,
    };
}

/** Builds Claude Desktop's `.mcpb` in a new temp folder and returns its path */
function writeMcpbBundle(socketPath: string): string {
    const manifest = mcpbManifest({
        version: app.getVersion(),
        description: t("agents.settings.bundleDescription"),
        socketPath,
        messages: {
            notRunning: t("agents.relay.notRunning"),
            connectionLost: t("agents.refusals.connectionLost"),
            notOwned: t("agents.relay.notOwned"),
        },
    });
    const zip = zipSync({
        "manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
        [BUNDLED_RELAY_PATH]: new Uint8Array(
            readFileSync(bundledRelayScript()),
        ),
    });
    const folder = mkdtempSync(join(tmpdir(), "openmarch-mcpb-"));
    const path = join(folder, "OpenMarch.mcpb");
    writeFileSync(path, zip);
    return path;
}

export function registerClientInstall(controller: AgentsController): void {
    ipcMain.handle(AGENTS_CLIENT_SETUP_CHANNEL, () => setupOf(controller));

    ipcMain.handle(
        AGENTS_INSTALL_CHANNEL,
        async (_event, request: AgentsInstallRequest): Promise<boolean> => {
            const setup = setupOf(controller);
            const connection: AgentConnection | null =
                request?.route === "url"
                    ? setup.url && { kind: "url", route: setup.url }
                    : setup.relay && { kind: "relay", relay: setup.relay };
            if (!connection) return false;
            switch (request.client) {
                case "cursor":
                    await shell.openExternal(cursorInstallLink(connection));
                    return true;
                case "vscode":
                    await shell.openExternal(vscodeInstallLink(connection));
                    return true;
                case "claude-desktop": {
                    if (connection.kind !== "relay" || !controller.socketPath)
                        return false;
                    // Claude Desktop shows its own install dialog for the bundle
                    const failure = await shell.openPath(
                        writeMcpbBundle(controller.socketPath),
                    );
                    return failure === "";
                }
                default:
                    return false;
            }
        },
    );

    ipcMain.handle(AGENTS_CHOOSE_FOLDER_CHANNEL, async (event) => {
        const window = BrowserWindow.fromWebContents(event.sender);
        const options: Electron.OpenDialogOptions = {
            properties: ["openDirectory", "createDirectory"],
            title: t("agents.settings.folders.choose"),
        };
        const result = window
            ? await dialog.showOpenDialog(window, options)
            : await dialog.showOpenDialog(options);
        return result.canceled ? null : (result.filePaths[0] ?? null);
    });
}
