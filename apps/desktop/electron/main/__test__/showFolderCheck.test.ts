import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as realFs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const refuse = vi.hoisted(() => ({ code: null as string | null }));
vi.mock("node:fs", async (importOriginal) => {
    const actual = await importOriginal<typeof import("node:fs")>();
    return {
        ...actual,
        writeFileSync: (...args: Parameters<typeof actual.writeFileSync>) => {
            if (refuse.code && String(args[0]).endsWith(".tmp"))
                throw Object.assign(new Error(`${refuse.code}: refused`), {
                    code: refuse.code,
                });
            return actual.writeFileSync(...args);
        },
    };
});
const { folderAllowsOpen, newShowFolderProblem } =
    await import("../showFolderCheck");

describe("folderAllowsOpen", () => {
    let folder: string;
    let show: string;
    beforeEach(() => {
        folder = realFs.mkdtempSync(join(tmpdir(), "show-folder-"));
        show = join(folder, "Show.dots");
        realFs.writeFileSync(show, "show");
        vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => {
        refuse.code = null;
        vi.restoreAllMocks();
        realFs.rmSync(folder, { recursive: true, force: true });
    });

    it("allows a folder that takes new files, and leaves nothing there", async () => {
        expect(folderAllowsOpen(show)).toBe(true);
        await vi.waitFor(() =>
            expect(realFs.readdirSync(folder)).toEqual(["Show.dots"]),
        );
    });

    it("allows a folder Windows blocks, so the show can still be opened and saved elsewhere", () => {
        refuse.code = "ENOENT";
        expect(folderAllowsOpen(show, "win32")).toBe(true);
    });

    it.each([
        ["EPERM", "win32"],
        ["EACCES", "linux"],
        ["ENOSPC", "win32"],
        ["ENOENT", "darwin"],
    ] as const)("refuses on %s (%s)", (code, platform) => {
        refuse.code = code;
        expect(folderAllowsOpen(show, platform)).toBe(false);
    });
});

describe("newShowFolderProblem", () => {
    let folder: string;
    beforeEach(() => {
        folder = realFs.mkdtempSync(join(tmpdir(), "new-show-folder-"));
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => {
        vi.restoreAllMocks();
        realFs.rmSync(folder, { recursive: true, force: true });
    });
    const refuseWith = (code: string) =>
        vi
            .spyOn(realFs.promises, "writeFile")
            .mockRejectedValue(
                Object.assign(new Error(`${code}: refused`), { code }),
            );

    it("finds nothing wrong with a folder that takes new files, and leaves nothing there", async () => {
        expect(await newShowFolderProblem(folder)).toBeNull();
        await vi.waitFor(() => expect(realFs.readdirSync(folder)).toEqual([]));
    });

    it.each([
        ["ENOENT", "win32", "blockedByWindows"],
        ["EPERM", "win32", "folderNotWritable"],
        ["EACCES", "linux", "folderNotWritable"],
        // Not about the folder: saving the show says what's wrong
        ["ENOSPC", "win32", null],
    ] as const)("%s on %s is %s", async (code, platform, problem) => {
        refuseWith(code);
        expect(await newShowFolderProblem(folder, platform)).toBe(problem);
    });

    it("tries making a folder that isn't there, and leaves nothing behind", async () => {
        const later = join(folder, "2027", "Fall");
        expect(await newShowFolderProblem(later)).toBeNull();
        await vi.waitFor(() => expect(realFs.readdirSync(folder)).toEqual([]));
        vi.spyOn(realFs.promises, "mkdir").mockRejectedValue(
            Object.assign(new Error("ENOENT: refused"), { code: "ENOENT" }),
        );
        expect(await newShowFolderProblem(later, "win32")).toBe(
            "blockedByWindows",
        );
    });

    it("keeps deleting its test file while a sync app holds it", async () => {
        const unlink = realFs.promises.unlink;
        let held = 3;
        vi.spyOn(realFs.promises, "unlink").mockImplementation(async (path) => {
            if (held-- > 0)
                throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
            await unlink(path);
        });
        expect(await newShowFolderProblem(folder)).toBeNull();
        await vi.waitFor(() => expect(realFs.readdirSync(folder)).toEqual([]));
    });
});
