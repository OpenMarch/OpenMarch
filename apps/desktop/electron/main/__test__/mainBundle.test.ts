// @vitest-environment node
/**
 * What the main process loads, and when, in the app's own build of it
 * (`vite.main.mjs`):
 * - the entry (`start.ts`) decides what the process is before it loads
 *   anything of the app, so a second process quits at once (#1110);
 * - the app's startup (`index.ts` and the chunks it loads statically) holds no
 *   renderer module (P9.3). Chunks loaded with a dynamic `import()` (the
 *   convert-on-open flow, only when its gate is on) are allowed to.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as fs from "fs";
import * as path from "path";
import type { Rollup } from "vite";
import { build } from "vite-plugin-electron";
import pkg from "../../../package.json";
import { mainBuild, mainEntryProblems } from "../../../vite.main.mjs";
import { defaultConvertWorkerPath } from "../convertWorkerHost";

const root = path.resolve(__dirname, "../../..");

/** Renderer-only modules that must never load at startup. */
const RENDERER_ONLY = [
    /\/src\/global\/database\/db\.ts$/,
    /\/src\/App\.tsx$/,
    /\/src\/stores\//,
    /\/src\/components\/canvas\//,
    /\/src\/timeline\/convert\//,
    /\/electron\/database\/convertOnOpen\.ts$/,
    /\/electron\/main\/convertOnOpenFlow\.ts$/,
];

let chunks: Rollup.OutputChunk[];
let entry: Rollup.OutputChunk;
/** The chunk that starts the app: `index.ts` */
let app: Rollup.OutputChunk;

beforeAll(async () => {
    const options = mainBuild({
        outDir: "dist-electron/main",
        external: [
            "electron",
            "node",
            "node:sqlite",
            ...Object.keys(pkg.dependencies),
        ],
        minify: true,
        alias: {
            "@": path.join(root, "src"),
            "@om-electron": path.join(root, "electron"),
        },
    });
    const vite = options.vite!;
    const output = (await build({
        ...options,
        vite: {
            ...vite,
            root,
            logLevel: "silent",
            build: { ...vite.build, write: false },
        },
    })) as Rollup.RollupOutput | Rollup.RollupOutput[];
    chunks = (Array.isArray(output) ? output : [output])
        .flatMap((o) => o.output)
        .filter((c): c is Rollup.OutputChunk => c.type === "chunk");
    entry = chunks.find((c) => c.isEntry)!;
    app = chunks.find((c) =>
        c.facadeModuleId?.endsWith("/electron/main/index.ts"),
    )!;
}, 120_000);

describe("the main process's entry", () => {
    /** Runs the built entry with a stand-in Electron; `loaded` lists what it asked for. */
    async function runEntry(
        args: string[],
        lockIsFree: boolean,
        loadError?: unknown,
    ) {
        const loaded: string[] = [];
        const electronApp = {
            requestSingleInstanceLock: vi.fn(() => lockIsFree),
            releaseSingleInstanceLock: vi.fn(),
            exit: vi.fn(),
        };
        const dialog = { showErrorBox: vi.fn() };
        const runRelayFromElectron = vi.fn();
        const reportFailedLoad = vi.fn();
        const load = (id: string) => {
            const name = id.replace(/^\.\//, "");
            loaded.push(name);
            if (id === "electron") return { app: electronApp, dialog };
            const module = chunks.find((c) => c.fileName === name);
            const startsIt =
                name === app.fileName ||
                module?.facadeModuleId?.endsWith("/agents/relayMain.ts");
            if (!startsIt) return { reportFailedLoad };
            if (loadError !== undefined) throw loadError;
            return { runRelayFromElectron };
        };
        // eslint-disable-next-line no-new-func
        new Function("require", "process", "console", entry.code)(
            load,
            { argv: ["OpenMarch", ...args], env: {} },
            { error: vi.fn() },
        );
        await new Promise((done) => setTimeout(done, 0));
        return {
            loaded,
            electronApp,
            dialog,
            reportFailedLoad,
            runRelayFromElectron,
        };
    }

    it("is named as package.json names it, and loads no other chunk", () => {
        expect(pkg.main).toBe(`dist-electron/main/${entry.fileName}`);
        expect(entry.imports).toEqual([]);
    });

    it("starts the app once it holds the lock", async () => {
        const { loaded, electronApp } = await runEntry([], true);
        expect(electronApp.requestSingleInstanceLock).toHaveBeenCalledOnce();
        expect(loaded).toEqual(["electron", app.fileName]);
        expect(electronApp.exit).not.toHaveBeenCalled();
    });

    it("quits without loading the app when another instance holds the lock", async () => {
        const { loaded, electronApp } = await runEntry(
            ["openmarch://auth/callback?code=1&state=2"],
            false,
        );
        expect(electronApp.exit).toHaveBeenCalledExactlyOnceWith(0);
        expect(loaded).toEqual(["electron"]);
    });

    it("runs the agents relay without asking for the lock", async () => {
        const { loaded, electronApp, runRelayFromElectron } = await runEntry(
            ["--mcp-stdio"],
            false,
        );
        expect(electronApp.requestSingleInstanceLock).not.toHaveBeenCalled();
        expect(runRelayFromElectron).toHaveBeenCalledOnce();
        expect(loaded).not.toContain(app.fileName);
        expect(electronApp.exit).not.toHaveBeenCalled();
    });

    it("lets go of the lock, says so and quits when the app can't load", async () => {
        const error = new Error("config.json is damaged");
        const { electronApp, dialog, reportFailedLoad } = await runEntry(
            [],
            true,
            error,
        );
        expect(dialog.showErrorBox).toHaveBeenCalledExactlyOnceWith(
            "OpenMarch couldn't start",
            "config.json is damaged",
        );
        expect(reportFailedLoad).toHaveBeenCalledExactlyOnceWith(error);
        // The message waits for a click, and a launch meanwhile must be able to start
        expect(
            electronApp.releaseSingleInstanceLock.mock.invocationCallOrder[0],
        ).toBeLessThan(dialog.showErrorBox.mock.invocationCallOrder[0]!);
        expect(electronApp.exit).toHaveBeenCalledExactlyOnceWith(1);
    });

    it("quits even when what the app threw can't be shown", async () => {
        const { electronApp } = await runEntry([], true, Object.create(null));
        expect(electronApp.releaseSingleInstanceLock).toHaveBeenCalledOnce();
        expect(electronApp.exit).toHaveBeenCalledExactlyOnceWith(1);
    });

    it("quits without a dialog when the agents relay can't load", async () => {
        const { electronApp, dialog } = await runEntry(
            ["--mcp-stdio"],
            false,
            new Error("missing module"),
        );
        expect(dialog.showErrorBox).not.toHaveBeenCalled();
        expect(electronApp.exit).toHaveBeenCalledExactlyOnceWith(1);
    });

    it("fails the build if it would load part of the app first", () => {
        const problems = mainEntryProblems({
            "index.js": {
                type: "chunk",
                fileName: "index.js",
                isEntry: true,
                imports: ["electron", "shared.js"],
            },
            "shared.js": { type: "chunk", fileName: "shared.js" },
        });
        expect(problems).toEqual(['index.js imports "shared.js"']);
    });

    it("fails the build if the entry itself requires another package", () => {
        const problems = mainEntryProblems({
            "index.js": {
                type: "chunk",
                fileName: "index.js",
                isEntry: true,
                imports: [],
                code: 'const e=require("electron"),s=require("electron-store");import("./app.js")',
            },
        });
        expect(problems).toEqual(['index.js imports "electron-store"']);
    });
});

describe("the main-process startup bundle", () => {
    it("has no renderer module outside lazily loaded chunks", () => {
        const byName = new Map(chunks.map((c) => [c.fileName, c]));

        // The app's own chunk and everything it imports statically.
        const startup = new Set<string>();
        const queue = [app.fileName];
        while (queue.length) {
            const name = queue.shift()!;
            if (startup.has(name)) continue;
            startup.add(name);
            queue.push(...(byName.get(name)?.imports ?? []));
        }
        const startupModules = [...startup].flatMap(
            (name) => byName.get(name)?.moduleIds ?? [],
        );
        const lazyModules = chunks
            .filter((c) => !startup.has(c.fileName))
            .flatMap((c) => c.moduleIds);

        const offenders = startupModules.filter((id) =>
            RENDERER_ONLY.some((pattern) => pattern.test(id)),
        );
        expect(offenders).toEqual([]);
        // The check sees the converter at all: it is in a lazily loaded chunk.
        expect(
            lazyModules.some((id) =>
                /\/electron\/database\/convertOnOpen\.ts$/.test(id),
            ),
        ).toBe(true);
    });
});

describe("the app build", () => {
    // Vite loads `vite.config.js`, `.mjs`, `.ts` and `.cjs` before `vite.config.mts`, so a stray
    // copy (such as tsc's output, which `tsconfig.node.json` now writes under node_modules/.tmp)
    // would build the app instead of it (P9.8).
    it("uses vite.config.mts: no other Vite config shadows it", () => {
        const shadows = [
            "vite.config.js",
            "vite.config.mjs",
            "vite.config.ts",
            "vite.config.cjs",
        ].filter((file) => fs.existsSync(path.join(root, file)));
        expect(shadows).toEqual([]);
    });

    it("builds the convert-on-open and report-copy workers next to the main process", () => {
        const config = fs.readFileSync(
            path.join(root, "vite.config.mts"),
            "utf-8",
        );
        // One worker entry list; reports.ts starts ../worker/reportCopyWorker.js
        expect(config).toContain('"electron/database/convertOnOpenWorker.ts"');
        expect(config).toContain('"electron/database/reportCopyWorker.ts"');
        expect(config).toContain('outDir: "dist-electron/worker"');
        expect(
            defaultConvertWorkerPath(path.join(root, "dist-electron/main")),
        ).toBe(
            path.join(
                root,
                "dist-electron/worker",
                `${path.parse("convertOnOpenWorker.ts").name}.js`,
            ),
        );
    });
});
