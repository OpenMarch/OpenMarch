// cspell:words modelcontextprotocol
import * as net from "node:net";
import { StringDecoder } from "node:string_decoder";
import type { Readable, Writable } from "node:stream";
import { checkSocket, type SocketCheck } from "./agentsFolder";

/**
 * The relay (ADR 0022 §2, Implementation notes > Socket and relay): `OpenMarch --mcp-stdio`. An MCP
 * client starts it and talks to it over stdio; it passes each line to the app's owner-only socket
 * and each line back. Before it sends anything it checks that the socket belongs to this user. It
 * never starts the app or opens a show.
 *
 * - The app isn't running, or Agents is off: requests are answered "Open OpenMarch and turn on
 *   Agents in Settings".
 * - The socket drops: requests already written are answered `connection_lost`, because the relay
 *   can't know whether they committed; later ones go on a new connection.
 * - A 2025-era client's `initialize` is replayed on each new connection, so the app knows its name
 *   and era after a restart.
 * - stdin closes: the relay closes its connection, which cancels its calls, and exits.
 * - stdout carries only MCP messages.
 */

export interface RelayMessages {
    /** The app isn't running, or Agents is off */
    readonly notRunning: string;
    /** The socket dropped while a request was out */
    readonly connectionLost: string;
    /** The socket isn't this user's */
    readonly notOwned: string;
}

export interface RelayOptions {
    readonly stdin: Readable;
    readonly stdout: Writable;
    /** For the relay's own notes; never the token or message contents */
    readonly log?: (message: string) => void;
    readonly folder: string;
    readonly socketPath: string;
    readonly messages: RelayMessages;
    /** For tests */
    readonly connect?: (path: string) => net.Socket;
    readonly checkSocket?: (path: string, folder: string) => SocketCheck;
}

/** The largest request taken from the client (ADR 0022 §4.1) */
export const MAX_REQUEST_LINE = 1024 * 1024;
/** The largest answer taken from the app: a page preview's PNG rides in one */
const MAX_ANSWER_LINE = 32 * 1024 * 1024;

/** JSON-RPC's code for a server error the relay gives itself */
const RELAY_ERROR = -32000;

type Id = string | number;

interface JsonRpc {
    readonly jsonrpc?: string;
    readonly id?: Id | null;
    readonly method?: string;
    readonly params?: { readonly _meta?: Record<string, unknown> };
}

/**
 * Splits a byte stream into lines, calling `onLine` for each non-empty one. Bytes are decoded as
 * UTF-8 across chunks, so a character split between two reads stays whole. A line over `max`
 * characters is dropped, up to its end, and `onTooLong` is called once for it.
 */
function lineReader(
    onLine: (line: string) => void,
    onTooLong: () => void,
    max: number,
) {
    const decoder = new StringDecoder("utf8");
    let buffer = "";
    /** Dropping the rest of a line that was too long */
    let skipping = false;
    return (chunk: Buffer | string) => {
        buffer += typeof chunk === "string" ? chunk : decoder.write(chunk);
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, newline).replace(/\r$/, "");
            buffer = buffer.slice(newline + 1);
            if (skipping) skipping = false;
            else if (line.length > max) onTooLong();
            else if (line.trim().length > 0) onLine(line);
        }
        if (buffer.length > max) {
            buffer = "";
            if (!skipping) onTooLong();
            skipping = true;
        }
    };
}

function parse(line: string): JsonRpc | null {
    try {
        const value = JSON.parse(line) as unknown;
        return typeof value === "object" &&
            value !== null &&
            !Array.isArray(value)
            ? (value as JsonRpc)
            : null;
    } catch {
        return null;
    }
}

const isRequest = (message: JsonRpc | null): message is JsonRpc & { id: Id } =>
    message !== null &&
    typeof message.method === "string" &&
    (typeof message.id === "string" || typeof message.id === "number");

/** Whether a request was sent in the 2026-07-28 era, with the per-request envelope */
const isModern = (message: JsonRpc): boolean =>
    Object.keys(message.params?._meta ?? {}).some((key) =>
        key.startsWith("io.modelcontextprotocol/"),
    );

/**
 * The relay's own answer to `request`: a tool result refusing the call for `tools/call`, so the
 * agent's model reads the reason, and a JSON-RPC error for anything else.
 */
export function relayAnswer(
    request: JsonRpc & { id: Id },
    code: "app_closed" | "connection_lost",
    reason: string,
): string {
    if (request.method === "tools/call") {
        const refusal = { ok: false, code, reason };
        return JSON.stringify({
            jsonrpc: "2.0",
            id: request.id,
            result: {
                ...(isModern(request) ? { resultType: "complete" } : {}),
                content: [{ type: "text", text: JSON.stringify(refusal) }],
                structuredContent: refusal,
                isError: true,
            },
        });
    }
    return JSON.stringify({
        jsonrpc: "2.0",
        id: request.id,
        error: { code: RELAY_ERROR, message: reason },
    });
}

/** Runs the relay until stdin closes. Resolves with the exit code */
// eslint-disable-next-line max-lines-per-function
export function runRelay(options: RelayOptions): Promise<number> {
    const {
        stdin,
        stdout,
        folder,
        socketPath,
        messages,
        log = () => undefined,
    } = options;
    const connect = options.connect ?? ((path: string) => net.connect(path));
    const check = options.checkSocket ?? checkSocket;

    /** The connection now, or null between connections */
    let socket: net.Socket | null = null;
    /** Becomes the connection once it is open (and, for a 2025 client, initialized) */
    let opening: Promise<net.Socket | null> | null = null;
    /** Requests written on the current connection and not yet answered */
    let inFlight = new Map<Id, JsonRpc & { id: Id }>();
    /** A 2025-era client's handshake, replayed on each new connection */
    let initialize: (JsonRpc & { id: Id }) | null = null;
    let initializedLine: string | null = null;
    let replayCount = 0;
    /** The id of a replayed `initialize` whose answer the client mustn't see, and its waiter */
    let replay: { id: string; done: () => void } | null = null;
    /** Messages from the client, sent one at a time so a reconnect keeps their order */
    let sending: Promise<void> = Promise.resolve();
    let ended = false;

    const write = (line: string) => {
        if (!stdout.writableEnded) stdout.write(`${line}\n`);
    };

    const onSocketLine = (line: string) => {
        const message = parse(line);
        if (message && replay && message.id === replay.id) {
            replay.done();
            return;
        }
        if (message && message.method === undefined && message.id != null)
            inFlight.delete(message.id);
        write(line);
    };

    const dropped = (from: net.Socket) => {
        if (socket !== from) return;
        socket = null;
        opening = null;
        replay?.done();
        replay = null;
        // Already written: it may have committed, so the agent reads the show before retrying
        const lost = inFlight;
        inFlight = new Map();
        if (ended) return;
        for (const request of lost.values())
            write(
                relayAnswer(
                    request,
                    "connection_lost",
                    messages.connectionLost,
                ),
            );
        log("The connection to OpenMarch closed");
    };

    const open = (): Promise<net.Socket | null> => {
        const status = check(socketPath, folder);
        if (status !== "ok") {
            if (status === "not_owned") log(messages.notOwned);
            return Promise.resolve(null);
        }
        return new Promise((resolve) => {
            const next = connect(socketPath);
            next.once("error", () => resolve(null));
            next.once("connect", () => {
                next.removeAllListeners("error");
                socket = next;
                next.on(
                    "data",
                    lineReader(
                        onSocketLine,
                        () => next.destroy(),
                        MAX_ANSWER_LINE,
                    ),
                );
                next.on("error", () => next.destroy());
                next.once("close", () => dropped(next));
                if (!initialize) {
                    resolve(next);
                    return;
                }
                // A 2025-era client said hello on an earlier connection: say it again here
                const id = `openmarch-relay-${++replayCount}`;
                const timer = setTimeout(() => replay?.done(), 10_000);
                replay = {
                    id,
                    done: () => {
                        clearTimeout(timer);
                        replay = null;
                        if (initializedLine) next.write(`${initializedLine}\n`);
                        resolve(socket === next ? next : null);
                    },
                };
                next.write(`${JSON.stringify({ ...initialize, id })}\n`);
            });
        });
    };

    const connection = (): Promise<net.Socket | null> => {
        if (socket && !opening) return Promise.resolve(socket);
        opening ??= open().then((ready) => {
            opening = null;
            return ready;
        });
        return opening;
    };

    const forward = async (line: string) => {
        const message = parse(line);
        if (message?.method === "initialize" && isRequest(message))
            initialize = message;
        if (message?.method === "notifications/initialized")
            initializedLine = line;
        const target = await connection();
        if (!target) {
            if (isRequest(message))
                write(relayAnswer(message, "app_closed", messages.notRunning));
            return;
        }
        if (isRequest(message)) inFlight.set(message.id, message);
        target.write(`${line}\n`);
    };

    return new Promise<number>((resolve) => {
        const finish = () => {
            if (ended) return;
            ended = true;
            // Closing the connection cancels this relay's calls that haven't committed
            socket?.end();
            socket?.destroy();
            resolve(0);
        };
        stdin.on(
            "data",
            lineReader(
                (line) => {
                    sending = sending
                        .then(() => forward(line))
                        .catch(() => undefined);
                },
                () => log("A message from the client was too long"),
                MAX_REQUEST_LINE,
            ),
        );
        stdin.once("end", () => void sending.then(finish));
        stdin.once("close", () => void sending.then(finish));
        stdin.once("error", finish);
    });
}
