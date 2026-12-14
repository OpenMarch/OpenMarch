// cspell:words mcpb
import { isBuiltin } from "node:module";
import path from "node:path";

/**
 * The agents relay as a plain Node script, for Claude Desktop's `.mcpb` bundle (ADR 0022).
 * `writeMcpbBundle` packs only `relayNode.js`, and the bundle has no `node_modules`, so the
 * relay must be one file that needs nothing but Node's own modules. Built with the workers,
 * it once imported a shared `rolldown-runtime-*.js` chunk the bundle left out.
 */
export const RELAY_ENTRY = path.join(
    import.meta.dirname,
    "electron/main/agents/relayNode.ts",
);

/**
 * Why a built relay can't run alone, or none
 *
 * @param {Record<string, { type: string, fileName: string, imports?: string[], dynamicImports?: string[] }>} bundle
 * @returns {string[]}
 */
export function relayBundleProblems(bundle) {
    const problems = [];
    const chunks = Object.values(bundle).filter(
        (file) => file.type === "chunk",
    );
    if (chunks.length !== 1)
        problems.push(
            `expected one file, got ${chunks.map((chunk) => chunk.fileName).join(", ") || "none"}`,
        );
    for (const chunk of chunks)
        for (const id of [
            ...(chunk.imports ?? []),
            ...(chunk.dynamicImports ?? []),
        ])
            if (!isBuiltin(id))
                problems.push(
                    `${chunk.fileName} imports "${id}", which the .mcpb doesn't carry`,
                );
    return problems;
}

/**
 * Fails the build when the relay isn't one self-contained file
 *
 * @returns {import("vite").Plugin}
 */
export const relaySelfContained = () => ({
    name: "openmarch-relay-self-contained",
    apply: "build",
    generateBundle(_options, bundle) {
        const problems = relayBundleProblems(bundle);
        if (problems.length > 0)
            this.error(
                `The agents relay must be one file needing only Node's own modules: ${problems.join("; ")}`,
            );
    },
});

/**
 * The relay's `vite-plugin-electron` build
 *
 * @param {{ outDir: string, sourcemap?: boolean, minify?: boolean, alias?: Record<string, string> }} options
 * @returns {import("vite-plugin-electron").ElectronOptions}
 */
export const relayBuild = ({ outDir, sourcemap, minify, alias }) => ({
    entry: RELAY_ENTRY,
    onstart() {
        // Claude Desktop starts the relay itself, so a rebuild needs no restart.
    },
    vite: {
        resolve: { alias },
        plugins: [relaySelfContained()],
        build: {
            sourcemap,
            minify,
            outDir,
            rollupOptions: {
                // Only Node's own modules stay outside (vite-plugin-electron adds them, and
                // `electron`, which the guard refuses); every package is bundled in.
                external: [],
                // One file, never a chunk beside it
                output: { codeSplitting: false },
            },
        },
    },
});
