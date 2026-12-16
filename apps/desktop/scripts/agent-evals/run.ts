// cspell:words evals
/* eslint-disable no-console */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
    buildRelayMcpConfig,
    launchEvalApp,
    type RunningAppHandle,
    type SpawnedAppCleanup,
} from "./appHarness";
import { DRIVERS, getDriver } from "./drivers";
import { readShowState, type ShowState } from "./showState";
import { EVAL_TASKS } from "./tasks";
import type {
    AgentDriver,
    DriverResult,
    EvalReport,
    EvalTask,
    TaskReport,
    ToolCallRecord,
} from "./types";

export interface CliOptions {
    driver: string;
    model?: string;
    taskIds: string[];
    timeoutMs: number;
    outDir: string;
    socketPath?: string;
    showPath?: string;
    userDataDir?: string;
    listTasks: boolean;
}

export class CleanupTracker {
    private readonly closes = new Set<() => Promise<void>>();
    private readonly tempDirs = new Set<string>();

    addClose(close: () => Promise<void>): void {
        this.closes.add(close);
    }

    removeClose(close: () => Promise<void>): void {
        this.closes.delete(close);
    }

    addTempDir(dir: string): void {
        this.tempDirs.add(dir);
    }

    removeTempDir(dir: string): void {
        this.tempDirs.delete(dir);
    }

    async cleanupAll(): Promise<void> {
        const closeFns = [...this.closes];
        this.closes.clear();
        await Promise.allSettled(closeFns.map((fn) => fn()));

        const dirs = [...this.tempDirs];
        this.tempDirs.clear();
        for (const dir of dirs) {
            try {
                fs.rmSync(dir, { recursive: true, force: true });
            } catch {
                // Best-effort temp cleanup during shutdown.
            }
        }
    }
}

export function countMcpToolCalls(
    toolCalls: readonly ToolCallRecord[],
    serverName = "openmarch",
): number {
    const prefix = `mcp__${serverName}__`;
    return toolCalls.filter((call) => call.tool.startsWith(prefix)).length;
}

export function gradeTaskRun(options: {
    readonly task: EvalTask;
    readonly driverRes: DriverResult;
    readonly databasePath: string;
    readonly userDataDir?: string;
    readonly baseline?: ShowState;
    readonly mcpServerName?: string;
}): TaskReport {
    const { task, driverRes, databasePath, userDataDir, baseline } = options;
    const mcpCalls = countMcpToolCalls(
        driverRes.toolCalls,
        options.mcpServerName ?? "openmarch",
    );

    if (driverRes.error) {
        return {
            id: task.id,
            title: task.title,
            prompt: task.prompt,
            status: "error",
            pass: false,
            checkDetails: [],
            durationMs: driverRes.durationMs,
            exitCode: driverRes.exitCode,
            toolCalls: driverRes.toolCalls,
            finalText: driverRes.finalText,
            error: driverRes.error,
        };
    }

    if (mcpCalls === 0) {
        return {
            id: task.id,
            title: task.title,
            prompt: task.prompt,
            status: "error",
            pass: false,
            checkDetails: [],
            durationMs: driverRes.durationMs,
            exitCode: driverRes.exitCode,
            toolCalls: driverRes.toolCalls,
            finalText: driverRes.finalText,
            error: "Model made 0 OpenMarch MCP tool calls (did not connect to MCP server or ran no MCP tools)",
        };
    }

    try {
        const check = task.check({ databasePath, userDataDir, baseline });
        return {
            id: task.id,
            title: task.title,
            prompt: task.prompt,
            status: check.pass ? "pass" : "fail",
            pass: check.pass,
            checkDetails: check.details,
            durationMs: driverRes.durationMs,
            exitCode: driverRes.exitCode,
            toolCalls: driverRes.toolCalls,
            finalText: driverRes.finalText,
        };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
            id: task.id,
            title: task.title,
            prompt: task.prompt,
            status: "error",
            pass: false,
            checkDetails: [],
            durationMs: driverRes.durationMs,
            exitCode: driverRes.exitCode,
            toolCalls: driverRes.toolCalls,
            finalText: driverRes.finalText,
            error: `Checker threw: ${message}`,
        };
    }
}

function parseArgs(argv: readonly string[]): CliOptions {
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const opts: CliOptions = {
        driver: "claude",
        taskIds: [],
        timeoutMs: 120_000,
        outDir: path.join(os.tmpdir(), `openmarch-agent-evals-${timestamp}`),
        listTasks: false,
    };

    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i]!;
        const next = () => {
            const val = argv[i + 1];
            if (!val) throw new Error(`Missing value for ${arg}`);
            i += 1;
            return val;
        };
        switch (arg) {
            case "--driver":
                opts.driver = next();
                break;
            case "--model":
                opts.model = next();
                break;
            case "--task":
                opts.taskIds.push(
                    ...next()
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean),
                );
                break;
            case "--timeout-ms":
                opts.timeoutMs = Number(next());
                break;
            case "--out":
                opts.outDir = path.resolve(next());
                break;
            case "--socket":
                opts.socketPath = path.resolve(next());
                break;
            case "--show":
                opts.showPath = path.resolve(next());
                break;
            case "--user-data-dir":
                opts.userDataDir = path.resolve(next());
                break;
            case "--list":
                opts.listTasks = true;
                break;
            case "--help":
            case "-h":
                printUsage();
                process.exit(0);
                break;
            default:
                throw new Error(`Unknown argument: ${arg}`);
        }
    }
    return opts;
}

function printUsage(): void {
    console.log(`Usage: pnpm --dir apps/desktop run eval:agents [options]

Options:
  --driver <id>          Model CLI driver (${Object.keys(DRIVERS).join(" | ")}; default: claude; cursor is experimental)
  --model <name>         Optional model override forwarded to the driver
  --task <id[,id...]>    Run only the named task(s) (repeatable)
  --timeout-ms <ms>      Per-task timeout in ms (default: 120000)
  --out <dir>            Output directory for report.md and report.json
  --socket <path>        Use an already-running app's agents/mcp.sock (requires --show and a single --task)
  --show <path>          Show .dots file open in the already-running app (with --socket)
  --user-data-dir <dir>  Optional user-data dir for the already-running app (with --socket)
  --list                 List available tasks and exit
  -h, --help             Show this help`);
}

/** Escapes backslashes, then pipes, so text can't break out of a Markdown table cell. */
function escapeTableCell(text: string): string {
    return text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
}

export function formatMarkdownReport(report: EvalReport): string {
    const scoreSuffix =
        report.errored > 0
            ? ` (${report.failed} failed, ${report.errored} errored)`
            : "";
    const lines: string[] = [
        "# OpenMarch Agent Eval Report",
        "",
        `- **Date:** ${report.startedAt}`,
        `- **Driver:** \`${report.driver}\`${report.model ? ` (model: \`${report.model}\`)` : ""}`,
        `- **Score:** **${report.passed} / ${report.total}** passed${scoreSuffix}`,
        "",
        "| Task | Result | Time | Tool calls | Notes |",
        "| --- | --- | ---: | ---: | --- |",
    ];

    for (const task of report.tasks) {
        const status = task.status.toUpperCase();
        const seconds = `${(task.durationMs / 1000).toFixed(1)}s`;
        const errors = task.toolCalls.filter((c) => c.isError).length;
        const callSummary = `${task.toolCalls.length}${errors > 0 ? ` (${errors} err)` : ""}`;
        const note = task.error ? task.error : (task.checkDetails[0] ?? "");
        lines.push(
            `| \`${task.id}\` | **${status}** | ${seconds} | ${callSummary} | ${escapeTableCell(note)} |`,
        );
    }

    lines.push("", "## Per-task details", "");
    for (const task of report.tasks) {
        lines.push(
            `### ${task.status.toUpperCase()} — \`${task.id}\` (${task.title})`,
        );
        lines.push("");
        lines.push(`> ${task.prompt}`);
        lines.push("");
        if (task.error) {
            lines.push(`- **Error:** ${task.error}`);
        }
        if (task.checkDetails.length > 0) {
            lines.push("- **Checker:**");
            for (const d of task.checkDetails) {
                lines.push(`  - ${d}`);
            }
        }
        lines.push(`- **Tool calls (${task.toolCalls.length}):**`);
        for (const call of task.toolCalls) {
            const flag = call.isError ? " [ERROR]" : "";
            lines.push(
                `  - \`${call.tool}\`${flag}: \`${JSON.stringify(call.input)}\``,
            );
        }
        if (task.finalText.trim()) {
            lines.push(
                `- **Model reply:** ${task.finalText.trim().replace(/\s+/g, " ").slice(0, 400)}`,
            );
        }
        lines.push("");
    }
    return lines.join("\n");
}

export interface RunTaskDeps {
    readonly driver?: AgentDriver;
    readonly launchApp?: typeof launchEvalApp;
    readonly signal?: AbortSignal;
    readonly tracker?: CleanupTracker;
}

interface TaskTarget {
    readonly databasePath: string;
    readonly userDataDir?: string;
    readonly mcpServer: ReturnType<typeof buildRelayMcpConfig>;
    readonly baseline: ShowState;
    readonly runningApp: RunningAppHandle | null;
}

async function resolveTaskTarget(options: {
    readonly task: EvalTask;
    readonly opts: CliOptions;
    readonly launchApp: typeof launchEvalApp;
    readonly signal?: AbortSignal;
    readonly tracker: CleanupTracker;
    readonly onSpawn: (cleanup: SpawnedAppCleanup) => void;
}): Promise<TaskTarget> {
    const { task, opts, launchApp, signal, tracker, onSpawn } = options;
    if (opts.socketPath) {
        if (!opts.showPath) {
            throw new Error(
                "--socket requires --show <path-to-open-dots-file>",
            );
        }
        return {
            databasePath: opts.showPath,
            userDataDir: opts.userDataDir,
            mcpServer: buildRelayMcpConfig(opts.socketPath),
            baseline: readShowState(opts.showPath, opts.userDataDir),
            runningApp: null,
        };
    }

    const runningApp = await launchApp({
        seedSql: task.seedSql,
        initialSettings: task.initialSettings,
        signal,
        onSpawn: (cleanup) => {
            onSpawn(cleanup);
            tracker.addClose(cleanup.close);
            tracker.addTempDir(cleanup.userDataDir);
        },
    });
    return {
        databasePath: runningApp.databasePath,
        userDataDir: runningApp.userDataDir,
        mcpServer: runningApp.mcpServer,
        baseline: runningApp.baseline,
        runningApp,
    };
}

function makeErrorReport(
    task: EvalTask,
    durationMs: number,
    error: string,
): TaskReport {
    return {
        id: task.id,
        title: task.title,
        prompt: task.prompt,
        status: "error",
        pass: false,
        checkDetails: [],
        durationMs,
        exitCode: null,
        toolCalls: [],
        finalText: "",
        error,
    };
}

export async function runSingleTask(
    task: EvalTask,
    opts: CliOptions,
    deps: RunTaskDeps = {},
): Promise<TaskReport> {
    const start = Date.now();
    const driver = deps.driver ?? getDriver(opts.driver);
    const launchApp = deps.launchApp ?? launchEvalApp;
    const tracker = deps.tracker ?? new CleanupTracker();
    const workDir = fs.mkdtempSync(
        path.join(os.tmpdir(), `om-eval-work-${task.id}-`),
    );
    tracker.addTempDir(workDir);

    let runningApp: RunningAppHandle | null = null;
    let spawnedCleanup: SpawnedAppCleanup | null = null;
    let driverClose: (() => Promise<void>) | null = null;

    try {
        const target = await resolveTaskTarget({
            task,
            opts,
            launchApp,
            signal: deps.signal,
            tracker,
            onSpawn: (cleanup) => {
                spawnedCleanup = cleanup;
            },
        });
        runningApp = target.runningApp;

        const driverRes = await driver.run({
            prompt: task.prompt,
            mcpServer: target.mcpServer,
            workDir,
            timeoutMs: opts.timeoutMs,
            model: opts.model,
            signal: deps.signal,
            onSpawn: (close) => {
                driverClose = close;
                tracker.addClose(close);
            },
        });

        // Terminate the app process group and wait for all Chromium helpers to exit
        // before inspecting SQLite or deleting temp directories.
        if (runningApp) {
            await runningApp.close();
        }

        return gradeTaskRun({
            task,
            driverRes,
            databasePath: target.databasePath,
            userDataDir: target.userDataDir,
            baseline: target.baseline,
            mcpServerName: target.mcpServer.name,
        });
    } catch (err) {
        return makeErrorReport(
            task,
            Date.now() - start,
            err instanceof Error ? err.message : String(err),
        );
    } finally {
        if (driverClose) {
            await (driverClose as () => Promise<void>)();
            tracker.removeClose(driverClose);
        }
        const appToClean = runningApp ?? spawnedCleanup;
        if (appToClean) {
            await appToClean.close();
            if (spawnedCleanup) tracker.removeClose(spawnedCleanup.close);
            fs.rmSync(appToClean.userDataDir, { recursive: true, force: true });
            tracker.removeTempDir(appToClean.userDataDir);
        }
        fs.rmSync(workDir, { recursive: true, force: true });
        tracker.removeTempDir(workDir);
    }
}

export async function runEvalSuite(options: {
    readonly tasks: readonly EvalTask[];
    readonly opts: CliOptions;
    readonly deps?: RunTaskDeps;
}): Promise<{ report: EvalReport; jsonPath: string; mdPath: string }> {
    const { tasks, opts, deps = {} } = options;
    fs.mkdirSync(opts.outDir, { recursive: true });
    const startedAt = new Date().toISOString();
    const results: TaskReport[] = [];

    for (const task of tasks) {
        if (deps.signal?.aborted) break;
        process.stdout.write(`  [RUN ] ${task.id} — ${task.title}... `);
        const report = await runSingleTask(task, opts, deps);
        results.push(report);
        const tag = report.status.toUpperCase();
        console.log(
            `${tag} (${(report.durationMs / 1000).toFixed(1)}s, ${report.toolCalls.length} tool calls)`,
        );
        if (!report.pass) {
            if (report.error) {
                console.log(`         error: ${report.error}`);
            }
            for (const line of report.checkDetails) {
                console.log(`         check: ${line}`);
            }
        }
    }

    const passed = results.filter((r) => r.status === "pass").length;
    const failed = results.filter((r) => r.status === "fail").length;
    const errored = results.filter((r) => r.status === "error").length;
    const report: EvalReport = {
        startedAt,
        driver: opts.driver,
        ...(opts.model ? { model: opts.model } : {}),
        passed,
        failed,
        errored,
        total: results.length,
        tasks: results,
    };

    const jsonPath = path.join(opts.outDir, "report.json");
    const mdPath = path.join(opts.outDir, "report.md");
    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf8");
    fs.writeFileSync(mdPath, formatMarkdownReport(report), "utf8");

    return { report, jsonPath, mdPath };
}

async function main(): Promise<void> {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.listTasks) {
        for (const task of EVAL_TASKS) {
            console.log(`${task.id}\t${task.title}`);
        }
        return;
    }

    const selected =
        opts.taskIds.length > 0
            ? EVAL_TASKS.filter((t) => opts.taskIds.includes(t.id))
            : [...EVAL_TASKS];

    if (selected.length === 0) {
        throw new Error(
            `No tasks matched: ${opts.taskIds.join(", ")}. Run with --list to see task IDs.`,
        );
    }

    if (opts.socketPath) {
        if (!opts.showPath) {
            throw new Error(
                "--socket requires --show <path-to-open-dots-file>",
            );
        }
        if (selected.length > 1) {
            throw new Error(
                "--socket connects to one already-open show without reseeding; pass a single --task <id>",
            );
        }
    }

    const tracker = new CleanupTracker();
    const abortController = new AbortController();
    let shuttingDown = false;
    const handleSignal = (sig: NodeJS.Signals): void => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.error(
            `\nReceived ${sig}; stopping eval processes and cleaning temp directories...`,
        );
        abortController.abort();
        void tracker.cleanupAll().finally(() => {
            process.exit(sig === "SIGINT" ? 130 : 143);
        });
    };
    process.on("SIGINT", handleSignal);
    process.on("SIGTERM", handleSignal);

    try {
        console.log(
            `Running ${selected.length} OpenMarch agent eval task(s) with driver=${opts.driver}${opts.model ? ` model=${opts.model}` : ""}...`,
        );

        const { report, jsonPath, mdPath } = await runEvalSuite({
            tasks: selected,
            opts,
            deps: { signal: abortController.signal, tracker },
        });

        const summarySuffix =
            report.errored > 0
                ? ` (${report.failed} failed, ${report.errored} errored)`
                : "";
        console.log(
            `\nScore: ${report.passed}/${report.total} passed${summarySuffix}`,
        );
        console.log(`Report written to:\n  ${mdPath}\n  ${jsonPath}`);
        if (report.passed < report.total) {
            process.exitCode = 1;
        }
    } finally {
        process.off("SIGINT", handleSignal);
        process.off("SIGTERM", handleSignal);
    }
}

const isMainModule =
    Boolean(process.argv[1]) &&
    path.resolve(process.argv[1]!) === fileURLToPath(import.meta.url);

if (isMainModule) {
    void main().catch((err) => {
        console.error(err instanceof Error ? err.message : String(err));
        process.exit(1);
    });
}
