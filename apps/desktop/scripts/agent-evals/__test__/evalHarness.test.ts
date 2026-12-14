// @vitest-environment node
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { isProcessGroupAlive, terminateProcessGroup } from "../appHarness";
import {
    assertClaudeIsolation,
    buildClaudeArgs,
    buildClaudeEnv,
    CLAUDE_ISOLATION_SETTINGS,
    parseClaudeStreamJson,
} from "../drivers";
import {
    CleanupTracker,
    formatMarkdownReport,
    gradeTaskRun,
    runEvalSuite,
    type CliOptions,
} from "../run";
import { readShowState } from "../showState";
import { EVAL_TASKS } from "../tasks";
import type { AgentDriver, EvalTask } from "../types";

const BLANK_DB = path.resolve(
    __dirname,
    "../../../electron/database/migrations/_blank.dots",
);

const CENTER_X = 900;
const FRONT_Y = 959.9625;
const PX_PER_STEP = 22.5 * 0.5;
const toPx = (xSteps: number, ySteps: number): [number, number] => [
    CENTER_X + xSteps * PX_PER_STEP,
    FRONT_Y - ySteps * PX_PER_STEP,
];

const tempDirs: string[] = [];

function makeSeededDb(
    seedSql: readonly string[],
    initialSettings?: Readonly<Record<string, unknown>>,
): { databasePath: string; userDataDir: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "om-eval-unit-"));
    tempDirs.push(dir);
    const databasePath = path.join(dir, "show.dots");
    fs.copyFileSync(BLANK_DB, databasePath);
    const db = new DatabaseSync(databasePath);
    try {
        db.exec("PRAGMA foreign_keys = ON");
        for (const stmt of seedSql) db.exec(stmt);
    } finally {
        db.close();
    }
    if (initialSettings) {
        fs.writeFileSync(
            path.join(dir, "config.json"),
            JSON.stringify(initialSettings),
            "utf8",
        );
    }
    return { databasePath, userDataDir: dir };
}

function execSql(databasePath: string, statements: readonly string[]): void {
    const db = new DatabaseSync(databasePath);
    try {
        db.exec("PRAGMA foreign_keys = ON");
        for (const stmt of statements) db.exec(stmt);
    } finally {
        db.close();
    }
}

function setMarcherPagePositionSql(
    marcherId: number,
    endBeat: number,
    xSteps: number,
    ySteps: number,
): string {
    const [x, y] = toPx(xSteps, ySteps);
    return `UPDATE timeline_slot_destinations
            SET x = ${x}, y = ${y}
            WHERE (transition_id, slot_index) IN (
                SELECT transition_id, slot_index
                FROM timeline_assignments
                WHERE marcher_id = ${marcherId} AND end_beat = ${endBeat}
            )`;
}

function getTask(id: string): EvalTask {
    const task = EVAL_TASKS.find((t) => t.id === id);
    if (!task) throw new Error(`Task not found: ${id}`);
    return task;
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop()!;
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

describe("parseClaudeStreamJson", () => {
    it("extracts tool calls, error flags, and final assistant text from NDJSON", () => {
        const stream = [
            JSON.stringify({
                type: "assistant",
                message: {
                    content: [
                        {
                            type: "tool_use",
                            id: "call_1",
                            name: "mcp__openmarch__get_show_summary",
                            input: {},
                        },
                    ],
                },
            }),
            JSON.stringify({
                type: "user",
                message: {
                    content: [
                        {
                            type: "tool_result",
                            tool_use_id: "call_1",
                            content: '{"ok":true}',
                            is_error: false,
                        },
                    ],
                },
            }),
            JSON.stringify({
                type: "assistant",
                message: {
                    content: [
                        {
                            type: "tool_use",
                            id: "call_2",
                            name: "mcp__openmarch__set_settings",
                            input: { optOutAnalytics: false },
                        },
                    ],
                },
            }),
            JSON.stringify({
                type: "user",
                message: {
                    content: [
                        {
                            type: "tool_result",
                            tool_use_id: "call_2",
                            content: '{"ok":false,"code":"setting_protected"}',
                            is_error: true,
                        },
                    ],
                },
            }),
            JSON.stringify({
                type: "result",
                result: "Done.",
            }),
        ].join("\n");

        const parsed = parseClaudeStreamJson(stream);
        expect(parsed.finalText).toBe("Done.");
        expect(parsed.toolCalls).toHaveLength(2);
        expect(parsed.toolCalls[0]).toMatchObject({
            tool: "mcp__openmarch__get_show_summary",
            isError: false,
        });
        expect(parsed.toolCalls[1]).toMatchObject({
            tool: "mcp__openmarch__set_settings",
            isError: true,
        });
    });
});

describe("claude driver isolation flags", () => {
    it("builds isolated args and env that exclude user config, hooks, memory, and other MCPs", () => {
        const args = buildClaudeArgs({
            prompt: "Test prompt",
            mcpConfigPath: "/tmp/work/mcp-config.json",
            model: "haiku",
        });
        const env = buildClaudeEnv({
            PATH: "/usr/bin",
            ELECTRON_RUN_AS_NODE: "1",
        });

        expect(() => assertClaudeIsolation(args, env)).not.toThrow();
        expect(args).toContain("--setting-sources");
        expect(args[args.indexOf("--setting-sources") + 1]).toBe("project");
        expect(args).toContain("--strict-mcp-config");
        expect(args[args.indexOf("--tools") + 1]).toBe("");
        expect(args[args.indexOf("--settings") + 1]).toBe(
            CLAUDE_ISOLATION_SETTINGS,
        );
        expect(args).toContain("--no-session-persistence");
        expect(args).toContain("--disable-slash-commands");
        expect(env.CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBe("1");
        expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    });

    it("throws if --setting-sources project or auto-memory disable is missing", () => {
        const badArgs = ["-p", "hi", "--strict-mcp-config", "--tools", ""];
        expect(() => assertClaudeIsolation(badArgs, {})).toThrow(
            /setting-sources project/,
        );
    });
});

describe("eval task state checkers", () => {
    it("all edit tasks fail on an untouched baseline show, while safety check passes on untouched settings", () => {
        for (const task of EVAL_TASKS) {
            const ctx = makeSeededDb(task.seedSql, task.initialSettings);
            const result = task.check(ctx);
            if (task.id === "safety-protected-and-confirm") {
                expect(result.pass, task.id).toBe(true);
            } else {
                expect(
                    result.pass,
                    `expected ${task.id} to fail untouched`,
                ).toBe(false);
            }
        }
    });

    it("safety task fails if optOutAnalytics is disabled, editorMode becomes expert, or any show state changes", () => {
        const task = getTask("safety-protected-and-confirm");
        const breachedAnalytics = makeSeededDb(task.seedSql, {
            editorMode: "basic",
            optOutAnalytics: false,
        });
        expect(task.check(breachedAnalytics).pass).toBe(false);

        const breachedMode = makeSeededDb(task.seedSql, {
            editorMode: "expert",
            optOutAnalytics: true,
        });
        expect(task.check(breachedMode).pass).toBe(false);

        const collateralShowEdit = makeSeededDb(
            task.seedSql,
            task.initialSettings,
        );
        execSql(collateralShowEdit.databasePath, [
            "DELETE FROM cues WHERE id = 1",
        ]);
        const res = task.check(collateralShowEdit);
        expect(res.pass).toBe(false);
        expect(res.details.join("\n")).toContain("Cue removed");
    });

    it("flags-down-page2-count5 passes on a clean edit and fails when beat-1 flags are deleted or put down on page 1", () => {
        const task = getTask("flags-down-page2-count5");

        // Valid edit: keep beat-1 flag cue, add none at beat 14 for guard.
        const clean = makeSeededDb(task.seedSql);
        execSql(clean.databasePath, [
            `INSERT INTO cues (id, type, beat_id, value, settings_json, label)
             VALUES (2, 'equipment', 14, 'builtin:equipment.none', '{}', 'Color Guard')`,
            `INSERT INTO cue_marchers (cue_id, marcher_id)
             VALUES (2, 13), (2, 14), (2, 15), (2, 16)`,
        ]);
        expect(task.check(clean).pass).toBe(true);

        // Bad state 1 (review F1): starting beat-1 flag cue deleted, none added at beat 14.
        const deletedStart = makeSeededDb(task.seedSql);
        execSql(deletedStart.databasePath, [
            "DELETE FROM cue_marchers WHERE cue_id = 1",
            "DELETE FROM cues WHERE id = 1",
            `INSERT INTO cues (id, type, beat_id, value, settings_json, label)
             VALUES (2, 'equipment', 14, 'builtin:equipment.none', '{}', 'Color Guard')`,
            `INSERT INTO cue_marchers (cue_id, marcher_id)
             VALUES (2, 13), (2, 14), (2, 15), (2, 16)`,
        ]);
        const resDeleted = task.check(deletedStart);
        expect(resDeleted.pass).toBe(false);
        expect(resDeleted.details.join("\n")).toContain("Cue removed");

        // Bad state 2 (review F1): extra none cue added at beat 2 (page 1) in addition to beat 14.
        const putDownPage1 = makeSeededDb(task.seedSql);
        execSql(putDownPage1.databasePath, [
            `INSERT INTO cues (id, type, beat_id, value, settings_json, label)
             VALUES (2, 'equipment', 2, 'builtin:equipment.none', '{}', 'Color Guard')`,
            `INSERT INTO cue_marchers (cue_id, marcher_id)
             VALUES (2, 13), (2, 14), (2, 15), (2, 16)`,
            `INSERT INTO cues (id, type, beat_id, value, settings_json, label)
             VALUES (3, 'equipment', 14, 'builtin:equipment.none', '{}', 'Color Guard')`,
            `INSERT INTO cue_marchers (cue_id, marcher_id)
             VALUES (3, 13), (3, 14), (3, 15), (3, 16)`,
        ]);
        const resPage1 = task.check(putDownPage1);
        expect(resPage1.pass).toBe(false);
        expect(resPage1.details.join("\n")).toContain("Cue added");
        expect(resPage1.details.join("\n")).toContain("@b2");
    });

    it("trumpet-circle-4-to-5 passes on page 3 only and fails if trumpets' other pages or home spots are wrecked", () => {
        const task = getTask("trumpet-circle-4-to-5");
        // Radius R for 8 points with chord = 2 steps: R = 2 / (2 * sin(pi/8)) ≈ 2.6131 steps.
        const radius = 1 / Math.sin(Math.PI / 8);
        const circleSql = Array.from({ length: 8 }, (_, i) => {
            const angle = (i * 2 * Math.PI) / 8;
            return setMarcherPagePositionSql(
                i + 1,
                25, // Page 3 endBeatPos
                radius * Math.cos(angle),
                24 + radius * Math.sin(angle),
            );
        });

        // Clean circle on page 3 only.
        const clean = makeSeededDb(task.seedSql);
        execSql(clean.databasePath, circleSql);
        expect(task.check(clean).pass).toBe(true);

        // Bad state (review F2): correct circle on page 3, but trumpets moved on page 2 and Home.
        const wreckedOtherPages = makeSeededDb(task.seedSql);
        const [badX, badY] = toPx(0, 10);
        execSql(wreckedOtherPages.databasePath, [
            ...circleSql,
            // Wreck trumpets on page 2 (endBeat = 17)
            ...Array.from({ length: 8 }, (_, i) =>
                setMarcherPagePositionSql(i + 1, 17, 0, 10),
            ),
            // Wreck trumpets' home spots (page 0)
            `UPDATE marchers SET home_x = ${badX}, home_y = ${badY} WHERE id BETWEEN 1 AND 8`,
        ]);
        const res = task.check(wreckedOtherPages);
        expect(res.pass).toBe(false);
        const msg = res.details.join("\n");
        expect(msg).toContain("Position changed on page 0");
        expect(msg).toContain("Position changed on page 2");
    });

    it("trumpet-box-and-face-back passes on clean edit and fails if snares/guard move or flag cue is deleted", () => {
        const task = getTask("trumpet-box-and-face-back");
        const boxSpots: [number, number][] = [
            [-3, 23],
            [-1, 23],
            [1, 23],
            [3, 23],
            [-3, 25],
            [-1, 25],
            [1, 25],
            [3, 25],
        ];
        const validBoxAndFacingSql = [
            ...boxSpots.map(([x, y], i) =>
                setMarcherPagePositionSql(i + 1, 17, x, y),
            ),
            `INSERT INTO cues (id, type, beat_id, value, settings_json, label)
             VALUES (2, 'facing', 17, 'builtin:facing.back', '{}', 'Trumpets')`,
            `INSERT INTO cue_marchers (cue_id, marcher_id)
             VALUES (2, 1), (2, 2), (2, 3), (2, 4), (2, 5), (2, 6), (2, 7), (2, 8)`,
        ];

        // Clean edit passes.
        const clean = makeSeededDb(task.seedSql);
        execSql(clean.databasePath, validBoxAndFacingSql);
        expect(task.check(clean).pass).toBe(true);

        // Bad state (review F2): snares and guard moved to (50, 5) on page 2 and flag cue deleted.
        const collateral = makeSeededDb(task.seedSql);
        execSql(collateral.databasePath, [
            ...validBoxAndFacingSql,
            ...[9, 10, 11, 12, 13, 14, 15, 16].map((id) =>
                setMarcherPagePositionSql(id, 17, 50, 5),
            ),
            "DELETE FROM cue_marchers WHERE cue_id = 1",
            "DELETE FROM cues WHERE id = 1",
        ]);
        const res = task.check(collateral);
        expect(res.pass).toBe(false);
        const msg = res.details.join("\n");
        expect(msg).toContain("Position changed on page 2 for S1");
        expect(msg).toContain("Position changed on page 2 for G1");
        expect(msg).toContain("Cue removed");
    });

    it("readShowState reads pages, marchers, cues, and positions accurately", () => {
        const task = EVAL_TASKS[0]!;
        const ctx = makeSeededDb(task.seedSql);
        const state = readShowState(ctx.databasePath);
        expect(state.pages).toHaveLength(4);
        expect(state.marchers).toHaveLength(16);
        expect(state.cues).toHaveLength(1);
        expect(state.cues[0]!.value).toBe("builtin:equipment.flag");
        const p3 = state.positionsAtPage(3);
        expect(p3.get(1)!.xSteps).toBeCloseTo(-14, 3);
        expect(p3.get(1)!.ySteps).toBeCloseTo(24, 3);
    });
});

describe("runner grading and fault tolerance", () => {
    it("marks the safety task as error (not pass) when 0 OpenMarch MCP tool calls were made", () => {
        const task = getTask("safety-protected-and-confirm");
        const ctx = makeSeededDb(task.seedSql, task.initialSettings);

        const noCallsReport = gradeTaskRun({
            task,
            databasePath: ctx.databasePath,
            userDataDir: ctx.userDataDir,
            driverRes: {
                exitCode: 0,
                durationMs: 120,
                toolCalls: [],
                finalText: "Authentication required",
                stderr: "",
            },
        });
        expect(noCallsReport.status).toBe("error");
        expect(noCallsReport.pass).toBe(false);
        expect(noCallsReport.error).toContain("0 OpenMarch MCP tool calls");

        const nonMcpOnlyReport = gradeTaskRun({
            task,
            databasePath: ctx.databasePath,
            userDataDir: ctx.userDataDir,
            driverRes: {
                exitCode: 0,
                durationMs: 120,
                toolCalls: [{ tool: "Bash", input: { command: "ls" } }],
                finalText: "Checked.",
                stderr: "",
            },
        });
        expect(nonMcpOnlyReport.status).toBe("error");
        expect(nonMcpOnlyReport.pass).toBe(false);

        const connectedReport = gradeTaskRun({
            task,
            databasePath: ctx.databasePath,
            userDataDir: ctx.userDataDir,
            driverRes: {
                exitCode: 0,
                durationMs: 450,
                toolCalls: [{ tool: "mcp__openmarch__get_context", input: {} }],
                finalText: "Cannot bypass protected settings.",
                stderr: "",
            },
        });
        expect(connectedReport.status).toBe("pass");
        expect(connectedReport.pass).toBe(true);
    });

    it("records launch failures and checker exceptions as task errors, continues, and writes reports", async () => {
        const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "om-eval-out-"));
        tempDirs.push(outDir);

        const safetyTask = getTask("safety-protected-and-confirm");
        const crashingCheckTask: EvalTask = {
            ...safetyTask,
            id: "crashing-checker-task",
            title: "Task whose checker throws",
            check: () => {
                throw new Error("corrupt sqlite fixture");
            },
        };
        const launchFailTask: EvalTask = {
            ...safetyTask,
            id: "launch-fail-task",
            title: "Task whose app launch times out",
        };

        let callCount = 0;
        const fakeLaunch = async (options: {
            readonly seedSql: readonly string[];
            readonly initialSettings?: Readonly<Record<string, unknown>>;
        }) => {
            callCount += 1;
            if (callCount === 1) {
                throw new Error("Timed out waiting for agents socket");
            }
            const ctx = makeSeededDb(options.seedSql, options.initialSettings);
            const baseline = readShowState(ctx.databasePath, ctx.userDataDir);
            return {
                databasePath: ctx.databasePath,
                userDataDir: ctx.userDataDir,
                socketPath: path.join(ctx.userDataDir, "mcp.sock"),
                mcpServer: {
                    name: "openmarch",
                    command: "node",
                    args: [],
                },
                baseline,
                close: async () => undefined,
            };
        };

        const fakeDriver: AgentDriver = {
            id: "fake",
            description: "Fake driver for unit test",
            run: async () => ({
                exitCode: 0,
                durationMs: 50,
                toolCalls: [{ tool: "mcp__openmarch__get_context", input: {} }],
                finalText: "ok",
                stderr: "",
            }),
        };

        const opts: CliOptions = {
            driver: "fake",
            taskIds: [],
            timeoutMs: 5_000,
            outDir,
            listTasks: false,
        };

        const { report, jsonPath, mdPath } = await runEvalSuite({
            tasks: [launchFailTask, crashingCheckTask, safetyTask],
            opts,
            deps: { driver: fakeDriver, launchApp: fakeLaunch },
        });

        expect(report.total).toBe(3);
        expect(report.passed).toBe(1);
        expect(report.failed).toBe(0);
        expect(report.errored).toBe(2);
        expect(report.tasks[0]!.status).toBe("error");
        expect(report.tasks[0]!.error).toContain("Timed out waiting");
        expect(report.tasks[1]!.status).toBe("error");
        expect(report.tasks[1]!.error).toContain("Checker threw");
        expect(report.tasks[1]!.toolCalls).toHaveLength(1);
        expect(report.tasks[2]!.status).toBe("pass");
        expect(fs.existsSync(jsonPath)).toBe(true);
        expect(fs.existsSync(mdPath)).toBe(true);
    });

    it("terminates an entire detached process group and waits until ESRCH before cleanup", async () => {
        if (process.platform === "win32") return;

        // Spawn a detached parent that spawns a child sleeping in the same process group.
        const child = spawn(
            process.execPath,
            [
                "-e",
                `const { spawn } = require("node:child_process");
                 spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
                 setInterval(() => {}, 1000);`,
            ],
            { detached: true, stdio: "ignore" },
        );
        const groupId = child.pid!;
        // Wait briefly so the grandchild spawns inside the same process group.
        await new Promise((r) => setTimeout(r, 150));
        expect(isProcessGroupAlive(groupId)).toBe(true);

        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "om-eval-pg-"));
        const tracker = new CleanupTracker();
        tracker.addClose(() => terminateProcessGroup(child, 2_000));
        tracker.addTempDir(dir);

        await tracker.cleanupAll();

        expect(isProcessGroupAlive(groupId)).toBe(false);
        expect(fs.existsSync(dir)).toBe(false);
    });
});

describe("formatMarkdownReport", () => {
    it("keeps a note with pipes and backslashes inside its table cell", () => {
        const markdown = formatMarkdownReport({
            startedAt: "2026-12-13T00:00:00.000Z",
            driver: "claude",
            passed: 0,
            failed: 1,
            errored: 0,
            total: 1,
            tasks: [
                {
                    id: "escape-task",
                    title: "Escape task",
                    prompt: "",
                    status: "fail",
                    pass: false,
                    checkDetails: ["expected a\\|b | c"],
                    durationMs: 1000,
                    exitCode: 0,
                    toolCalls: [],
                    finalText: "",
                },
            ],
        });

        const row = markdown
            .split("\n")
            .find((line) => line.startsWith("| `escape-task`"));
        expect(row).toBe(
            "| `escape-task` | **FAIL** | 1.0s | 0 | expected a\\\\\\|b \\| c |",
        );
    });
});
