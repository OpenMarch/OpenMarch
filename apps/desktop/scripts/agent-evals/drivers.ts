// cspell:words mcps
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { terminateProcessGroup } from "./appHarness";
import type {
    AgentDriver,
    DriverResult,
    DriverRunOptions,
    ToolCallRecord,
} from "./types";

/**
 * Strips `ELECTRON_RUN_AS_NODE` from inherited environment so child MCP relays
 * spawned by `claude` or `cursor-agent` start Electron normally even when the
 * harness is run from an Electron-hosted terminal.
 */
function cleanEnv(
    baseEnv: NodeJS.ProcessEnv = process.env,
    extra?: Readonly<Record<string, string>>,
): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(baseEnv)) {
        if (k === "ELECTRON_RUN_AS_NODE") continue;
        if (typeof v === "string") out[k] = v;
    }
    if (extra) {
        Object.assign(out, extra);
    }
    return out;
}

export const CLAUDE_ISOLATION_SETTINGS = JSON.stringify({
    autoMemoryEnabled: false,
});

/**
 * Builds the `claude -p` argument list with strict isolation from the host user's
 * Claude Code setup:
 * - `--setting-sources project` skips `~/.claude/CLAUDE.md`, user settings, and user hooks
 *   (and `workDir` is an empty temp dir with no project `.claude` files);
 * - `--strict-mcp-config` loads only the task's `--mcp-config` server;
 * - `--tools ""` removes all built-in file/shell/web tools;
 * - `--settings '{"autoMemoryEnabled":false}'` + `--no-session-persistence` prevents
 *   auto-memory and `~/.claude/projects/<slug>` directories from being created;
 * - `--disable-slash-commands` disables user/plugin skills and commands.
 */
export function buildClaudeArgs(options: {
    readonly prompt: string;
    readonly mcpConfigPath: string;
    readonly model?: string;
}): string[] {
    return [
        "-p",
        options.prompt,
        "--mcp-config",
        options.mcpConfigPath,
        "--strict-mcp-config",
        "--setting-sources",
        "project",
        "--settings",
        CLAUDE_ISOLATION_SETTINGS,
        "--tools",
        "",
        "--permission-mode",
        "bypassPermissions",
        "--output-format",
        "stream-json",
        "--verbose",
        "--no-session-persistence",
        "--disable-slash-commands",
        ...(options.model ? ["--model", options.model] : []),
    ];
}

export function buildClaudeEnv(
    baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
    return cleanEnv(baseEnv, {
        CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    });
}

function hasFlagValue(
    args: readonly string[],
    flag: string,
    expectedValue: string,
): boolean {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] === expectedValue;
}

/**
 * Startup invariant: refuses to launch `claude -p` if any isolation flag or
 * environment guard is missing.
 */
export function assertClaudeIsolation(
    args: readonly string[],
    env: Readonly<Record<string, string>>,
): void {
    const checks: [boolean, string][] = [
        [
            hasFlagValue(args, "--setting-sources", "project"),
            "missing --setting-sources project",
        ],
        [args.includes("--strict-mcp-config"), "missing --strict-mcp-config"],
        [hasFlagValue(args, "--tools", ""), 'missing --tools ""'],
        [
            hasFlagValue(args, "--settings", CLAUDE_ISOLATION_SETTINGS),
            "missing --settings autoMemoryEnabled=false",
        ],
        [
            args.includes("--no-session-persistence"),
            "missing --no-session-persistence",
        ],
        [
            args.includes("--disable-slash-commands"),
            "missing --disable-slash-commands",
        ],
        [
            env.CLAUDE_CODE_DISABLE_AUTO_MEMORY === "1",
            "missing CLAUDE_CODE_DISABLE_AUTO_MEMORY=1",
        ],
        [
            !("ELECTRON_RUN_AS_NODE" in env),
            "ELECTRON_RUN_AS_NODE must be stripped",
        ],
    ];
    const failures = checks.filter(([ok]) => !ok).map(([, msg]) => msg);
    if (failures.length > 0) {
        throw new Error(
            `Claude eval driver isolation check failed: ${failures.join("; ")}`,
        );
    }
}

function messageBlocks(
    event: Record<string, unknown>,
): Record<string, unknown>[] {
    if (!event.message || typeof event.message !== "object") return [];
    const content = (event.message as { content?: unknown }).content;
    if (!Array.isArray(content)) return [];
    return content.filter((b): b is Record<string, unknown> =>
        Boolean(b && typeof b === "object"),
    );
}

/**
 * Parses NDJSON `stream-json` lines emitted by `claude -p --output-format stream-json --verbose`
 * (and compatible CLIs) into tool call records and final assistant text.
 */
export function parseClaudeStreamJson(stdout: string): {
    toolCalls: ToolCallRecord[];
    finalText: string;
} {
    const callsById = new Map<
        string,
        { tool: string; input: unknown; output?: unknown; isError?: boolean }
    >();
    const orderedIds: string[] = [];
    let finalText = "";

    for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("{")) continue;
        let event: Record<string, unknown>;
        try {
            event = JSON.parse(trimmed) as Record<string, unknown>;
        } catch {
            continue;
        }

        if (event.type === "assistant") {
            for (const b of messageBlocks(event)) {
                if (b.type === "tool_use" && typeof b.name === "string") {
                    const id =
                        typeof b.id === "string"
                            ? b.id
                            : `call_${orderedIds.length}`;
                    callsById.set(id, { tool: b.name, input: b.input });
                    orderedIds.push(id);
                } else if (b.type === "text" && typeof b.text === "string") {
                    finalText = b.text;
                }
            }
        } else if (event.type === "user") {
            for (const b of messageBlocks(event)) {
                if (
                    b.type === "tool_result" &&
                    typeof b.tool_use_id === "string"
                ) {
                    const existing = callsById.get(b.tool_use_id);
                    if (existing) {
                        existing.output = b.content;
                        existing.isError = Boolean(b.is_error);
                    }
                }
            }
        } else if (
            event.type === "result" &&
            typeof event.result === "string"
        ) {
            finalText = event.result;
        }
    }

    const toolCalls: ToolCallRecord[] = orderedIds
        .map((id) => callsById.get(id))
        .filter((c): c is NonNullable<typeof c> => c !== undefined);

    return { toolCalls, finalText };
}

interface SubprocessOutput {
    exitCode: number | null;
    stdout: string;
    stderr: string;
    durationMs: number;
    timedOut: boolean;
    aborted: boolean;
}

const ABORTED_SUBPROCESS: SubprocessOutput = {
    exitCode: null,
    stdout: "",
    stderr: "",
    durationMs: 0,
    timedOut: false,
    aborted: true,
};

function runSubprocess(
    command: string,
    args: readonly string[],
    options: {
        cwd: string;
        env: Record<string, string>;
        timeoutMs: number;
        signal?: AbortSignal;
        onSpawn?: (close: () => Promise<void>) => void;
    },
): Promise<SubprocessOutput> {
    if (options.signal?.aborted) {
        return Promise.resolve(ABORTED_SUBPROCESS);
    }

    return new Promise((resolve, reject) => {
        const start = Date.now();
        const child = spawn(command, [...args], {
            cwd: options.cwd,
            env: options.env,
            detached: process.platform !== "win32",
            stdio: ["ignore", "pipe", "pipe"],
        });

        let closePromise: Promise<void> | null = null;
        const close = (): Promise<void> => {
            closePromise ??= terminateProcessGroup(child, 3_000);
            return closePromise;
        };
        options.onSpawn?.(close);

        let stdout = "";
        let stderr = "";
        let timedOut = false;
        let aborted = false;
        child.stdout.on("data", (chunk: Buffer) => {
            stdout += chunk.toString("utf8");
        });
        child.stderr.on("data", (chunk: Buffer) => {
            stderr += chunk.toString("utf8");
        });

        const onAbort = () => {
            aborted = true;
            void close();
        };
        options.signal?.addEventListener("abort", onAbort, { once: true });
        const timer = setTimeout(() => {
            timedOut = true;
            void close();
        }, options.timeoutMs);

        const detach = () => {
            clearTimeout(timer);
            options.signal?.removeEventListener("abort", onAbort);
        };
        child.on("error", (err) => {
            detach();
            reject(err);
        });
        child.on("close", (code) => {
            detach();
            resolve({
                exitCode: code,
                stdout,
                stderr,
                durationMs: Date.now() - start,
                timedOut,
                aborted,
            });
        });
    });
}

/**
 * Claude Code CLI driver (`claude -p`).
 * Runs in an empty temp working directory with `--setting-sources project`,
 * `--tools ""`, `--strict-mcp-config`, `--no-session-persistence`, and auto-memory
 * disabled so no user CLAUDE.md, user hooks, user memory, or other MCP servers
 * reach the model and the model must solve every task purely through OpenMarch's MCP tools.
 */
export const claudeDriver: AgentDriver = {
    id: "claude",
    description:
        "Claude Code CLI (`claude -p`) with --setting-sources project, --strict-mcp-config, and MCP-only tools",
    async run(options: DriverRunOptions): Promise<DriverResult> {
        const mcpConfigPath = path.join(options.workDir, "mcp-config.json");
        const serverEntry: Record<string, unknown> = {
            command: options.mcpServer.command,
            args: [...options.mcpServer.args],
        };
        if (
            options.mcpServer.env &&
            Object.keys(options.mcpServer.env).length > 0
        ) {
            serverEntry.env = options.mcpServer.env;
        }
        fs.writeFileSync(
            mcpConfigPath,
            JSON.stringify(
                { mcpServers: { [options.mcpServer.name]: serverEntry } },
                null,
                2,
            ),
            "utf8",
        );

        const args = buildClaudeArgs({
            prompt: options.prompt,
            mcpConfigPath,
            model: options.model,
        });
        const env = buildClaudeEnv();
        assertClaudeIsolation(args, env);

        try {
            const proc = await runSubprocess("claude", args, {
                cwd: options.workDir,
                env,
                timeoutMs: options.timeoutMs,
                signal: options.signal,
                onSpawn: options.onSpawn,
            });
            const { toolCalls, finalText } = parseClaudeStreamJson(proc.stdout);
            return {
                exitCode: proc.exitCode,
                durationMs: proc.durationMs,
                toolCalls,
                finalText,
                stderr: proc.stderr,
                ...(proc.aborted
                    ? { error: "Aborted by signal" }
                    : proc.timedOut
                      ? { error: `Timed out after ${options.timeoutMs} ms` }
                      : proc.exitCode !== 0
                        ? { error: `claude exited with code ${proc.exitCode}` }
                        : {}),
            };
        } catch (err) {
            return {
                exitCode: null,
                durationMs: 0,
                toolCalls: [],
                finalText: "",
                stderr: "",
                error: err instanceof Error ? err.message : String(err),
            };
        }
    },
};

/**
 * Experimental Cursor Agent CLI driver (`cursor-agent -p`).
 * Untested: `cursor-agent --force` does not isolate built-in tools or user MCP config,
 * and its stream-json schema may differ from Claude's.
 */
export const cursorAgentDriver: AgentDriver = {
    id: "cursor",
    description:
        "Experimental Cursor CLI (`cursor-agent -p`, untested; lacks full tool/config isolation)",
    async run(options: DriverRunOptions): Promise<DriverResult> {
        const cursorDir = path.join(options.workDir, ".cursor");
        fs.mkdirSync(cursorDir, { recursive: true });
        const mcpConfigPath = path.join(cursorDir, "mcp.json");
        fs.writeFileSync(
            mcpConfigPath,
            JSON.stringify(
                {
                    mcpServers: {
                        [options.mcpServer.name]: {
                            command: options.mcpServer.command,
                            args: [...options.mcpServer.args],
                            ...(options.mcpServer.env
                                ? { env: options.mcpServer.env }
                                : {}),
                        },
                    },
                },
                null,
                2,
            ),
            "utf8",
        );

        const args = [
            "-p",
            options.prompt,
            "--force",
            "--approve-mcps",
            "--output-format",
            "stream-json",
            ...(options.model ? ["--model", options.model] : []),
        ];

        try {
            const proc = await runSubprocess("cursor-agent", args, {
                cwd: options.workDir,
                env: cleanEnv(),
                timeoutMs: options.timeoutMs,
                signal: options.signal,
                onSpawn: options.onSpawn,
            });
            const { toolCalls, finalText } = parseClaudeStreamJson(proc.stdout);
            return {
                exitCode: proc.exitCode,
                durationMs: proc.durationMs,
                toolCalls,
                finalText,
                stderr: proc.stderr,
                ...(proc.aborted
                    ? { error: "Aborted by signal" }
                    : proc.timedOut
                      ? { error: `Timed out after ${options.timeoutMs} ms` }
                      : proc.exitCode !== 0
                        ? {
                              error: `cursor-agent exited with code ${proc.exitCode}`,
                          }
                        : {}),
            };
        } catch (err) {
            return {
                exitCode: null,
                durationMs: 0,
                toolCalls: [],
                finalText: "",
                stderr: "",
                error: err instanceof Error ? err.message : String(err),
            };
        }
    },
};

export const DRIVERS: Readonly<Record<string, AgentDriver>> = {
    claude: claudeDriver,
    cursor: cursorAgentDriver,
};

export function getDriver(id: string): AgentDriver {
    const driver = DRIVERS[id];
    if (!driver) {
        throw new Error(
            `Unknown driver "${id}". Available drivers: ${Object.keys(DRIVERS).join(", ")}`,
        );
    }
    return driver;
}
