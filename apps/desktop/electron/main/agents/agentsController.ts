import * as fs from "node:fs";
import type { McpServerFactory } from "@modelcontextprotocol/server";
import { socketPathIn } from "./agentsFolder";
import type { AgentsSettings } from "./agentsSettings";
import {
    newToken as makeToken,
    readToken,
    writeConnectionFile,
} from "./connectionFile";
import { HttpRouteError, startHttpRoute, type HttpRoute } from "./httpRoute";
import {
    SocketRouteError,
    startSocketRoute,
    type SocketRoute,
} from "./socketRoute";
import type {
    AgentsStatus,
    RouteState,
} from "../../../src/agents/settingsProtocol";

/**
 * Turns the routes on and off as the Agents settings say (ADR 0022 §1, §2). Off means off: with
 * the setting off nothing listens, and turning it off closes every connection at once. The socket
 * route is the default; the URL route listens only while its own switch is on too. Windows has
 * only the URL route until a native owner-only pipe exists.
 */

export interface AgentsControllerDeps {
    readonly folder: string;
    readonly version: string;
    readonly factory: McpServerFactory;
    readonly platform?: NodeJS.Platform;
    readonly onError?: (error: Error) => void;
}

export class AgentsController {
    private settings: AgentsSettings | null = null;
    private socket: SocketRoute | null = null;
    private http: HttpRoute | null = null;
    private token: string | null = null;
    private socketState: RouteState = { state: "off" };
    private urlState: RouteState = { state: "off" };
    /** Settings are applied one change at a time */
    private applying: Promise<void> = Promise.resolve();
    private readonly listeners = new Set<(status: AgentsStatus) => void>();

    constructor(private readonly deps: AgentsControllerDeps) {}

    private get platform(): NodeJS.Platform {
        return this.deps.platform ?? process.platform;
    }

    get socketPath(): string | null {
        return this.platform === "win32"
            ? null
            : socketPathIn(this.deps.folder);
    }

    status(): AgentsStatus {
        return {
            enabled: this.settings?.enabled ?? false,
            socket: this.socketState,
            url: { ...this.urlState, port: this.settings?.port ?? 0 },
        };
    }

    onStatus(listener: (status: AgentsStatus) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** The URL route's token, kept until `newToken`; null while the URL route has never run */
    currentToken(): string | null {
        return this.token ?? readToken(this.deps.folder);
    }

    /** Applies `settings`; resolves once the routes are as they say */
    apply(settings: AgentsSettings): Promise<void> {
        this.applying = this.applying
            .then(() => this.applyNow(settings))
            .catch((error: unknown) => this.deps.onError?.(error as Error));
        return this.applying;
    }

    /** Closes everything, as turning Agents off does */
    close(): Promise<void> {
        return this.apply({
            enabled: false,
            urlEnabled: false,
            port: this.settings?.port ?? 0,
            allowedFolders: [],
        });
    }

    /**
     * A new URL token: the old one stops working at once (requests read the token each time) and
     * `connection.json` holds the new one.
     */
    async newToken(): Promise<string> {
        await this.applying;
        const token = makeToken();
        this.writeConnection(token, this.settings?.port ?? 0);
        this.token = token;
        // The Settings window shows the token; it reads it again on this
        this.emit();
        return token;
    }

    private emit(): void {
        const status = this.status();
        for (const listener of [...this.listeners]) listener(status);
    }

    private writeConnection(token: string, port: number): void {
        fs.mkdirSync(this.deps.folder, { recursive: true, mode: 0o700 });
        writeConnectionFile(this.deps.folder, {
            port,
            token,
            version: this.deps.version,
            pid: process.pid,
        });
    }

    private async applyNow(settings: AgentsSettings): Promise<void> {
        const previous = this.settings;
        this.settings = settings;
        const wantSocket = settings.enabled && this.platform !== "win32";
        const wantUrl = settings.enabled && settings.urlEnabled;

        if (!wantSocket && this.socket) {
            await this.socket.close();
            this.socket = null;
        }
        const portChanged =
            previous !== null && previous.port !== settings.port;
        if (this.http && (!wantUrl || portChanged)) {
            await this.http.close();
            this.http = null;
        }

        if (this.platform === "win32")
            this.socketState = { state: "unsupported" };
        else if (!wantSocket) this.socketState = { state: "off" };
        else if (!this.socket) {
            try {
                this.socket = await startSocketRoute({
                    folder: this.deps.folder,
                    path: socketPathIn(this.deps.folder),
                    factory: this.deps.factory,
                    onError: this.deps.onError,
                });
                this.socketState = { state: "on" };
            } catch (error) {
                this.socketState = {
                    state: "failed",
                    reason:
                        error instanceof SocketRouteError
                            ? error.failure
                            : "error",
                };
                if (!(error instanceof SocketRouteError))
                    this.deps.onError?.(error as Error);
            }
        }

        if (!wantUrl) this.urlState = { state: "off" };
        else if (!this.http) await this.startUrlRoute(settings.port);
        this.emit();
    }

    private async startUrlRoute(port: number): Promise<void> {
        let token: string;
        try {
            token = this.token ?? readToken(this.deps.folder) ?? makeToken();
            this.writeConnection(token, port);
            this.token = token;
        } catch (error) {
            // The token couldn't be kept owner-only: the route doesn't start
            this.deps.onError?.(error as Error);
            this.urlState = { state: "failed", reason: "connection_file" };
            return;
        }
        try {
            this.http = await startHttpRoute({
                port,
                token: () => this.token ?? "",
                factory: this.deps.factory,
                onError: this.deps.onError,
            });
            this.urlState = { state: "on" };
        } catch (error) {
            this.urlState = {
                state: "failed",
                reason:
                    error instanceof HttpRouteError &&
                    error.failure === "port_in_use"
                        ? "port_in_use"
                        : "error",
            };
        }
    }
}
