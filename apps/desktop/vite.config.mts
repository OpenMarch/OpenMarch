// cspell:words ndarray mcpb
import { rmSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron";
import renderer from "vite-plugin-electron-renderer";
import pkg from "./package.json";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { thirdPartyNotices, workerNotices } from "./vite.notices.mjs";
import { modelImportWorker, ndarrayAliases } from "./vite.modelImport.mjs";
import { relayBuild } from "./vite.relay.mjs";

// https://vitejs.dev/config/
// eslint-disable-next-line max-lines-per-function
export default defineConfig(({ command }) => {
    rmSync("dist-electron", { recursive: true, force: true });

    const isServe = command === "serve";
    const isBuild = command === "build";
    const sourcemap = isServe || !!process.env.VSCODE_DEBUG;
    const electronAlias = {
        "@": path.join(__dirname, "src"),
        "@om-electron": path.join(__dirname, "electron"),
    };

    return {
        resolve: {
            alias: [
                ...Object.entries(electronAlias).map(([find, replacement]) => ({
                    find,
                    replacement,
                })),
                ...ndarrayAliases,
            ],
            extensions: [".js", ".ts", ".jsx", ".tsx", ".json"],
        },
        build: {
            // The licenses of the packages in the bundle: the installed app has no other copy, as
            // `node_modules` ships only what the main process loads from it. `workerNotices` lists
            // the web workers' own
            license: { fileName: "licenses/window-packages.md" },
            rollupOptions: {
                input: {
                    main: path.join(__dirname, "index.html"),
                    view3d: path.join(__dirname, "view3d.html"),
                },
            },
        },
        // The model import worker's Draco decoder (fork #998)
        worker: { plugins: () => [modelImportWorker(), workerNotices()] },
        plugins: [
            modelImportWorker(),
            // Keep tailwindcss here for the main renderer process
            tailwindcss(),
            react(),
            thirdPartyNotices(),
            sentryVitePlugin({
                authToken: process.env.SENTRY_AUTH_TOKEN,
                org: "openmarch-llc",
                project: "electron",
            }),
            electron([
                {
                    // Main-Process entry file of the Electron App: `start.ts` checks for the
                    // agents relay (`--mcp-stdio`) before the app's own startup (`index.ts`) loads
                    entry: { index: "electron/main/start.ts" },
                    onstart(options) {
                        if (process.env.VSCODE_DEBUG) {
                            console.log(
                                /* For `.vscode/.debug.script.mjs` */ "[startup] Electron App",
                            );
                        } else {
                            options.startup();
                        }
                    },
                    vite: {
                        resolve: {
                            alias: electronAlias,
                        },
                        build: {
                            sourcemap,
                            minify: isBuild,
                            license: { fileName: "licenses.md" },
                            outDir: "dist-electron/main",
                            rollupOptions: {
                                external: [
                                    "electron",
                                    "node",
                                    "node:sqlite",
                                ].concat(
                                    Object.keys(
                                        "dependencies" in pkg
                                            ? pkg.dependencies
                                            : {},
                                    ),
                                ),
                            },
                        },
                    },
                },
                {
                    // The convert-on-open worker thread (P9.8). The main process starts it from
                    // `dist-electron/worker/convertOnOpenWorker.js` (`convertWorkerHost.ts`).
                    // Also the bug report's show-copy worker (fork #801), reportCopyWorker.js.
                    entry: [
                        "electron/database/convertOnOpenWorker.ts",
                        "electron/database/reportCopyWorker.ts",
                    ],
                    onstart() {
                        // Each conversion starts a fresh worker, so a rebuild needs no restart.
                    },
                    vite: {
                        resolve: {
                            alias: electronAlias,
                        },
                        build: {
                            sourcemap,
                            minify: isBuild,
                            outDir: "dist-electron/worker",
                            rollupOptions: {
                                external: [
                                    "electron",
                                    "node",
                                    "node:sqlite",
                                ].concat(
                                    Object.keys(
                                        "dependencies" in pkg
                                            ? pkg.dependencies
                                            : {},
                                    ),
                                ),
                            },
                        },
                    },
                },
                // The agents relay for Claude Desktop's `.mcpb`, built alone as one file
                relayBuild({
                    outDir: "dist-electron/relay",
                    sourcemap,
                    minify: isBuild,
                    alias: electronAlias,
                }),
                {
                    // The editor's preload, and the 3D View window's. The 3D
                    // View preload runs sandboxed, so it must import only
                    // `electron` and share no chunk with the editor's.
                    entry: {
                        index: "electron/preload/index.ts",
                        view3d: "electron/preload/view3d.ts",
                    },
                    onstart(options) {
                        // Notify the Renderer-Process to reload the page when the Preload-Scripts build is complete,
                        // instead of restarting the entire Electron App.
                        options.reload();
                    },
                    vite: {
                        resolve: {
                            alias: electronAlias,
                        },
                        build: {
                            sourcemap: sourcemap ? "inline" : undefined, // #332
                            minify: isBuild,
                            outDir: "dist-electron/preload",
                            rollupOptions: {
                                external: Object.keys(
                                    "dependencies" in pkg
                                        ? pkg.dependencies
                                        : {},
                                ),
                            },
                        },
                    },
                },
            ]),
            // Use Node.js API in the Renderer-process
            renderer(),
        ],
        server:
            process.env.VSCODE_DEBUG &&
            (() => {
                const url = new URL(pkg.debug.env.VITE_DEV_SERVER_URL);
                return {
                    host: url.hostname,
                    port: +url.port,
                };
            })(),
        clearScreen: false,
    };
});
