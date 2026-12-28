import path from "node:path";
import { packageNotices } from "./vite.notices.mjs";

/**
 * The main process's build. Its entry, `start.ts`, checks for the agents relay (`--mcp-stdio`)
 * and takes the single-instance lock before the app's own startup (`index.ts`) loads, so a second
 * process that only passes on a sign-in link quits at once (#1110).
 */
export const MAIN_ENTRY = path.join(
    import.meta.dirname,
    "electron/main/start.ts",
);

/**
 * What the built entry loads before it takes the lock and shouldn't, or none
 *
 * @param {Record<string, { type: string, fileName: string, isEntry?: boolean, imports?: string[], code?: string }>} bundle
 * @returns {string[]}
 */
export function mainEntryProblems(bundle) {
    const entries = Object.values(bundle).filter(
        (file) => file.type === "chunk" && file.isEntry,
    );
    if (entries.length !== 1)
        return [`expected one entry, got ${entries.length}`];
    const [entry] = entries;
    // A package the entry requires itself, as it does Electron, isn't in `imports`
    const required = [
        ...(entry.code ?? "").matchAll(
            /\brequire\(\s*["'`]([^."'`][^"'`]*)["'`]\s*\)/g,
        ),
    ].map(([, id]) => id);
    return [...new Set([...(entry.imports ?? []), ...required])]
        .filter((id) => id !== "electron")
        .map((id) => `${entry.fileName} imports "${id}"`);
}

/**
 * Fails the build when the entry loads part of the app before it takes the lock
 *
 * @returns {import("vite").Plugin}
 */
export const mainEntryAlone = () => ({
    name: "openmarch-main-entry-alone",
    apply: "build",
    generateBundle(_options, bundle) {
        const problems = mainEntryProblems(bundle);
        if (problems.length > 0)
            this.error(
                `The main process's entry must load only Electron before it takes the single-instance lock: ${problems.join("; ")}`,
            );
    },
});

/**
 * The main process's `vite-plugin-electron` build
 *
 * @param {{ outDir: string, external: string[], sourcemap?: boolean, minify?: boolean, alias?: Record<string, string> }} options
 * @returns {import("vite-plugin-electron").ElectronOptions}
 */
export const mainBuild = ({ outDir, external, sourcemap, minify, alias }) => ({
    entry: { index: MAIN_ENTRY },
    onstart(options) {
        if (process.env.VSCODE_DEBUG) {
            console.log(
                /* For `.vscode/.debug.script.mjs` */ "[startup] Electron App",
            );
        } else {
            void options.startup();
        }
    },
    vite: {
        resolve: { alias },
        plugins: [
            mainEntryAlone(),
            // The installed app has no other copy of what is bundled into the main process
            packageNotices(() => "licenses.md"),
        ],
        build: {
            sourcemap,
            minify,
            outDir,
            rollupOptions: { external },
        },
    },
});
