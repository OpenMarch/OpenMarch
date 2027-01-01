import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { build as viteBuild, type Plugin } from "vite";
import {
    BUILD_META_NAME,
    type AppBuild,
    type AppFile,
    type BuildName,
} from "./web/offline/protocol";

/**
 * Offline use of the web editor (ADR 0028): gives each build an id, lists its files, and writes
 * the service worker that keeps them on the person's device as `sw.js`.
 *
 * With `enabled` false, `sw.js` is the retired one, which removes an earlier build's. Every build
 * needs one or the other: a browser keeps using a service worker whose file is simply gone.
 */

/**
 * Files that load from the site: videos, source maps, and the Japanese, Chinese and Korean fonts
 * for PDF exports, of which the page keeps what a show uses (`web/renderer/pdfFontStore.ts`)
 */
const isLeftOut = (file: string, sources: readonly string[]) =>
    !file.startsWith("assets/") ||
    /\.(map|mp4)$/.test(file) ||
    sources.some((source) =>
        /@fontsource\/noto-sans-(jp|sc|tc|kr)\//.test(source),
    );

/** The 3D View's models, animations and tables, stored after the editor */
const isThreeD = (sources: readonly string[]) =>
    sources.some((source) => source.includes("src/view3d/assets/"));

const BUILD_ID_PLACEHOLDER = "__OPENMARCH_BUILD_ID__";
const VERSION_PLACEHOLDER = "__OPENMARCH_BUILD_VERSION__";
const web = (file: string) =>
    path.join(import.meta.dirname, "web", "offline", file);

/**
 * The version people see. A nightly has the last release's number, so it adds the commit's day
 * and hash, like the desktop nightlies' versions.
 */
export function buildVersion(version: string, channel: string): string {
    if (channel === "stable") return version;
    try {
        const [day, commit] = execFileSync(
            "git",
            ["log", "-1", "--format=%cd %h", "--date=format:%Y%m%d"],
            { cwd: import.meta.dirname, encoding: "utf8" },
        )
            .trim()
            .split(" ");
        return `${version.split("-")[0]}-${channel}.${day}.${commit}`;
    } catch {
        return version;
    }
}

async function bundleServiceWorker(entry: string, build: BuildName | AppBuild) {
    const result = await viteBuild({
        configFile: false,
        logLevel: "warn",
        publicDir: false,
        define: { __APP_BUILD__: JSON.stringify(build) },
        build: {
            write: false,
            target: "es2022",
            lib: { entry: web(entry), formats: ["iife"], name: "sw" },
        },
    });
    const output = Array.isArray(result) ? result[0] : result;
    if (!("output" in output)) throw new Error("No service worker was built");
    return output.output[0].code;
}

export const offlineApp = ({
    enabled,
    version,
}: {
    enabled: boolean;
    version: string;
}): Plugin => ({
    name: "openmarch-web-offline",
    apply: "build",
    transformIndexHtml: (html) =>
        html.replace(
            "</head>",
            `<meta name="${BUILD_META_NAME}" content="${BUILD_ID_PLACEHOLDER}" data-version="${VERSION_PLACEHOLDER}" />\n    </head>`,
        ),
    generateBundle: {
        // After Vite has added index.html and every asset
        order: "post",
        async handler(_options, bundle) {
            const files: AppFile[] = [];
            const threeD: AppFile[] = [];
            for (const [file, output] of Object.entries(bundle)) {
                const sources =
                    output.type === "asset" ? output.originalFileNames : [];
                if (isLeftOut(file, sources)) continue;
                const content =
                    output.type === "asset" ? output.source : output.code;
                (isThreeD(sources) ? threeD : files).push({
                    url: file,
                    bytes: Buffer.byteLength(content),
                });
            }
            for (const list of [files, threeD])
                list.sort((a, b) => (a.url < b.url ? -1 : 1));

            const page = bundle["index.html"];
            if (page?.type !== "asset") throw new Error("No index.html built");
            const html = String(page.source);
            if (!html.includes(BUILD_ID_PLACEHOLDER))
                throw new Error("index.html has no build id to fill in");
            const id = createHash("sha256")
                .update(html)
                .update(files.map(({ url }) => url).join("\n"))
                .digest("hex")
                .slice(0, 16);
            // The version isn't part of the id: a commit that changes no file is no update
            page.source = html
                .replace(BUILD_ID_PLACEHOLDER, id)
                .replace(VERSION_PLACEHOLDER, version);

            this.emitFile({
                type: "asset",
                fileName: "sw.js",
                source: enabled
                    ? await bundleServiceWorker("serviceWorker.ts", {
                          id,
                          version,
                          files,
                          threeD,
                      })
                    : await bundleServiceWorker("retiredServiceWorker.ts", {
                          id,
                          version,
                      }),
            });
            if (enabled) {
                const size = (list: AppFile[]) =>
                    `${list.length} files, ${(list.reduce((sum, f) => sum + f.bytes, 0) / 1e6).toFixed(1)} MB`;
                this.info(
                    `kept for offline use: ${size(files)}, then for 3D ${size(threeD)} (${id}, ${version})`,
                );
            }
        },
    },
});
