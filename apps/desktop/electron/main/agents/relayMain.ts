import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app } from "electron";
import Store from "electron-store";
import { setMainLanguage, t } from "../i18n";
import { agentsFolderPath, socketPathIn } from "./agentsFolder";
import { runRelay } from "./relay";

/**
 * `OpenMarch --mcp-stdio`: the app's executable as the relay (ADR 0022 §2). `start.ts` sends
 * console output to stderr and comes here before anything else loads: no single-instance lock, no
 * window, no GPU, no Dock icon. Stdout carries only MCP messages.
 */
export async function runRelayFromElectron(): Promise<void> {
    app.disableHardwareAcceleration();
    app.dock?.hide();
    const userData = app.getPath("userData");
    const folder = agentsFolderPath(userData);
    let language: unknown;
    try {
        language = new Store().get("language");
    } catch {
        // English, then
    }
    setMainLanguage(language);
    // Chromium's own files go to a scratch profile, never the running app's
    const scratch = mkdtempSync(join(tmpdir(), "openmarch-relay-"));
    app.setPath("userData", scratch);
    app.setPath("sessionData", scratch);

    let code = 0;
    try {
        code = await runRelay({
            stdin: process.stdin,
            stdout: process.stdout,
            log: (message) =>
                process.stderr.write(`OpenMarch relay: ${message}\n`),
            folder,
            socketPath: socketPathIn(folder),
            messages: {
                notRunning: t(
                    process.platform === "win32"
                        ? "agents.relay.unsupported"
                        : "agents.relay.notRunning",
                ),
                connectionLost: t("agents.refusals.connectionLost"),
                notOwned: t("agents.relay.notOwned"),
            },
        });
    } catch (error) {
        process.stderr.write(`OpenMarch relay failed: ${String(error)}\n`);
        code = 1;
    } finally {
        rmSync(scratch, { recursive: true, force: true });
    }
    app.exit(code);
}
