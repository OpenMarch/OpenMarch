// @vitest-environment node
// cspell:words mcpb
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite-plugin-electron";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { relayBuild, relayBundleProblems } from "../../../../vite.relay.mjs";

const NOT_RUNNING =
    "Open OpenMarch and turn on AI agents in Settings > Experimental.";

/**
 * Runs a relay with no app listening, sends `initialize` and closes stdin. It should answer
 * "turn on AI agents" on stdout, with nothing else there, and exit.
 */
async function probeRelay(nodeArgs: string[]) {
    const folder = fs.mkdtempSync(join(tmpdir(), "om-relay-"));
    const child = spawn(
        process.execPath,
        [
            ...nodeArgs,
            "--socket",
            join(folder, "mcp.sock"),
            "--not-running",
            NOT_RUNNING,
        ],
        { stdio: ["pipe", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.stdin.write(
        `${JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "initialize",
            params: {
                protocolVersion: "2025-06-18",
                capabilities: {},
                clientInfo: { name: "probe", version: "1" },
            },
        })}\n`,
    );
    child.stdin.end();
    const code = await new Promise<number | null>((resolve) =>
        child.once("exit", resolve),
    );
    fs.rmSync(folder, { recursive: true, force: true });
    expect(code, stderr).toBe(0);
    const lines = stdout.split("\n").filter((line) => line.length > 0);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toEqual({
        jsonrpc: "2.0",
        id: 1,
        error: { code: -32000, message: NOT_RUNNING },
    });
}

/**
 * The relay as a separate process, as a client runs it (Claude Desktop's `.mcpb` runs this script
 * with its own Node): stdout carries only MCP messages, and with no app listening it answers
 * "turn on AI agents" and exits when stdin closes (ADR 0022 Verification, Socket route).
 */
describe.skipIf(process.platform === "win32")("the Node relay", () => {
    it("writes only MCP messages to stdout and answers when the app isn't listening", async () => {
        await probeRelay([
            "--import",
            "tsx",
            join(__dirname, "../relayNode.ts"),
        ]);
    }, 30_000);

    /**
     * The `.mcpb` carries only the built `relayNode.js`, with no `node_modules`, so the build must
     * be that one file and run alone. Built beside the workers, it once needed a shared chunk.
     */
    describe("as built for the .mcpb", () => {
        let outDir = "";
        beforeAll(async () => {
            outDir = fs.mkdtempSync(join(tmpdir(), "om-relay-build-"));
            await build(relayBuild({ outDir, minify: true }));
        }, 120_000);
        afterAll(() => fs.rmSync(outDir, { recursive: true, force: true }));

        it("is one file", () => {
            expect(fs.readdirSync(outDir)).toEqual(["relayNode.js"]);
        });

        it("runs alone, away from the app's files", async () => {
            const alone = fs.mkdtempSync(join(tmpdir(), "om-relay-alone-"));
            const script = join(alone, "relay.js");
            fs.copyFileSync(join(outDir, "relayNode.js"), script);
            try {
                await probeRelay([script]);
            } finally {
                fs.rmSync(alone, { recursive: true, force: true });
            }
        }, 30_000);
    });
});

describe("relayBundleProblems", () => {
    const chunk = (fileName: string, imports: string[] = []) => ({
        type: "chunk",
        fileName,
        imports,
        dynamicImports: [],
    });

    it("accepts one file that imports only Node's own modules", () => {
        expect(
            relayBundleProblems({
                "relayNode.js": chunk("relayNode.js", ["node:net", "fs"]),
                "relayNode.js.map": {
                    type: "asset",
                    fileName: "relayNode.js.map",
                },
            }),
        ).toEqual([]);
    });

    it("refuses a chunk beside the relay", () => {
        expect(
            relayBundleProblems({
                "relayNode.js": chunk("relayNode.js", ["./runtime.js"]),
                "runtime.js": chunk("runtime.js"),
            }),
        ).toHaveLength(2);
    });

    it("refuses a package or electron left outside", () => {
        expect(
            relayBundleProblems({
                "relayNode.js": chunk("relayNode.js", ["zod", "electron"]),
            }),
        ).toEqual([
            'relayNode.js imports "zod", which the .mcpb doesn\'t carry',
            'relayNode.js imports "electron", which the .mcpb doesn\'t carry',
        ]);
    });
});
