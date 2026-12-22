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
const { folderAllowsOpen } = await import("../showFolderCheck");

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
