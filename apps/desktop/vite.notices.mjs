// cspell:words licence fontsource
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
    {
        // The arrows and symbols in the app's text (packages/ui/src/text-symbols.css)
        from: "../../packages/ui/src/fonts/OFL.txt",
        to: "licenses/Noto-Sans-symbols-OFL-1.1.txt",
    },
    // The fonts PDF exports draw text in that Helvetica lacks (pdfFontFiles.ts)
    ...[
        "noto-sans",
        "noto-sans-jp",
        "noto-sans-kr",
        "noto-sans-sc",
        "noto-sans-tc",
        "noto-sans-thai",
    ].map((font) => ({
        from: `node_modules/@fontsource/${font}/LICENSE`,
        to: `licenses/${font}-OFL-1.1.txt`,
    })),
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
        // Some packages keep the licenses of what they're built from in a folder
        .flatMap((file) =>
            fs.statSync(path.join(dir, file)).isDirectory()
                ? fs
                      .readdirSync(path.join(dir, file), { recursive: true })
                      .sort()
                      .map((inner) => path.join(file, inner))
                      .filter((inner) =>
                          fs.statSync(path.join(dir, inner)).isFile(),
                      )
                : [file],
        )
        .map((file) => fs.readFileSync(path.join(dir, file), "utf8").trim());
    return [`## ${name} - ${version} (${license ?? "see below"})`, ...texts]
        .join("\n\n")
        .concat("\n");
}

/** FFmpeg's AAC encoder, which @mediabunny/aac-encoder carries and names only in its README */
const FFMPEG_ENTRY = `## FFmpeg, in @mediabunny/aac-encoder (LGPL-2.1-or-later)

Copyright the FFmpeg developers. https://ffmpeg.org
Licensed under the GNU Lesser General Public License, version 2.1 or later:
https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html
Source: https://github.com/FFmpeg/FFmpeg
How the encoder is built from it: https://github.com/Vanilagy/mediabunny
`;

/** Google's Draco decoder, which three carries without its license (`vite.modelImport.mjs`) */
const DRACO_ENTRY = `## Draco decoder (Apache-2.0)

Copyright The Draco Authors. https://github.com/google/draco
Licensed under the Apache License, Version 2.0: http://www.apache.org/licenses/LICENSE-2.0
`;

/**
 * Lists the licenses of the packages a bundle contains, with every license and notice file they
 * have. Vite's own `build.license` copies one file for each package and leaves workers out.
 *
 * @param {(entry: string) => string} fileName - where the list goes, from the entry's name
 * @returns {import("vite").Plugin}
 */
export const packageNotices = (fileName) => ({
    name: "openmarch-package-notices",
    apply: "build",
    generateBundle(_options, bundle) {
        const chunks = Object.values(bundle).filter(
            (file) => file.type === "chunk",
        );
        const modules = chunks.flatMap((chunk) => Object.keys(chunk.modules));
        const folders = new Set(modules.map(packageFolderOf).filter(Boolean));
        const entries = [...folders].map(licenseEntry).sort();
        if (modules.some((id) => id.includes("@mediabunny/aac-encoder")))
            entries.push(FFMPEG_ENTRY);
        if (modules.some((id) => id.includes("openmarch-draco-decoder")))
            entries.push(DRACO_ENTRY);
        if (entries.length === 0) return;
        const entry = chunks.find((chunk) => chunk.isEntry).name;
        this.emitFile({
            type: "asset",
            fileName: fileName(entry),
            source: `# Licenses of the packages in ${entry}\n\n${entries.join("\n")}`,
        });
    },
});

/** The web workers' lists, in `licenses/<worker>-packages.md` */
export const workerNotices = () =>
    packageNotices((worker) => `licenses/${worker}-packages.md`);
