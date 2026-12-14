// @vitest-environment node
// cspell:words José Streamable modelcontextprotocol preflights
/**
 * The agents server end to end, as ADR 0022's Verification lists for #1504: a scripted MCP client
 * connects over the relay and over the URL, once as a 2026-07-28 client and once as a 2025 one,
 * lists tools, reads the show summary and gets a page preview. Plus "off means off", the socket's
 * and the URL route's checks, cancellation and the queue. The editor window is a stand-in that
 * answers as the renderer does; the routes, relay, queue and bridge are the real ones.
 */
import * as fs from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
    Client,
    StreamableHTTPClientTransport,
    type Transport,
} from "@modelcontextprotocol/client";
import {
    AGENTS_CALL_CHANNEL,
    AGENTS_CANCEL_CHANNEL,
    type AgentCall,
    type AgentToolListing,
} from "../../../../src/agents/protocol";
import { checkSocket, socketPathIn } from "../agentsFolder";
import { AgentsController } from "../agentsController";
import type { AgentsSettings } from "../agentsSettings";
import { CallQueue } from "../callQueue";
import { CONNECTION_FILE, readToken } from "../connectionFile";
import {
    createAgentServerFactory,
    MAX_CONCURRENT_WAITS_PER_CLIENT,
    URL_ROUTE_REQUESTER,
} from "../mcpServer";
import { runRelay } from "../relay";
import { RendererBridge } from "../rendererBridge";

const MODERN = "2026-07-28";
const SHOW = { id: "sh_test", name: "Fall 2027" };
/** A 1×1 PNG */
const PNG =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";

const listing = (
    name: string,
    readOnly: boolean,
    input: Record<string, unknown> = {},
): AgentToolListing => ({
    name,
    title: name,
    description: `The ${name} tool`,
    inputSchema: {
        type: "object",
        properties: input,
        additionalProperties: false,
    },
    outputSchema: { type: "object" },
    annotations: {
        readOnlyHint: readOnly,
        destructiveHint: false,
        idempotentHint: readOnly,
        openWorldHint: false,
    },
});

const TOOLS = [
    listing("get_show_summary", true),
    listing("render_page_preview", true, { page: { type: "integer" } }),
    listing("slow_write", false, { show: { type: "string" } }),
    listing("ask_person", false),
    listing("cancel_request", false, { request_id: { type: "string" } }),
    listing("wait_for_request", true, { request_id: { type: "string" } }),
    listing("long_names", true),
];

/** A name with a character that UTF-8 writes in two bytes, many times: crosses read boundaries */
const LONG_NAMES = Array.from({ length: 20000 }, (_, i) => `José ${i}`);

/** The editor window: answers calls as the renderer does */
class FakeEditor {
    readonly id = 7;
    readonly calls: AgentCall[] = [];
    readonly cancels: string[] = [];
    /** Calls of `slow_write` wait here until cancelled or released */
    private readonly held = new Map<string, () => void>();

    constructor(private readonly bridge: RendererBridge) {}

    send(channel: string, payload: unknown): void {
        if (channel === AGENTS_CALL_CHANNEL) {
            const call = payload as AgentCall;
            this.calls.push(call);
            setImmediate(() => this.answer(call));
        } else if (channel === AGENTS_CANCEL_CHANNEL) {
            const { callId } = payload as { callId: string };
            this.cancels.push(callId);
            this.held.get(callId)?.();
        }
    }

    releaseAll(): void {
        for (const release of this.held.values()) release();
    }

    private answer(call: AgentCall): void {
        const reply = (result: Record<string, unknown>, image?: string) =>
            this.bridge.onResult(this.id, {
                callId: call.callId,
                result,
                ...(image
                    ? { image: { data: image, mimeType: "image/png" } }
                    : {}),
            });
        if (call.tool === "get_show_summary")
            reply({
                ok: true,
                summary: "The show has 2 marchers.",
                show: SHOW,
            });
        else if (call.tool === "render_page_preview")
            reply(
                { ok: true, summary: "Attached.", show: SHOW, page_id: 1 },
                PNG,
            );
        else if (call.tool === "long_names")
            reply({
                ok: true,
                summary: "Names.",
                show: SHOW,
                names: LONG_NAMES,
            });
        else if (call.tool === "ask_person")
            reply({
                ok: true,
                status: "waiting_for_person",
                request_id: "rq_disconnect_1",
                summary: "Waiting for the person.",
            });
        else if (call.tool === "cancel_request")
            reply({
                ok: true,
                request_id: (call.args as { request_id?: string }).request_id,
                status: "cancelled",
                cancelled: true,
                summary: "Cancelled.",
            });
        else if (call.tool === "slow_write" || call.tool === "wait_for_request")
            this.held.set(call.callId, () => {
                this.held.delete(call.callId);
                const cancelled = this.cancels.includes(call.callId);
                if (call.tool === "wait_for_request") {
                    reply(
                        cancelled
                            ? {
                                  ok: false,
                                  code: "cancelled",
                                  reason: "Cancelled.",
                              }
                            : {
                                  ok: true,
                                  request_id: "rq_1",
                                  status: "done",
                                  summary: "Done.",
                              },
                    );
                    return;
                }
                reply(
                    cancelled
                        ? { ok: false, code: "cancelled", reason: "Cancelled." }
                        : {
                              ok: true,
                              summary: "Done.",
                              step: "st_1",
                              show: SHOW,
                          },
                );
            });
    }
}

/** A client transport over a pair of streams, one JSON-RPC message per line (stdio framing) */
class StreamTransport implements Transport {
    onclose?: () => void;
    onerror?: (error: Error) => void;
    onmessage?: Transport["onmessage"];
    private buffer = "";
    constructor(
        private readonly toServer: PassThrough,
        private readonly fromServer: PassThrough,
    ) {}
    async start(): Promise<void> {
        this.fromServer.on("data", (chunk: Buffer) => {
            this.buffer += chunk.toString();
            let newline: number;
            while ((newline = this.buffer.indexOf("\n")) >= 0) {
                const line = this.buffer.slice(0, newline);
                this.buffer = this.buffer.slice(newline + 1);
                if (line.trim()) this.onmessage?.(JSON.parse(line) as never);
            }
        });
    }
    async send(message: unknown): Promise<void> {
        this.toServer.write(`${JSON.stringify(message)}\n`);
    }
    async close(): Promise<void> {
        this.toServer.end();
        this.onclose?.();
    }
}

async function freePort(): Promise<number> {
    return new Promise((resolve) => {
        const probe = net.createServer().listen(0, "127.0.0.1", () => {
            const { port } = probe.address() as net.AddressInfo;
            probe.close(() => resolve(port));
        });
    });
}

const canConnect = (port: number, host = "127.0.0.1") =>
    new Promise<boolean>((resolve) => {
        const socket = net.connect({ port, host });
        socket.once("connect", () => {
            socket.destroy();
            resolve(true);
        });
        socket.once("error", () => resolve(false));
    });

const MESSAGES = {
    notRunning: "Open OpenMarch and turn on Agents in Settings.",
    connectionLost: "Lost.",
    notOwned: "Not yours.",
};

let folder: string;
let bridge: RendererBridge;
let editor: FakeEditor;
let controller: AgentsController;
let port: number;
let settings: AgentsSettings;
const relays: { stdin: PassThrough; done: Promise<number> }[] = [];
const clients: Client[] = [];
const logged: string[] = [];

function makeController(
    maxWaiting = 20,
    waitCaps: {
        maxConcurrentWaitsPerClient?: number;
        maxConcurrentWaitsTotal?: number;
    } = {},
) {
    return new AgentsController({
        folder,
        version: "9.9.9",
        onError: (error) => logged.push(String(error)),
        factory: createAgentServerFactory({
            bridge,
            queue: new CallQueue({ maxWaiting }),
            version: "9.9.9",
            reason: (code) => `refused: ${code}`,
            onError: (error) => logged.push(String(error)),
            ...waitCaps,
        }),
    });
}

/** A second client on the URL route, with its own name */
async function namedUrlClient(name: string) {
    const client = new Client({ name, version: "1.0" });
    clients.push(client);
    await client.connect(
        new StreamableHTTPClientTransport(
            new URL(`http://127.0.0.1:${port}/mcp`),
            {
                requestInit: {
                    headers: {
                        authorization: `Bearer ${readToken(folder)!}`,
                    },
                },
            },
        ),
    );
    return client;
}

const waitCalls = () =>
    editor.calls.filter((call) => call.tool === "wait_for_request");

/** A client on the relay, in the 2026-07-28 era or the 2025 one */
async function relayClient(era: "modern" | "legacy", name = "Test Agent") {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const done = runRelay({
        stdin,
        stdout,
        folder,
        socketPath: socketPathIn(folder),
        messages: MESSAGES,
    });
    relays.push({ stdin, done });
    const client = new Client(
        { name, version: "1.0.0" },
        era === "modern"
            ? { versionNegotiation: { mode: { pin: MODERN } } }
            : undefined,
    );
    clients.push(client);
    await client.connect(new StreamTransport(stdin, stdout));
    return { client, stdout, stdin, done };
}

interface Exchange {
    readonly request: { headers: Headers; body: string };
    readonly response: Record<string, unknown> | null;
    readonly status: number;
}

/** A client on the URL route, recording every exchange on the wire */
async function urlClient(era: "modern" | "auto" | "legacy", token: string) {
    const exchanges: Exchange[] = [];
    const recordingFetch: typeof fetch = async (input, init) => {
        const response = await fetch(input, init);
        const text = await response.clone().text();
        let parsed: Record<string, unknown> | null = null;
        try {
            const json =
                text.startsWith("event:") || text.includes("\ndata:")
                    ? text
                          .split("\n")
                          .find((l) => l.startsWith("data:"))
                          ?.slice(5)
                    : text;
            parsed = json
                ? (JSON.parse(json) as Record<string, unknown>)
                : null;
        } catch {
            parsed = null;
        }
        exchanges.push({
            request: {
                headers: new Headers(init?.headers),
                body: typeof init?.body === "string" ? init.body : "",
            },
            response: parsed,
            status: response.status,
        });
        return response;
    };
    const client = new Client(
        { name: "URL Agent", version: "1.0.0" },
        era === "legacy"
            ? undefined
            : {
                  versionNegotiation: {
                      mode: era === "auto" ? "auto" : { pin: MODERN },
                  },
              },
    );
    clients.push(client);
    await client.connect(
        new StreamableHTTPClientTransport(
            new URL(`http://127.0.0.1:${port}/mcp`),
            {
                requestInit: { headers: { Authorization: `Bearer ${token}` } },
                fetch: recordingFetch,
            },
        ),
    );
    return { client, exchanges };
}

const post = (
    path: string,
    {
        headers = {},
        body = "{}",
        method = "POST",
    }: {
        headers?: Record<string, string>;
        body?: string;
        method?: string;
    } = {},
) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            ...headers,
        },
        body:
            method === "GET" || method === "DELETE" || method === "OPTIONS"
                ? undefined
                : body,
    });

/** The status of a POST sent with exactly `headers`, `Host` included */
const rawStatus = (headers: Record<string, string>) =>
    new Promise<number>((resolve, reject) => {
        const request = http.request(
            {
                host: "127.0.0.1",
                port,
                path: "/mcp",
                method: "POST",
                headers,
                setHost: false,
            },
            (response) => {
                response.resume();
                resolve(response.statusCode ?? 0);
            },
        );
        request.once("error", reject);
        request.end("{}");
    });

beforeEach(async () => {
    folder = fs.mkdtempSync(join(tmpdir(), "om-agents-"));
    bridge = new RendererBridge();
    editor = new FakeEditor(bridge);
    bridge.attach(editor);
    bridge.onReady(editor.id, { tools: TOOLS });
    port = await freePort();
    settings = { enabled: true, urlEnabled: true, port, allowedFolders: [] };
    controller = makeController();
});

afterEach(async () => {
    editor.releaseAll();
    for (const client of clients.splice(0))
        await client.close().catch(() => undefined);
    for (const relay of relays.splice(0)) {
        relay.stdin.end();
        await relay.done;
    }
    await controller.close();
    fs.rmSync(folder, { recursive: true, force: true });
    // The token never reaches a log
    const token = readToken(folder);
    if (token) expect(logged.join("\n")).not.toContain(token);
    logged.length = 0;
});

describe.skipIf(process.platform === "win32")("off means off", () => {
    it("listens on nothing with the setting off, and only the socket with the first switch on", async () => {
        await controller.apply({ ...settings, enabled: false });
        expect(fs.existsSync(socketPathIn(folder))).toBe(false);
        expect(await canConnect(port)).toBe(false);

        await controller.apply({ ...settings, urlEnabled: false });
        expect(checkSocket(socketPathIn(folder), folder)).toBe("ok");
        expect(await canConnect(port)).toBe(false);

        await controller.apply(settings);
        expect(await canConnect(port)).toBe(true);
    });

    it("closes open connections when turned off", async () => {
        await controller.apply(settings);
        const { client } = await relayClient("legacy");
        await client.callTool({ name: "get_show_summary", arguments: {} });
        await controller.apply({ ...settings, enabled: false });
        expect(fs.existsSync(socketPathIn(folder))).toBe(false);
        expect(await canConnect(port)).toBe(false);
        // Once the relay has heard the connection close, it answers for the app
        await new Promise((r) => setTimeout(r, 50));
        const result = await client.callTool({
            name: "get_show_summary",
            arguments: {},
        });
        expect(result.isError).toBe(true);
        expect(JSON.stringify(result)).toContain(MESSAGES.notRunning);
    });
});

describe.skipIf(process.platform === "win32")("the socket route", () => {
    it("is owner-only: the folder 0700, the socket 0600", async () => {
        await controller.apply(settings);
        expect(fs.statSync(folder).mode & 0o777).toBe(0o700);
        expect(fs.statSync(socketPathIn(folder)).mode & 0o777).toBe(0o600);
    });

    it("the relay refuses an endpoint that isn't an owner-only socket of this user", async () => {
        await controller.apply(settings);
        fs.chmodSync(folder, 0o755);
        expect(checkSocket(socketPathIn(folder), folder)).toBe("not_owned");
        fs.chmodSync(folder, 0o700);
        await controller.close();
        fs.writeFileSync(socketPathIn(folder), "not a socket");
        expect(checkSocket(socketPathIn(folder), folder)).toBe("not_owned");
    });

    it.each(["modern", "legacy"] as const)(
        "serves a %s client through the relay: tools, the show summary and a page preview",
        async (era) => {
            await controller.apply(settings);
            const { client } = await relayClient(era);
            const { tools } = await client.listTools();
            expect(tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
            for (const tool of tools) {
                expect(tool.title).toBeTruthy();
                expect(tool.inputSchema).toBeTruthy();
                expect(tool.outputSchema).toBeTruthy();
                expect(tool.annotations?.openWorldHint).toBe(false);
            }
            const summary = await client.callTool({
                name: "get_show_summary",
                arguments: {},
            });
            expect(summary.isError).toBe(false);
            expect(summary.structuredContent).toMatchObject({
                ok: true,
                show: SHOW,
            });
            expect(summary.content).toContainEqual({
                type: "text",
                text: JSON.stringify(summary.structuredContent),
            });
            const preview = await client.callTool({
                name: "render_page_preview",
                arguments: { page: 1 },
            });
            expect(preview.content).toContainEqual({
                type: "image",
                data: PNG,
                mimeType: "image/png",
            });
            // The editor heard the client's own name
            expect(editor.calls.at(-1)?.client).toBe("Test Agent");
        },
    );

    it('answers "turn on Agents" when the app isn\'t listening, and keeps working after a restart', async () => {
        const { client } = await relayClient("legacy").catch(() => ({
            client: null,
        }));
        // The handshake itself is refused while nothing listens
        expect(client).toBeNull();

        await controller.apply(settings);
        const relay = await relayClient("legacy", "Restart Agent");
        await relay.client.callTool({
            name: "get_show_summary",
            arguments: {},
        });
        // The app quits and opens again
        await controller.close();
        controller = makeController();
        await controller.apply(settings);
        await new Promise((r) => setTimeout(r, 50));
        const again = await relay.client.callTool({
            name: "get_show_summary",
            arguments: {},
        });
        expect(again.structuredContent).toMatchObject({ ok: true });
        // The 2025 client's hello was replayed, so the app still knows its name
        expect(editor.calls.at(-1)?.client).toBe("Restart Agent");
    });

    it("a cancellation through the relay stops the call in the editor", async () => {
        await controller.apply(settings);
        const { client } = await relayClient("modern");
        const abort = new AbortController();
        const call = client.callTool(
            { name: "slow_write", arguments: { show: SHOW.id } },
            { signal: abort.signal },
        );
        await expect.poll(() => editor.calls.length).toBe(1);
        abort.abort();
        await expect(call).rejects.toThrow();
        await expect
            .poll(() => editor.cancels)
            .toEqual([editor.calls[0]!.callId]);
    });

    it("a relay that hangs up cancels its call", async () => {
        await controller.apply(settings);
        const relay = await relayClient("legacy");
        void relay.client
            .callTool({ name: "slow_write", arguments: { show: SHOW.id } })
            .catch(() => undefined);
        await expect.poll(() => editor.calls.length).toBe(1);
        relay.stdin.end();
        await relay.done;
        await expect.poll(() => editor.cancels.length).toBe(1);
    });
});

describe.skipIf(process.platform === "win32")("the relay's edges", () => {
    it("keeps text whole when a character falls across two reads", async () => {
        await controller.apply(settings);
        const { client } = await relayClient("legacy");
        const result = await client.callTool({
            name: "long_names",
            arguments: {},
        });
        expect((result.structuredContent as { names: string[] }).names).toEqual(
            LONG_NAMES,
        );
    });

    it("answers connection_lost for a call already sent when the app goes away", async () => {
        await controller.apply(settings);
        const { client } = await relayClient("modern");
        const call = client.callTool({
            name: "slow_write",
            arguments: { show: SHOW.id },
        });
        await expect.poll(() => editor.calls.length).toBe(1);
        await controller.close();
        const result = await call;
        expect(result.structuredContent).toMatchObject({
            ok: false,
            code: "connection_lost",
        });
        expect(result.isError).toBe(true);
    });
});

describe("the bridge's backstops", () => {
    const stuck = () => {
        const quiet = new RendererBridge({
            readTimeoutMs: 50,
            cancelGraceMs: 50,
        });
        const sent: string[] = [];
        quiet.attach({ id: 1, send: (channel) => sent.push(channel) });
        quiet.onReady(1, { tools: TOOLS });
        return { quiet, sent };
    };

    it("a read the editor never answers ends with internal_error", async () => {
        const { quiet } = stuck();
        await expect(
            quiet.call("get_show_summary", {}, null, undefined, {
                readOnly: true,
            }),
        ).rejects.toMatchObject({ code: "internal_error" });
    });

    it("a call stops waiting a moment after its client hangs up, so the queue moves on", async () => {
        const { quiet, sent } = stuck();
        const abort = new AbortController();
        const call = quiet.call("slow_write", {}, null, abort.signal);
        abort.abort();
        await expect(call).rejects.toMatchObject({ code: "cancelled" });
        expect(sent).toEqual([AGENTS_CALL_CHANNEL, AGENTS_CANCEL_CHANNEL]);
    });
});

describe("the queue", () => {
    it("runs calls one at a time and refuses one over the limit with busy", async () => {
        await controller.close();
        controller = makeController(1);
        await controller.apply(settings);
        const { client } = await urlClient("modern", readToken(folder)!);
        const first = client.callTool({
            name: "slow_write",
            arguments: { show: SHOW.id },
        });
        await expect.poll(() => editor.calls.length).toBe(1);
        const second = client.callTool({
            name: "get_show_summary",
            arguments: {},
        });
        // One waits; a third is over the limit
        await new Promise((r) => setTimeout(r, 50));
        const third = await client.callTool({
            name: "get_show_summary",
            arguments: {},
        });
        expect(third.structuredContent).toMatchObject({
            ok: false,
            code: "busy",
        });
        expect(editor.calls.length).toBe(1);
        editor.releaseAll();
        expect((await first).structuredContent).toMatchObject({
            ok: true,
            step: "st_1",
        });
        expect((await second).structuredContent).toMatchObject({ ok: true });
    });

    it("runs wait_for_request outside the call queue so other calls proceed while waiting", async () => {
        await controller.apply(settings);
        const { client } = await urlClient("modern", readToken(folder)!);
        const waiting = client.callTool({
            name: "wait_for_request",
            arguments: { request_id: "rq_1" },
        });
        await expect.poll(() => editor.calls.length).toBe(1);
        expect(editor.calls[0]!.tool).toBe("wait_for_request");

        // While wait_for_request is still waiting, normal calls run immediately without blocking.
        const summary = await client.callTool({
            name: "get_show_summary",
            arguments: {},
        });
        expect(summary.structuredContent).toMatchObject({
            ok: true,
            show: SHOW,
        });

        editor.releaseAll();
        expect((await waiting).structuredContent).toMatchObject({
            ok: true,
            request_id: "rq_1",
            status: "done",
        });
    });

    it("caps concurrent wait_for_request calls per requester, not per name: URL clients share one budget, each socket connection has its own", async () => {
        await controller.apply(settings);
        const { client: clientA } = await urlClient(
            "modern",
            readToken(folder)!,
        );
        const waits = Array.from(
            { length: MAX_CONCURRENT_WAITS_PER_CLIENT },
            (_, i) =>
                clientA.callTool({
                    name: "wait_for_request",
                    arguments: { request_id: `rq_${i}` },
                }),
        );
        await expect
            .poll(() => waitCalls().length)
            .toBe(MAX_CONCURRENT_WAITS_PER_CLIENT);
        // A URL request has no connection: main names the URL route as the requester
        expect(waitCalls().map((call) => call.requester)).toEqual(
            Array(MAX_CONCURRENT_WAITS_PER_CLIENT).fill(URL_ROUTE_REQUESTER),
        );

        // One more from the same client is refused with busy
        const overflow = await clientA.callTool({
            name: "wait_for_request",
            arguments: { request_id: "rq_overflow" },
        });
        expect(overflow.structuredContent).toMatchObject({
            ok: false,
            code: "busy",
        });

        // A URL client with another name is the same requester: renaming doesn't buy more waits
        const renamed = await namedUrlClient("Claude Desktop 2");
        const renamedWait = await renamed.callTool({
            name: "wait_for_request",
            arguments: { request_id: "rq_renamed" },
        });
        expect(renamedWait.structuredContent).toMatchObject({
            ok: false,
            code: "busy",
        });

        // A socket connection has its own budget
        if (process.platform !== "win32") {
            const { client: sock } = await relayClient("modern", "Cursor");
            const sockWait = sock.callTool({
                name: "wait_for_request",
                arguments: { request_id: "rq_other" },
            });
            await expect
                .poll(() => waitCalls().length)
                .toBe(MAX_CONCURRENT_WAITS_PER_CLIENT + 1);
            expect(waitCalls().at(-1)?.requester).toMatch(/^socket:/);
            editor.releaseAll();
            expect((await sockWait).structuredContent).toMatchObject({
                ok: true,
                status: "done",
            });
        }

        editor.releaseAll();
        for (const w of waits) {
            expect((await w).structuredContent).toMatchObject({
                ok: true,
                status: "done",
            });
        }

        // After settling, the URL route can wait again
        const before = waitCalls().length;
        const after = clientA.callTool({
            name: "wait_for_request",
            arguments: { request_id: "rq_again" },
        });
        await expect.poll(() => waitCalls().length).toBe(before + 1);
        editor.releaseAll();
        expect((await after).structuredContent).toMatchObject({
            ok: true,
            status: "done",
        });
    });

    it.skipIf(process.platform === "win32")(
        "gives each socket connection its own requester, kept across its calls, and caps waits from every connection together",
        async () => {
            await controller.close();
            controller = makeController(20, {
                maxConcurrentWaitsPerClient: 4,
                maxConcurrentWaitsTotal: 2,
            });
            await controller.apply(settings);
            // Two connections with the same name
            const { client: first } = await relayClient("modern", "Same");
            const { client: second } = await relayClient("modern", "Same");
            const firstWaits = [0, 1].map((i) =>
                first.callTool({
                    name: "wait_for_request",
                    arguments: { request_id: `rq_first_${i}` },
                }),
            );
            await expect.poll(() => waitCalls().length).toBe(2);
            const [a, b] = waitCalls();
            expect(a?.requester).toMatch(/^socket:/);
            expect(b?.requester).toBe(a?.requester);

            // The other connection is under its own cap but over the total: busy
            const secondWait = await second.callTool({
                name: "wait_for_request",
                arguments: { request_id: "rq_second" },
            });
            expect(secondWait.structuredContent).toMatchObject({
                ok: false,
                code: "busy",
            });

            editor.releaseAll();
            await Promise.all(firstWaits);
            const later = second.callTool({
                name: "wait_for_request",
                arguments: { request_id: "rq_second_again" },
            });
            await expect.poll(() => waitCalls().length).toBe(3);
            expect(waitCalls().at(-1)?.requester).toMatch(/^socket:/);
            expect(waitCalls().at(-1)?.requester).not.toBe(a?.requester);
            editor.releaseAll();
            expect((await later).structuredContent).toMatchObject({
                ok: true,
                status: "done",
            });
        },
    );

    it("withdraws pending person requests when a persistent socket client disconnects, but not after a stateless HTTP call", async () => {
        if (process.platform === "win32") return;
        await controller.apply(settings);

        // Stateless HTTP call returns waiting_for_person; closing the per-request server must NOT cancel it
        const { client: httpClient } = await urlClient(
            "modern",
            readToken(folder)!,
        );
        const httpRes = await httpClient.callTool({
            name: "ask_person",
            arguments: {},
        });
        expect(httpRes.structuredContent).toMatchObject({
            ok: true,
            status: "waiting_for_person",
            request_id: "rq_disconnect_1",
        });
        await new Promise((r) => setTimeout(r, 40));
        expect(
            editor.calls.some((call) => call.tool === "cancel_request"),
        ).toBe(false);

        // Persistent socket client opens a pending request, then disconnects -> cancel_request is sent
        const { client: sockClient, done } = await relayClient("modern");
        const sockRes = await sockClient.callTool({
            name: "ask_person",
            arguments: {},
        });
        expect(sockRes.structuredContent).toMatchObject({
            ok: true,
            status: "waiting_for_person",
            request_id: "rq_disconnect_1",
        });
        await sockClient.close();
        await done;

        await expect
            .poll(() =>
                editor.calls.find(
                    (call) =>
                        call.tool === "cancel_request" &&
                        (call.args as { request_id?: string }).request_id ===
                            "rq_disconnect_1",
                ),
            )
            .toBeDefined();
    });

    it("after a window reload, calls get app_closed until the window is back", async () => {
        await controller.apply(settings);
        const { client } = await urlClient("modern", readToken(folder)!);
        bridge.closed();
        const closed = await client.callTool({
            name: "get_show_summary",
            arguments: {},
        });
        expect(closed.structuredContent).toMatchObject({
            ok: false,
            code: "app_closed",
        });
        bridge.onReady(editor.id, { tools: TOOLS });
        const back = await client.callTool({
            name: "get_show_summary",
            arguments: {},
        });
        expect(back.structuredContent).toMatchObject({ ok: true });
    });
});

describe("the URL route", () => {
    it.each(["modern", "legacy"] as const)(
        "serves a %s client: tools, the show summary and a page preview",
        async (era) => {
            await controller.apply(settings);
            const { client } = await urlClient(era, readToken(folder)!);
            const { tools } = await client.listTools();
            expect(tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
            const summary = await client.callTool({
                name: "get_show_summary",
                arguments: {},
            });
            expect(summary.structuredContent).toMatchObject({
                ok: true,
                show: SHOW,
            });
            const preview = await client.callTool({
                name: "render_page_preview",
                arguments: { page: 1 },
            });
            expect(preview.content).toContainEqual({
                type: "image",
                data: PNG,
                mimeType: "image/png",
            });
            // On the URL route a 2025 client's name comes from its hello or its User-Agent
            expect(editor.calls.at(-1)?.client).toBeTruthy();
        },
    );

    it("speaks 2026-07-28 on the wire: discover, resultType, cache hints, serverInfo", async () => {
        await controller.apply(settings);
        const { client, exchanges } = await urlClient(
            "auto",
            readToken(folder)!,
        );
        await client.listTools();
        await client.callTool({ name: "get_show_summary", arguments: {} });
        const byMethod = (method: string) =>
            exchanges.find((e) =>
                e.request.body.includes(`"method":"${method}"`),
            );
        const discover = byMethod("server/discover");
        expect(discover?.status).toBe(200);
        const list = byMethod("tools/list")!.response!.result as Record<
            string,
            unknown
        >;
        expect(list.resultType).toBe("complete");
        expect(typeof list.ttlMs).toBe("number");
        expect(list.cacheScope).toBe("private");
        const call = byMethod("tools/call")!.response!.result as Record<
            string,
            unknown
        >;
        expect(call.resultType).toBe("complete");
        expect(
            (call._meta as Record<string, unknown>)[
                "io.modelcontextprotocol/serverInfo"
            ],
        ).toMatchObject({ name: "openmarch", version: "9.9.9" });

        // The same request with a header that doesn't match its body: -32020
        const sent = byMethod("tools/list")!.request;
        const headers = Object.fromEntries(sent.headers.entries());
        const mismatch = await post("/mcp", {
            headers: { ...headers, "mcp-method": "tools/call" },
            body: sent.body,
        });
        const mismatchBody = (await mismatch.json()) as {
            error?: { code: number };
        };
        expect(mismatchBody.error?.code).toBe(-32020);

        // An unsupported revision: 400
        const unsupported = await post("/mcp", {
            headers: { ...headers, "mcp-protocol-version": "2099-01-01" },
            body: sent.body.replaceAll(MODERN, "2099-01-01"),
        });
        expect(unsupported.status).toBe(400);
    });

    it("refuses a missing or wrong token with a bare 401, and the old token after New token", async () => {
        await controller.apply(settings);
        const token = readToken(folder)!;
        expect((await post("/mcp")).status).toBe(401);
        expect(
            (await post("/mcp", { headers: { authorization: "Bearer nope" } }))
                .status,
        ).toBe(401);
        const fresh = await controller.newToken();
        expect(fresh).not.toBe(token);
        expect(readToken(folder)).toBe(fresh);
        expect(
            (
                await post("/mcp", {
                    headers: { authorization: `Bearer ${token}` },
                })
            ).status,
        ).toBe(401);
        const { client } = await urlClient("modern", fresh);
        expect((await client.listTools()).tools.length).toBe(TOOLS.length);
    });

    it("takes the Bearer scheme in any case, and cancels a call whose client hangs up", async () => {
        await controller.apply(settings);
        const token = readToken(folder)!;
        const lower = await post("/mcp", {
            headers: { authorization: `bearer ${token}` },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "tools/list",
            }),
        });
        expect(lower.status).not.toBe(401);

        const { client } = await urlClient("modern", token);
        const abort = new AbortController();
        const call = client.callTool(
            { name: "slow_write", arguments: { show: SHOW.id } },
            { signal: abort.signal },
        );
        await expect.poll(() => editor.calls.length).toBe(1);
        abort.abort();
        await expect(call).rejects.toThrow();
        await expect.poll(() => editor.cancels.length).toBe(1);
    });

    it("keeps the token across an app restart", async () => {
        await controller.apply(settings);
        const token = readToken(folder);
        await controller.close();
        controller = makeController();
        await controller.apply(settings);
        expect(readToken(folder)).toBe(token);
    });

    it("refuses web pages, foreign hosts and preflights, hides .well-known, allows POST only", async () => {
        await controller.apply(settings);
        const auth = { authorization: `Bearer ${readToken(folder)!}` };
        expect(
            (
                await post("/mcp", {
                    headers: { ...auth, origin: "http://127.0.0.1:6272" },
                })
            ).status,
        ).toBe(403);
        expect(
            (await post("/mcp", { headers: { ...auth, origin: "null" } }))
                .status,
        ).toBe(403);
        expect(await rawStatus({ ...auth, host: `evil.example:${port}` })).toBe(
            403,
        );
        expect(await rawStatus({ ...auth, host: `[::1]:${port}` })).toBe(403);
        expect(
            await rawStatus({ ...auth, host: `127.0.0.1:${port + 1}` }),
        ).toBe(403);
        expect(
            (await post("/mcp", { headers: auth, method: "OPTIONS" })).status,
        ).toBe(403);
        expect(
            (await post("/.well-known/oauth-protected-resource")).status,
        ).toBe(404);
        expect(
            (
                await post("/.well-known/oauth-authorization-server", {
                    headers: auth,
                })
            ).status,
        ).toBe(404);
        expect(
            (await post("/mcp", { headers: auth, method: "GET" })).status,
        ).toBe(405);
        expect(
            (await post("/mcp", { headers: auth, method: "DELETE" })).status,
        ).toBe(405);
        const any = await post("/mcp", { headers: auth, method: "GET" });
        expect(any.headers.get("access-control-allow-origin")).toBeNull();
        expect(
            (
                await post("/mcp", {
                    headers: auth,
                    body: "x".repeat(1024 * 1024 + 1),
                })
            ).status,
        ).toBe(413);
    });

    it("binds to 127.0.0.1 only and writes connection.json owner-only", async () => {
        await controller.apply(settings);
        expect(await canConnect(port, "127.0.0.1")).toBe(true);
        expect(await canConnect(port, "::1")).toBe(false);
        if (process.platform !== "win32")
            expect(
                fs.statSync(join(folder, CONNECTION_FILE)).mode & 0o777,
            ).toBe(0o600);
        const info = JSON.parse(
            fs.readFileSync(join(folder, CONNECTION_FILE), "utf8"),
        );
        expect(info).toMatchObject({
            port,
            version: "9.9.9",
            pid: process.pid,
        });
    });

    it("says the port is in use instead of moving", async () => {
        const blocker = net.createServer().listen(port, "127.0.0.1");
        await new Promise((r) => blocker.once("listening", r));
        try {
            await controller.apply(settings);
            expect(controller.status().url).toMatchObject({
                state: "failed",
                reason: "port_in_use",
                port,
            });
        } finally {
            blocker.close();
        }
    });
});
