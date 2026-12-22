import type { ShowState } from "./showState";

export interface McpServerConfig {
    readonly name: string;
    readonly command: string;
    readonly args: readonly string[];
    readonly env?: Readonly<Record<string, string>>;
}

export interface ToolCallRecord {
    readonly tool: string;
    readonly input: unknown;
    readonly output?: unknown;
    readonly isError?: boolean;
}

export interface DriverRunOptions {
    readonly prompt: string;
    readonly mcpServer: McpServerConfig;
    /** Isolated working directory (outside the repo so the model relies only on MCP). */
    readonly workDir: string;
    readonly timeoutMs: number;
    readonly model?: string;
    readonly signal?: AbortSignal;
    readonly onSpawn?: (close: () => Promise<void>) => void;
}

export interface DriverResult {
    readonly exitCode: number | null;
    readonly durationMs: number;
    readonly toolCalls: readonly ToolCallRecord[];
    readonly finalText: string;
    readonly stderr: string;
    readonly error?: string;
}

/**
 * Pluggable model CLI driver (e.g. `claude -p`, `cursor-agent`).
 * Any CLI that can accept a prompt and an MCP stdio server config plugs in here.
 */
export interface AgentDriver {
    readonly id: string;
    readonly description: string;
    run(options: DriverRunOptions): Promise<DriverResult>;
}

export interface CheckResult {
    readonly pass: boolean;
    readonly details: readonly string[];
}

export interface CheckContext {
    readonly databasePath: string;
    readonly userDataDir?: string;
    /** Baseline show state captured before the model ran; computed from `seedSql` if omitted. */
    readonly baseline?: ShowState;
}

export interface EvalTask {
    readonly id: string;
    readonly title: string;
    /** Plain-words director request sent verbatim to the model. */
    readonly prompt: string;
    /** SQL statements applied to `_blank.dots` before launching OpenMarch for this task. */
    readonly seedSql: readonly string[];
    /** Initial editor mode written to `config.json` before launch (defaults to "basic"). */
    readonly initialSettings?: Readonly<Record<string, unknown>>;
    /** Deterministic checker that inspects the persisted show state, never the transcript. */
    readonly check: (ctx: CheckContext) => CheckResult;
}

export type TaskStatus = "pass" | "fail" | "error";

export interface TaskReport {
    readonly id: string;
    readonly title: string;
    readonly prompt: string;
    readonly status: TaskStatus;
    readonly pass: boolean;
    readonly checkDetails: readonly string[];
    readonly durationMs: number;
    readonly exitCode: number | null;
    readonly toolCalls: readonly ToolCallRecord[];
    readonly finalText: string;
    readonly error?: string;
}

export interface EvalReport {
    readonly startedAt: string;
    readonly driver: string;
    readonly model?: string;
    readonly passed: number;
    readonly failed: number;
    readonly errored: number;
    readonly total: number;
    readonly tasks: readonly TaskReport[];
}
