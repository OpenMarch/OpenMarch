import { BrowserWindow, ipcMain, type WebContents } from "electron";
import {
    AGENTS_READY_CHANNEL,
    AGENTS_RESULT_CHANNEL,
} from "../../../src/agents/protocol";
import {
    AGENTS_ACTIVITY_CHANNEL,
    AGENTS_NEW_TOKEN_CHANNEL,
    AGENTS_STATUS_CHANNEL,
    AGENTS_STATUS_CHANGED_CHANNEL,
    type AgentsActivityEvent,
} from "../../../src/agents/settingsProtocol";
import { t } from "../i18n";
import { agentsFolderPath } from "./agentsFolder";
import { AgentsController } from "./agentsController";
import { readAgentsSettings } from "./agentsSettings";
import { CallQueue } from "./callQueue";
import { createAgentServerFactory, type MainRefusalCode } from "./mcpServer";
import { RendererBridge } from "./rendererBridge";
import { registerClientInstall } from "./clientInstall";

/**
 * Wires the agents server into the app (ADR 0022): the renderer bridge on the editor window, the
 * queue, the routes the Agents settings ask for, and the IPC the Settings window reads its status
 * from. Main is only the transport.
 */

const REFUSAL_KEYS: Record<MainRefusalCode, string> = {
    busy: "agents.refusals.busy",
    cancelled: "commands.refusals.cancelled",
    app_closed: "agents.refusals.appClosed",
    internal_error: "commands.refusals.internalError",
};

export interface AgentsHost {
    /** Calls go to this window's renderer once it says it is ready */
    attachWindow(window: BrowserWindow): void;
    /** Re-reads the Agents settings and turns routes on or off */
    applySettings(): Promise<void>;
    close(): Promise<void>;
}

export function startAgentsHost({
    userData,
    version,
    getSetting,
}: {
    userData: string;
    version: string;
    getSetting: (key: string) => unknown;
}): AgentsHost {
    const bridge = new RendererBridge();
    const onError = (error: unknown) =>
        // The message only: an error here can carry a request, and never the token
        console.error(
            "Agents:",
            error instanceof Error
                ? `${error.name}: ${error.message}`
                : "error",
        );
    let editor: WebContents | null = null;
    /** Calls running now, by client, for the "agent at work" indicator */
    const working = new Map<string, number>();

    const broadcast = (channel: string, payload: unknown) => {
        for (const window of BrowserWindow.getAllWindows())
            if (!window.isDestroyed())
                window.webContents.send(channel, payload);
    };

    const controller = new AgentsController({
        folder: agentsFolderPath(userData),
        version,
        onError,
        factory: createAgentServerFactory({
            bridge,
            queue: new CallQueue(),
            version,
            reason: (code) => t(REFUSAL_KEYS[code]),
            onError,
            onActivity: ({ client, tool, phase }) => {
                const name = client ?? "";
                const count =
                    (working.get(name) ?? 0) + (phase === "start" ? 1 : -1);
                if (count > 0) working.set(name, count);
                else working.delete(name);
                broadcast(AGENTS_ACTIVITY_CHANNEL, {
                    client,
                    tool,
                    phase,
                    working: [...working.keys()].map((n) =>
                        n === "" ? null : n,
                    ),
                } satisfies AgentsActivityEvent);
            },
        }),
    });
    controller.onStatus((status) =>
        broadcast(AGENTS_STATUS_CHANGED_CHANNEL, status),
    );

    ipcMain.on(AGENTS_READY_CHANNEL, (event, payload) => {
        if (event.senderFrame !== event.sender.mainFrame) return;
        bridge.onReady(event.sender.id, payload);
    });
    ipcMain.on(AGENTS_RESULT_CHANNEL, (event, payload) => {
        if (event.senderFrame !== event.sender.mainFrame) return;
        bridge.onResult(event.sender.id, payload);
    });
    ipcMain.handle(AGENTS_STATUS_CHANNEL, () => ({
        ...controller.status(),
        socketPath: controller.socketPath,
        token: controller.currentToken(),
    }));
    ipcMain.handle(AGENTS_NEW_TOKEN_CHANNEL, async () => {
        await controller.newToken();
        return controller.currentToken();
    });

    registerClientInstall(controller);

    const applySettings = () =>
        controller.apply(readAgentsSettings(getSetting));
    void applySettings();

    return {
        attachWindow(window) {
            const contents = window.webContents;
            if (editor === contents) return;
            editor = contents;
            bridge.attach({
                id: contents.id,
                send: (channel, payload) => {
                    if (!contents.isDestroyed())
                        contents.send(channel, payload);
                },
            });
            // A reload or navigation ends the calls in flight; the renderer says when it is back
            contents.on("did-start-navigation", (details) => {
                if (details.isMainFrame && !details.isSameDocument)
                    bridge.closed();
            });
            contents.on("render-process-gone", () => bridge.closed());
            contents.once("destroyed", () => {
                if (editor === contents) editor = null;
                bridge.closed();
            });
        },
        applySettings,
        close: () => controller.close(),
    };
}
