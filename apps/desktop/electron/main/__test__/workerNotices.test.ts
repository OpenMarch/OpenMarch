import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isPackageFile, workerNotices } from "../../../vite.notices.mjs";

const DESKTOP = path.resolve(import.meta.dirname, "../../..");

describe("the workers' license notices", () => {
    it.each([
        ["C:/work/node_modules/mediabunny/dist/index.js", true],
        ["C:\\work\\node_modules\\mediabunny\\dist\\index.js", true],
        ["/work/node_modules/mediabunny/dist/index.js", true],
        ["C:/work/src/aacEncode.worker.ts", false],
        ["/work/my_node_modules/a.js", false],
    ])("%s is from a package: %s", (file, expected) => {
        expect(isPackageFile(file)).toBe(expected);
    });

    /** The list for a bundle of these files, given from the desktop app's folder */
    function listFor(...modules: string[]) {
        const files: { fileName: string; source: string }[] = [];
        const { generateBundle } = workerNotices() as unknown as {
            generateBundle: (options: unknown, bundle: unknown) => void;
        };
        generateBundle.call(
            {
                emitFile: (file: (typeof files)[number]) => files.push(file),
            },
            {},
            {
                "worker.js": {
                    type: "chunk",
                    isEntry: true,
                    name: "worker",
                    modules: Object.fromEntries(
                        modules.map((module) => [
                            // As Vite writes an id on every system
                            path
                                .join(DESKTOP, module)
                                .replaceAll(path.sep, "/"),
                            {},
                        ]),
                    ),
                },
            },
        );
        expect(files).toHaveLength(1);
        return files[0];
    }

    it("lists a bundled package with its license", () => {
        const { fileName, source } = listFor(
            "node_modules/mediabunny/package.json",
        );
        expect(fileName).toBe("licenses/worker-packages.md");
        expect(source).toContain("## mediabunny - ");
        expect(source).not.toContain("FFmpeg");
    });

    it("credits FFmpeg with the AAC encoder built from it", () => {
        const { source } = listFor(
            "node_modules/@mediabunny/aac-encoder/package.json",
        );
        expect(source).toContain("## FFmpeg");
        // Kept in a folder of the package
        expect(source).toContain(
            fs
                .readFileSync(
                    path.join(
                        DESKTOP,
                        "node_modules/@mediabunny/aac-encoder",
                        "licenses/ffmpeg/COPYING.LGPLv2.1",
                    ),
                    "utf8",
                )
                .trim(),
        );
    });

    it("copies a package's notices along with its license", () => {
        const folder = "node_modules/gltf-validator";
        const { source } = listFor(`${folder}/package.json`);
        for (const file of ["LICENSE", "NOTICES"])
            expect(source).toContain(
                fs
                    .readFileSync(path.join(DESKTOP, folder, file), "utf8")
                    .trim(),
            );
    });
});
