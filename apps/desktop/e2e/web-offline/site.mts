import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { workerPolicyFor } from "../../src/security/appCsp";
import { CONTENT_TYPES } from "../browser/serveRenderer.mjs";
import type { Version } from "./versions.mjs";

/** A download the site stopped halfway */
export interface HeldDownload {
    /** The browser has the first half of the file */
    started: Promise<void>;
    /** Drops the connection. The site serves the file as usual from then on. */
    cut: () => void;
}

/** The web editor's site, on a port of its own */
export interface Site {
    origin: string;
    /** Serves another version from now on */
    deploy: (version: Version) => void;
    /**
     * The site can't be reached until `start`: every connection to it fails. The browser itself
     * doesn't count as offline (`navigator.onLine`).
     */
    stop: () => void;
    start: () => void;
    /** The next request for `file` gets half of it, then nothing until it's cut */
    hold: (file: string) => HeldDownload;
    /** The files asked for since the last call, while the site was up */
    takeRequests: () => string[];
    close: () => Promise<void>;
}

/**
 * Serves `version` as Cloudflare does, but for one header: browsers may not keep any file by
 * themselves (`no-store`), where the real site lets them keep `assets/` for a year. So what opens
 * while the site is stopped, and what an update doesn't ask for again, can only come from the
 * version the service worker stored.
 */
export async function openSite(version: Version): Promise<Site> {
    let live = version;
    let up = true;
    let requests: string[] = [];
    let held: {
        file: string;
        reached: (r: http.ServerResponse) => void;
    } | null = null;

    const server = http.createServer((request, response) => {
        // Stopped by dropping connections, not by closing the port, which something else could
        // take before the site starts again
        if (!up) return void request.socket.destroy();
        const url = new URL(request.url ?? "/", "http://site");
        const file = decodeURIComponent(url.pathname.slice(1)) || "index.html";
        requests.push(file);
        const content = live.files.get(file)?.();
        if (!content) return void response.writeHead(404).end("Not found");
        // A worker's own policy, as the build's `_headers` sends it
        const worker = workerPolicyFor(url.href);
        response.writeHead(200, {
            "Content-Type":
                CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream",
            "Content-Length": content.length,
            "Cache-Control": "no-store",
            ...(worker ? { "Content-Security-Policy": worker.csp } : {}),
        });
        if (held?.file !== file) return void response.end(content);
        const { reached } = held;
        held = null;
        response.write(content.subarray(0, content.length / 2), () =>
            reached(response),
        );
    });
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    const { port } = server.address() as AddressInfo;

    return {
        origin: `http://127.0.0.1:${port}`,
        deploy: (next) => void (live = next),
        stop: () => {
            up = false;
            server.closeAllConnections();
        },
        start: () => void (up = true),
        hold: (file) => {
            if (!live.files.has(file)) throw new Error(`No ${file} to hold`);
            let response: http.ServerResponse | undefined;
            const started = new Promise<void>((resolve) => {
                held = {
                    file,
                    reached: (half) => {
                        response = half;
                        resolve();
                    },
                };
            });
            return { started, cut: () => void response?.destroy() };
        },
        takeRequests: () => {
            const taken = requests;
            requests = [];
            return taken;
        },
        close: () =>
            new Promise((resolve) => {
                server.close(() => resolve());
                server.closeAllConnections();
            }),
    };
}
