// @vitest-environment node
/**
 * The installed app ships every package under `dependencies` in package.json, with all of its own
 * (#980). The window's bundle already contains what the window uses, so only what the main process
 * and its workers load from `node_modules` belongs there; everything else is a devDependency.
 */
import { beforeAll, describe, expect, it } from "vitest";
import * as path from "path";
import { build, type Rollup } from "vite";
import pkg from "../../../package.json";

const root = path.resolve(__dirname, "../../..");
const dependencies = Object.keys(pkg.dependencies);

/** The main process's entries in `vite.config.mts`: a new one goes here too */
const ENTRIES = [
    "electron/main/start.ts",
    "electron/database/convertOnOpenWorker.ts",
    "electron/database/reportCopyWorker.ts",
];

const COMMENTS = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;

/** The main process's built files, bundled as `vite.config.mts` does. */
async function builtChunks(entry: string): Promise<Rollup.OutputChunk[]> {
    const output = (await build({
        configFile: false,
        logLevel: "silent",
        root,
        resolve: {
            alias: {
                "@": path.join(root, "src"),
                "@om-electron": path.join(root, "electron"),
            },
        },
        build: {
            write: false,
            minify: false,
            ssr: true,
            rollupOptions: {
                input: path.join(root, entry),
                external: (id) =>
                    id === "electron" ||
                    id.startsWith("node:") ||
                    dependencies.includes(id),
                output: { format: "cjs" },
            },
        },
        ssr: { noExternal: true },
    })) as Rollup.RollupOutput | Rollup.RollupOutput[];
    return (Array.isArray(output) ? output : [output])
        .flatMap((o) => o.output)
        .filter((c): c is Rollup.OutputChunk => c.type === "chunk");
}

describe("package.json dependencies", () => {
    let chunks: Rollup.OutputChunk[];
    beforeAll(async () => {
        chunks = (await Promise.all(ENTRIES.map(builtChunks))).flat();
    }, 120_000);

    it("lists only what the main process and its workers load", () => {
        const loaded = new Set(
            chunks.flatMap((c) => [...c.imports, ...c.dynamicImports]),
        );
        expect(
            dependencies.filter((name) => !loaded.has(name)),
            "move these to devDependencies: the installed app would ship them for nothing",
        ).toEqual([]);
    });

    // A devDependency is bundled into the main process's files, away from its own folder
    it("lists every package that reads its own files, as pdfkit does its fonts", () => {
        const readers = chunks
            .flatMap((c) => Object.entries(c.modules))
            .filter(
                ([id, module]) =>
                    id.includes("node_modules") &&
                    /__dirname|import\.meta\.(url|dirname)/.test(
                        (module.code ?? "").replace(COMMENTS, ""),
                    ),
            )
            .map(([id]) => id.split("node_modules/").at(-1));
        expect(
            readers,
            "move the packages these files are from to dependencies: bundled, they can't find their own files",
        ).toEqual([]);
    });
});
