// cspell:words Streamable
import { createHash, timingSafeEqual } from "node:crypto";
import * as http from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import {
    createMcpHandler,
    type McpServerFactory,
} from "@modelcontextprotocol/server";

/**
 * The opt-in URL route (ADR 0022 §2, Implementation notes > URL route): Streamable HTTP at
 * `http://127.0.0.1:<port>/mcp`, for clients that can only connect by URL. Every request needs the
 * token. Web pages are kept out by the token and by refusing any request with an `Origin`; the
 * `Host` check stops DNS rebinding. 2025-era clients are served by the SDK's stateless legacy mode.
 */

export const DEFAULT_AGENTS_PORT = 6272;
export const MCP_PATH = "/mcp";
/** The largest request body taken (ADR 0022 §4.1) */
export const MAX_REQUEST_BYTES = 1024 * 1024;

export class HttpRouteError extends Error {
    constructor(readonly failure: "port_in_use" | "error") {
        super(`The agents URL route couldn't start: ${failure}`);
        this.name = "HttpRouteError";
    }
}

export interface HttpRoute {
    readonly port: number;
    close(): Promise<void>;
}

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Whether `header` is `Bearer <token>`, compared in constant time */
export function hasToken(header: string | undefined, token: string): boolean {
    // The scheme's name is case-insensitive (RFC 7235)
    const match = /^Bearer ([^\s]+)$/i.exec(header ?? "");
    return match !== null && timingSafeEqual(digest(match[1]!), digest(token));
}

/** Whether `host` names this route: `127.0.0.1:<port>` or `localhost:<port>`, nothing else */
export function isOwnHost(host: string | undefined, port: number): boolean {
    if (!host) return false;
    const lower = host.toLowerCase();
    return lower === `127.0.0.1:${port}` || lower === `localhost:${port}`;
}

function answer(res: http.ServerResponse, status: number): void {
    res.writeHead(status, { "content-length": "0" }).end();
}

/**
 * Checks a request before the MCP handler sees it, in order: a preflight or any `Origin` is `403`,
 * a foreign `Host` is `403`, `/.well-known/*` is `404` (some clients start an OAuth login after a
 * `401`), any other path is `404`, a missing or wrong token is a bare `401`, and `GET` and `DELETE`
 * are `405`. Returns true when the request may go on.
 */
export function admit(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    { port, token }: { port: number; token: () => string },
): boolean {
    if (req.method === "OPTIONS" || req.headers.origin !== undefined) {
        answer(res, 403);
        return false;
    }
    if (!isOwnHost(req.headers.host, port)) {
        answer(res, 403);
        return false;
    }
    const path = (req.url ?? "").split("?")[0] ?? "";
    if (path.startsWith("/.well-known/") || path !== MCP_PATH) {
        answer(res, 404);
        return false;
    }
    if (!hasToken(req.headers.authorization, token())) {
        answer(res, 401);
        return false;
    }
    if (req.method !== "POST") {
        res.writeHead(405, { allow: "POST", "content-length": "0" }).end();
        return false;
    }
    const length = Number(req.headers["content-length"] ?? 0);
    if (Number.isFinite(length) && length > MAX_REQUEST_BYTES) {
        answer(res, 413);
        return false;
    }
    return true;
}

export async function startHttpRoute({
    port,
    token,
    factory,
    onError,
}: {
    port: number;
    /** Read on every request, so New token takes effect at once */
    token: () => string;
    factory: McpServerFactory;
    onError?: (error: Error) => void;
}): Promise<HttpRoute> {
    const mcp = createMcpHandler(factory, {
        legacy: "stateless",
        maxRequestBodySize: MAX_REQUEST_BYTES,
        onerror: onError,
    });
    const handle = toNodeHandler(mcp, {
        maxRequestBodySize: MAX_REQUEST_BYTES,
        onerror: onError,
    });
    const sockets = new Set<import("node:net").Socket>();
    const server = http.createServer((req, res) => {
        if (!admit(req, res, { port, token })) return;
        void Promise.resolve(handle(req, res)).catch((error: unknown) => {
            onError?.(error as Error);
            if (!res.headersSent) answer(res, 500);
            else res.destroy();
        });
    });
    server.on("connection", (socket) => {
        sockets.add(socket);
        socket.once("close", () => sockets.delete(socket));
    });
    await new Promise<void>((resolve, reject) => {
        server.once("error", (error: NodeJS.ErrnoException) =>
            reject(
                new HttpRouteError(
                    error.code === "EADDRINUSE" || error.code === "EACCES"
                        ? "port_in_use"
                        : "error",
                ),
            ),
        );
        // 127.0.0.1 only: never 0.0.0.0, `::` or a LAN address
        server.listen({ port, host: "127.0.0.1", exclusive: true }, () =>
            resolve(),
        );
    });
    server.on("error", (error) => onError?.(error));
    return {
        port,
        close: async () => {
            const closing = new Promise<void>((resolve) =>
                server.close(() => resolve()),
            );
            await mcp.close().catch(() => undefined);
            for (const socket of sockets) socket.destroy();
            await closing;
        },
    };
}
