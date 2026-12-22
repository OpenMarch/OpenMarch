import * as fs from "node:fs";
import * as net from "node:net";
import type { McpServerFactory } from "@modelcontextprotocol/server";
import {
    serveStdio,
    StdioServerTransport,
    type StdioServerHandle,
} from "@modelcontextprotocol/server/stdio";
import { MAX_REQUEST_BYTES } from "./httpRoute";
import {
    AgentsFolderError,
    ensureAgentsFolder,
    socketPathFits,
} from "./agentsFolder";

/**
 * The default route (ADR 0022 §2): a Unix domain socket in the owner-only `agents` folder, carrying
 * the stdio framing (one JSON-RPC message per line). The relay (`--mcp-stdio`) connects to it.
 * Each connection is served by its own server instance, pinned to the era its first message
 * opens. macOS and Linux only: Windows has no socket route until a native owner-only pipe exists.
 */

export type SocketRouteFailure =
    | "unsupported"
    | "path_too_long"
    | "folder"
    | "in_use"
    | "error";

export class SocketRouteError extends Error {
    constructor(readonly failure: SocketRouteFailure) {
        super(`The agents socket couldn't start: ${failure}`);
        this.name = "SocketRouteError";
    }
}

export interface SocketRoute {
    readonly path: string;
    /** Closes the socket and every connection, and removes the socket file */
    close(): Promise<void>;
    /** Open connections, for tests */
    readonly connectionCount: number;
}

/** Whether something answers at `path` (another OpenMarch's socket) */
function answers(path: string): Promise<boolean> {
    return new Promise((resolve) => {
        const probe = net.connect(path);
        probe.once("connect", () => {
            probe.destroy();
            resolve(true);
        });
        probe.once("error", () => resolve(false));
    });
}

/** Removes a stale socket file this user owns; anything else at the path is left alone */
async function clearStaleSocket(path: string): Promise<void> {
    let stat: fs.Stats;
    try {
        stat = fs.lstatSync(path);
    } catch {
        return;
    }
    if (!stat.isSocket() || stat.uid !== process.getuid?.())
        throw new SocketRouteError("folder");
    if (await answers(path)) throw new SocketRouteError("in_use");
    fs.rmSync(path, { force: true });
}

export async function startSocketRoute({
    folder,
    path,
    factory,
    onError,
}: {
    folder: string;
    path: string;
    factory: McpServerFactory;
    onError?: (error: Error) => void;
}): Promise<SocketRoute> {
    if (process.platform === "win32") throw new SocketRouteError("unsupported");
    if (!socketPathFits(path)) throw new SocketRouteError("path_too_long");
    try {
        ensureAgentsFolder(folder);
    } catch (error) {
        if (error instanceof AgentsFolderError)
            throw new SocketRouteError("folder");
        throw error;
    }
    await clearStaleSocket(path);

    const handles = new Map<net.Socket, StdioServerHandle>();
    const server = net.createServer((socket) => {
        socket.on("error", () => socket.destroy());
        const handle = serveStdio(factory, {
            // A request over 1 MB is refused (ADR 0022 §4.1)
            transport: new StdioServerTransport(socket, socket, {
                maxBufferSize: MAX_REQUEST_BYTES,
            }),
            onerror: onError,
        });
        handles.set(socket, handle);
        // The relay hung up: its calls that haven't committed are cancelled (ADR 0022 §4)
        socket.once("close", () => {
            handles.delete(socket);
            void handle.close();
        });
    });

    await new Promise<void>((resolve, reject) => {
        server.once("error", (error: NodeJS.ErrnoException) =>
            reject(
                new SocketRouteError(
                    error.code === "EADDRINUSE" ? "in_use" : "error",
                ),
            ),
        );
        // Owner-only from the start: the folder is 0700, and the socket gets 0600 below
        const previous = process.umask(0o177);
        try {
            server.listen(path, () => resolve());
        } finally {
            process.umask(previous);
        }
    });
    fs.chmodSync(path, 0o600);
    server.on("error", (error) => onError?.(error));

    return {
        path,
        get connectionCount() {
            return handles.size;
        },
        close: async () => {
            const closing = new Promise<void>((resolve) =>
                server.close(() => resolve()),
            );
            for (const [socket, handle] of [...handles]) {
                handles.delete(socket);
                await handle.close().catch(() => undefined);
                socket.destroy();
            }
            await closing;
            fs.rmSync(path, { force: true });
        },
    };
}
