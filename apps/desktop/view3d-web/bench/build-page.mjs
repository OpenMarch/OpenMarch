// TEMPORARY, fork only (see README.md). Builds the web preview's bench page
// (`page/bench.html`) of the desktop app at argv[2] into argv[3], with that
// tree's own Vite and config: a production build, as the preview deploys.
//   node build-page.mjs <apps/desktop of a tree> <out dir>
// cspell:ignore ndarray
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

// Real paths: macOS's temporary folder is a symlink, and Vite wants the
// page's path under its root as written.
const desktop = fs.realpathSync(path.resolve(process.argv[2]));
const outDir = path.resolve(process.argv[3]);
const req = createRequire(path.join(desktop, "package.json"));
const { build } = await import(pathToFileURL(req.resolve("vite")).href);

const web = path.join(desktop, "view3d-web");
let configFile = path.join(web, "vite.config.mts");
// Trees from before the preview's config took the model import worker's
// Draco decoder (fork #998) don't build: give them a config that adds it.
let wrapper = null;
if (
    fs.existsSync(path.join(desktop, "vite.modelImport.mjs")) &&
    !fs.readFileSync(configFile, "utf8").includes("modelImportWorker")
) {
    wrapper = path.join(web, ".bench-vite.config.mts");
    fs.writeFileSync(
        wrapper,
        `import { mergeConfig } from "vite";
import base from "./vite.config.mts";
import { modelImportWorker, ndarrayAliases } from "../vite.modelImport.mjs";
export default mergeConfig(base, {
    resolve: { alias: ndarrayAliases },
    worker: { plugins: () => [modelImportWorker()] },
    plugins: [modelImportWorker()],
});
`,
    );
    configFile = wrapper;
}

try {
    await build({
        configFile,
        root: web,
        logLevel: "warn",
        build: {
            outDir,
            emptyOutDir: true,
            rollupOptions: {
                input: path.join(web, "bench/page/bench.html"),
            },
        },
    });
} finally {
    if (wrapper) fs.rmSync(wrapper, { force: true });
}
