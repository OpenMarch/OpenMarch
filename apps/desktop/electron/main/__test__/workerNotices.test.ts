import path from "node:path";
import { describe, expect, it } from "vitest";
import { isPackageFile, workerNotices } from "../../../vite.notices.mjs";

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

    it("lists a bundled package with its license", () => {
        const module = path.resolve(
            import.meta.dirname,
            "../../../node_modules/mediabunny/package.json",
        );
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
                    // As Vite writes an id on every system
                    modules: { [module.replaceAll(path.sep, "/")]: {} },
                },
            },
        );
        expect(files).toHaveLength(1);
        expect(files[0].fileName).toBe("licenses/worker-packages.md");
        expect(files[0].source).toContain("## mediabunny - ");
    });
});
