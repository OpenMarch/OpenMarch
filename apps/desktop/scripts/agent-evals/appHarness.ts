// cspell:words ESRCH
import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { readShowState, type ShowState } from "./showState";
import type { McpServerConfig } from "./types";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, "../..");
const MAIN_FILE = path.join(DESKTOP_DIR, "dist-electron/main/index.js");
const RELAY_NODE_FILE = path.join(
    DESKTOP_DIR,
    "dist-electron/relay/relayNode.js",
);
const BLANK_DB = path.join(
    DESKTOP_DIR,
    "electron/database/migrations/_blank.dots",
);

const requireFromDesktop = createRequire(
    path.join(DESKTOP_DIR, "package.json"),
);

function getElectronExecutable(): string {
    return requireFromDesktop("electron") as string;
}

function cleanEnv(
    extra?: Readonly<Record<string, string>>,
): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
        if (k === "ELECTRON_RUN_AS_NODE") continue;
        if (typeof v === "string") out[k] = v;
    }
    if (extra) Object.assign(out, extra);
    return out;
}

export interface RunningAppHandle {
    readonly databasePath: string;
    readonly userDataDir: string;
    readonly socketPath: string;
    readonly mcpServer: McpServerConfig;
    readonly baseline: ShowState;
    close(): Promise<void>;
}

export interface SpawnedAppCleanup {
    readonly close: () => Promise<void>;
    readonly userDataDir: string;
}

/**
 * Builds the `McpServerConfig` that talks to `socketPath` through OpenMarch's
 * bundled Node relay (`dist-electron/relay/relayNode.js`), or through
 * `electron --mcp-stdio` when given a `userDataDir`.
 *
 * Using `relayNode.js` for the model driver avoids spinning up a second Chromium
 * binary on every MCP tool session and requires no display or sandbox flags,
 * while still talking over the exact same Unix socket and `relay.ts` implementation.
 */
export function buildRelayMcpConfig(socketPath: string): McpServerConfig {
    if (!fs.existsSync(RELAY_NODE_FILE)) {
        throw new Error(
            `Missing ${RELAY_NODE_FILE}. Run "pnpm --dir apps/desktop run build" first.`,
        );
    }
    return {
        name: "openmarch",
        command: process.execPath,
        args: [RELAY_NODE_FILE, "--socket", socketPath],
    };
}

function seedDatabase(databasePath: string, seedSql: readonly string[]): void {
    fs.copyFileSync(BLANK_DB, databasePath);
    if (seedSql.length === 0) return;
    const db = new DatabaseSync(databasePath);
    try {
        db.exec("PRAGMA foreign_keys = ON");
        for (const statement of seedSql) {
            db.exec(statement);
        }
    } finally {
        db.close();
    }
}

async function waitForShowReady(
    mcpServer: McpServerConfig,
    timeoutMs: number,
    signal?: AbortSignal,
): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let lastError = "timed out waiting for OpenMarch MCP server";
    while (Date.now() < deadline) {
        if (signal?.aborted) {
            throw new Error("Aborted while waiting for OpenMarch MCP server");
        }
        const transport = new StdioClientTransport({
            command: mcpServer.command,
            args: [...mcpServer.args],
            env: cleanEnv(mcpServer.env),
            stderr: "pipe",
        });
        const client = new Client(
            { name: "Eval Readiness Probe", version: "1.0.0" },
            { capabilities: {} },
        );
        try {
            await client.connect(transport);
            const res = await client.callTool({
                name: "get_show_summary",
                arguments: {},
            });
            const ok =
                !res.isError &&
                "structuredContent" in res &&
                res.structuredContent &&
                typeof res.structuredContent === "object" &&
                (res.structuredContent as { ok?: unknown }).ok === true;
            if (ok) {
                await client.close().catch(() => undefined);
                return;
            }
            lastError = `get_show_summary not ready: ${JSON.stringify(res.structuredContent ?? res.content)}`;
        } catch (err) {
            lastError = err instanceof Error ? err.message : String(err);
        } finally {
            await client.close().catch(() => undefined);
        }
        await new Promise((r) => setTimeout(r, 400));
    }
    throw new Error(
        `OpenMarch did not become ready for MCP calls: ${lastError}`,
    );
}

async function waitForSocketFile(
    socketPath: string,
    child: ChildProcess,
    logs: readonly string[],
    deadline: number,
    signal?: AbortSignal,
): Promise<void> {
    while (!fs.existsSync(socketPath)) {
        if (signal?.aborted) {
            throw new Error("Aborted while waiting for agents socket");
        }
        if (child.exitCode !== null) {
            throw new Error(
                `Electron exited early (code ${child.exitCode}) before creating ${socketPath}.\n${logs.slice(-20).join("")}`,
            );
        }
        if (Date.now() >= deadline) {
            throw new Error(
                `Timed out waiting for agents socket at ${socketPath}.\n${logs.slice(-20).join("")}`,
            );
        }
        await new Promise((r) => setTimeout(r, 200));
    }
}

function signalChildTree(child: ChildProcess, signal: NodeJS.Signals): void {
    if (process.platform !== "win32" && child.pid) {
        try {
            process.kill(-child.pid, signal);
            return;
        } catch {
            // Fall through to direct child kill if the process group already exited.
        }
    }
    try {
        child.kill(signal);
    } catch {
        // Ignore if child already exited.
    }
}

function hasLiveLinuxProcessInGroup(groupId: number): boolean | null {
    if (process.platform !== "linux") return null;
    try {
        const entries = fs.readdirSync("/proc");
        for (const entry of entries) {
            if (!/^\d+$/.test(entry)) continue;
            let stat: string;
            try {
                stat = fs.readFileSync(`/proc/${entry}/stat`, "utf8");
            } catch {
                continue;
            }
            const closeParen = stat.lastIndexOf(")");
            if (closeParen < 0) continue;
            // After ") ": state, parent pid, process group id ...
            const fields = stat.slice(closeParen + 2).split(" ");
            const state = fields[0];
            const procGroupId = Number(fields[2]);
            if (procGroupId === groupId && state !== "Z" && state !== "X") {
                return true;
            }
        }
        return false;
    } catch {
        return null;
    }
}

export function isProcessGroupAlive(groupId: number): boolean {
    try {
        process.kill(-groupId, 0);
    } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        return code === "EPERM";
    }
    // On Linux (especially in containers/sandboxes without a reaping PID 1),
    // kill(-groupId, 0) succeeds for dead zombies (state Z). Confirm at least one
    // non-zombie process still belongs to the group.
    const liveInProc = hasLiveLinuxProcessInGroup(groupId);
    return liveInProc ?? true;
}

async function waitForProcessGroupExit(
    child: ChildProcess,
    timeoutMs: number,
): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    const groupId = process.platform !== "win32" ? child.pid : undefined;

    while (Date.now() < deadline) {
        const childExited =
            child.exitCode !== null || child.signalCode !== null;
        const groupAlive = groupId
            ? isProcessGroupAlive(groupId)
            : !childExited;
        if (childExited && !groupAlive) {
            return true;
        }
        await new Promise((r) => setTimeout(r, 50));
    }

    const childExited = child.exitCode !== null || child.signalCode !== null;
    const groupAlive = groupId ? isProcessGroupAlive(groupId) : !childExited;
    return childExited && !groupAlive;
}

/**
 * Terminates a detached child and its entire process group (e.g. `xvfb-run`, `Xvfb`,
 * Electron main, and Chromium helper processes), polling `process.kill(-groupId, 0)` until
 * `ESRCH` so callers never race dying helpers when deleting temp directories.
 */
export async function terminateProcessGroup(
    child: ChildProcess,
    graceMs = 5_000,
): Promise<void> {
    const groupId = process.platform !== "win32" ? child.pid : undefined;
    const alreadyExited =
        (child.exitCode !== null || child.signalCode !== null) &&
        (!groupId || !isProcessGroupAlive(groupId));
    if (alreadyExited) {
        return;
    }

    signalChildTree(child, "SIGTERM");
    const exitedCleanly = await waitForProcessGroupExit(child, graceMs);
    if (exitedCleanly) {
        return;
    }

    signalChildTree(child, "SIGKILL");
    await waitForProcessGroupExit(child, 3_000);
}

function buildAppLaunchCommand(
    databasePath: string,
    userDataDir: string,
): { command: string; args: string[] } {
    const electronBin = getElectronExecutable();
    const electronArgs = [
        ...(process.platform === "linux" ? ["--no-sandbox"] : []),
        MAIN_FILE,
        databasePath,
        "--no-audio",
        "--disable-audio-output",
        "--disable-audio-input",
        `--user-data-dir=${userDataDir}`,
    ];
    const useXvfb = process.platform === "linux" && !process.env.DISPLAY;
    return useXvfb
        ? {
              command: "xvfb-run",
              args: [
                  "-a",
                  "--server-args=-screen 0 1600x1000x24",
                  electronBin,
                  ...electronArgs,
              ],
          }
        : { command: electronBin, args: electronArgs };
}

function prepareSeededAppDir(
    seedSql: readonly string[],
    initialSettings?: Readonly<Record<string, unknown>>,
): { userDataDir: string; databasePath: string; baseline: ShowState } {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "om-eval-"));
    const databasePath = path.join(userDataDir, "show.dots");
    seedDatabase(databasePath, seedSql);

    // Pre-seed electron-store settings so AI agents are enabled from startup
    // and the task's starting mode / privacy flags are deterministic.
    const initialConfig: Record<string, unknown> = {
        agentsEnabled: true,
        editorMode: "basic",
        optOutAnalytics: true,
        ...(initialSettings ?? {}),
    };
    fs.writeFileSync(
        path.join(userDataDir, "config.json"),
        JSON.stringify(initialConfig, null, 2),
        "utf8",
    );
    const baseline = readShowState(databasePath, userDataDir);
    return { userDataDir, databasePath, baseline };
}

/**
 * Launches a real, isolated OpenMarch desktop instance for one eval task:
 * - seeds a fresh `.dots` file from `_blank.dots` + `seedSql`;
 * - pre-enables `agentsEnabled: true` in its short temp `userDataDir/config.json`;
 * - runs under `xvfb-run -a` automatically on Linux when `DISPLAY` is unset;
 * - waits until the Unix socket is listening and `get_show_summary` succeeds.
 */
export async function launchEvalApp(options: {
    readonly seedSql: readonly string[];
    readonly initialSettings?: Readonly<Record<string, unknown>>;
    readonly readyTimeoutMs?: number;
    readonly signal?: AbortSignal;
    readonly onSpawn?: (cleanup: SpawnedAppCleanup) => void;
}): Promise<RunningAppHandle> {
    if (!fs.existsSync(MAIN_FILE)) {
        throw new Error(
            `Missing ${MAIN_FILE}. Run "pnpm --dir apps/desktop run build" first.`,
        );
    }

    const { userDataDir, databasePath, baseline } = prepareSeededAppDir(
        options.seedSql,
        options.initialSettings,
    );
    const { command, args } = buildAppLaunchCommand(databasePath, userDataDir);

    const child: ChildProcess = spawn(command, args, {
        cwd: DESKTOP_DIR,
        env: cleanEnv({
            NODE_ENV: "development",
            OPENMARCH_WORKING_COPY: "0",
        }),
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
    });

    const logs: string[] = [];
    child.stdout?.on("data", (d: Buffer) => logs.push(d.toString("utf8")));
    child.stderr?.on("data", (d: Buffer) => logs.push(d.toString("utf8")));

    const socketPath = path.join(userDataDir, "agents", "mcp.sock");
    const deadline = Date.now() + (options.readyTimeoutMs ?? 30_000);
    let closePromise: Promise<void> | null = null;
    const close = (): Promise<void> => {
        if (!closePromise) {
            closePromise = terminateProcessGroup(child);
        }
        return closePromise;
    };

    options.onSpawn?.({ close, userDataDir });

    try {
        await waitForSocketFile(
            socketPath,
            child,
            logs,
            deadline,
            options.signal,
        );
        const mcpServer = buildRelayMcpConfig(socketPath);
        await waitForShowReady(
            mcpServer,
            Math.max(5_000, deadline - Date.now()),
            options.signal,
        );
        return {
            databasePath,
            userDataDir,
            socketPath,
            mcpServer,
            baseline,
            close,
        };
    } catch (error) {
        await close();
        fs.rmSync(userDataDir, { recursive: true, force: true });
        throw error;
    }
}
