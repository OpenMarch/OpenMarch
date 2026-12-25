// cspell:words licence
import fs from "node:fs";
import path from "node:path";

/**
 * License files for third-party material that the bundle carries in a form the
 * minifier strips comments from. Each is copied into the build as a stand-alone
 * text file, which is how their licenses ask to travel with copies.
 */
const NOTICES = [
    {
        // The yard number digits are outlines from the Inter typeface.
        from: "src/field/fieldNumeralGlyphs.LICENSE.txt",
        to: "licenses/Inter-OFL-1.1.txt",
    },
];

/** @returns {import("vite").Plugin} */
export const thirdPartyNotices = () => ({
    name: "openmarch-third-party-notices",
    apply: "build",
    generateBundle() {
        for (const notice of NOTICES)
            this.emitFile({
                type: "asset",
                fileName: notice.to,
                source: fs.readFileSync(
                    path.join(import.meta.dirname, notice.from),
                ),
            });
    },
});

/**
 * If a module id is a file of a package. Vite writes ids with `/` on Windows too
 *
 * @param {string} file
 */
export const isPackageFile = (file) => /[\\/]node_modules[\\/]/.test(file);

/** The folder of the package a bundled module is from, or null for the app's own code */
function packageFolderOf(moduleId) {
    const file = moduleId.replace(/^\0/, "").split("?")[0];
    if (!isPackageFile(file)) return null;
    // Up to the closest node_modules: above it is whoever uses the package
    for (
        let dir = path.dirname(file);
        path.basename(dir) !== "node_modules";
        dir = path.dirname(dir)
    ) {
        const manifest = path.join(dir, "package.json");
        // Some packages keep nameless package.json files in their subfolders
        if (
            fs.existsSync(manifest) &&
            JSON.parse(fs.readFileSync(manifest, "utf8")).name
        )
            return dir;
    }
    return null;
}

/** A package's name, version, license and the texts it asks to travel with copies */
function licenseEntry(dir) {
    const { name, version, license } = JSON.parse(
        fs.readFileSync(path.join(dir, "package.json"), "utf8"),
    );
    const texts = fs
        .readdirSync(dir)
        .filter((file) => /^(license|licence|copying|notice)/i.test(file))
        .map((file) => fs.readFileSync(path.join(dir, file), "utf8").trim());
    return [`## ${name} - ${version} (${license ?? "see below"})`, ...texts]
        .join("\n\n")
        .concat("\n");
}

/** Google's Draco decoder, which three carries without its license (`vite.modelImport.mjs`) */
const DRACO_ENTRY = `## Draco decoder (Apache-2.0)

Copyright The Draco Authors. https://github.com/google/draco
Licensed under the Apache License, Version 2.0: http://www.apache.org/licenses/LICENSE-2.0
`;

/**
 * Lists the licenses of the packages a web worker's bundle contains, in
 * `licenses/<worker>-packages.md`. Vite's own `build.license` leaves workers out.
 *
 * @returns {import("vite").Plugin}
 */
export const workerNotices = () => ({
    name: "openmarch-worker-notices",
    apply: "build",
    generateBundle(_options, bundle) {
        const chunks = Object.values(bundle).filter(
            (file) => file.type === "chunk",
        );
        const modules = chunks.flatMap((chunk) => Object.keys(chunk.modules));
        const folders = new Set(modules.map(packageFolderOf).filter(Boolean));
        const entries = [...folders].map(licenseEntry).sort();
        if (modules.some((id) => id.includes("openmarch-draco-decoder")))
            entries.push(DRACO_ENTRY);
        if (entries.length === 0) return;
        const worker = chunks.find((chunk) => chunk.isEntry).name;
        this.emitFile({
            type: "asset",
            fileName: `licenses/${worker}-packages.md`,
            source: `# Licenses of the packages in ${worker}\n\n${entries.join("\n")}`,
        });
    },
});
