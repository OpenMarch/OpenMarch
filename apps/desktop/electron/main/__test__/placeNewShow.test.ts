import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { placeNewShow } from "../placeNewShow";

const errno = (code: string) =>
    Object.assign(new Error(`${code}: operation failed`), { code });

/** A clock and sleep that advance together, so retries take no real time. */
function fakeClock() {
    let time = 0;
    return {
        now: () => time,
        sleep: async (ms: number) => {
            time += ms;
        },
    };
}

describe("placeNewShow", () => {
    let root: string;
    let documents: string;
    let draft: string;
    let target: string;

    beforeEach(() => {
        root = fs.mkdtempSync(join(tmpdir(), "place-new-show-"));
        documents = join(root, "Documents");
        fs.mkdirSync(documents);
        draft = join(root, "draft.dots");
        fs.writeFileSync(draft, "new show");
        target = join(documents, "Opener.dots");
    });

    afterEach(() => {
        vi.restoreAllMocks();
        fs.rmSync(root, { recursive: true, force: true });
    });

    /** Windows' Controlled folder access: no new files, and no renames in or out (0.2.1 VM run). */
    function blockFolder() {
        const open = fs.promises.open;
        vi.spyOn(fs.promises, "open").mockImplementation((path, flags, mode) =>
            String(path).startsWith(documents) && String(flags).startsWith("w")
                ? Promise.reject(errno("ENOENT"))
                : open(path, flags, mode),
        );
        const rename = vi.fn(() => Promise.reject(errno("EPERM")));
        return { rename };
    }

    it("saves the draft at the chosen path and removes the draft", async () => {
        await expect(placeNewShow(draft, target)).resolves.toEqual({
            ok: true,
        });
        expect(fs.readFileSync(target, "utf8")).toBe("new show");
        expect(fs.existsSync(draft)).toBe(false);
        expect(fs.readdirSync(documents)).toEqual(["Opener.dots"]);
    });

    it("makes the folder when it doesn't exist", async () => {
        const nested = join(documents, "2027", "Fall", "Opener.dots");
        expect((await placeNewShow(draft, nested)).ok).toBe(true);
        expect(fs.readFileSync(nested, "utf8")).toBe("new show");
    });

    it("replaces a show already there, which is never missing meanwhile", async () => {
        fs.writeFileSync(target, "old show");
        const seen: string[] = [];
        const result = await placeNewShow(draft, target, {
            rename: async (from, to) => {
                seen.push(fs.readFileSync(target, "utf8"));
                await fs.promises.rename(from, to);
            },
        });
        expect(result.ok).toBe(true);
        expect(seen).toEqual(["old show"]);
        expect(fs.readFileSync(target, "utf8")).toBe("new show");
        expect(fs.readdirSync(documents)).toEqual(["Opener.dots"]);
    });

    it.each([true, false])(
        "says Windows blocked the folder at once, keeping the draft (replacing a show: %s)",
        async (replacing) => {
            if (replacing) fs.writeFileSync(target, "old show");
            const { rename } = blockFolder();
            const sleep = vi.fn(async () => {});

            const result = await placeNewShow(draft, target, {
                platform: "win32",
                rename,
                sleep,
            });

            expect(result).toMatchObject({
                ok: false,
                problem: "blockedByWindows",
                step: "writeCopy",
                errorCode: "ENOENT",
            });
            expect(rename).not.toHaveBeenCalled();
            expect(sleep).not.toHaveBeenCalled();
            expect(fs.readFileSync(draft, "utf8")).toBe("new show");
            expect(fs.readdirSync(documents)).toEqual(
                replacing ? ["Opener.dots"] : [],
            );
            if (replacing)
                expect(fs.readFileSync(target, "utf8")).toBe("old show");
        },
    );

    it.each([
        ["ENOENT", "blockedByWindows"],
        ["EPERM", "folderNotWritable"],
    ])(
        "says so when the folder has to be made in one that refuses it (%s)",
        async (code, problem) => {
            // What Electron gives for a new folder in blocked Documents (Windows 11 VM)
            const mkdir = vi
                .spyOn(fs.promises, "mkdir")
                .mockRejectedValue(errno(code));
            const nested = join(documents, "2027", "Fall", "Opener.dots");

            expect(
                await placeNewShow(draft, nested, { platform: "win32" }),
            ).toMatchObject({
                ok: false,
                problem,
                step: "makeFolder",
                errorCode: code,
            });
            expect(mkdir).toHaveBeenCalledOnce();
            expect(fs.readFileSync(draft, "utf8")).toBe("new show");
            expect(fs.readdirSync(documents)).toEqual([]);
        },
    );

    it("works in another folder after the first was blocked", async () => {
        blockFolder();
        expect(
            (await placeNewShow(draft, target, { platform: "win32" })).ok,
        ).toBe(false);
        const elsewhere = join(root, "Shows", "Opener.dots");
        expect(
            (await placeNewShow(draft, elsewhere, { platform: "win32" })).ok,
        ).toBe(true);
        expect(fs.readFileSync(elsewhere, "utf8")).toBe("new show");
    });

    it("says when the person can't write in the folder", async () => {
        vi.spyOn(fs.promises, "open").mockRejectedValue(errno("EACCES"));
        expect(await placeNewShow(draft, target)).toMatchObject({
            ok: false,
            problem: "folderNotWritable",
        });
        expect(fs.existsSync(draft)).toBe(true);
    });

    it("waits out a program that holds the old show for a moment", async () => {
        fs.writeFileSync(target, "old show");
        let failures = 20;
        const result = await placeNewShow(draft, target, {
            ...fakeClock(),
            platform: "win32",
            rename: async (from, to) => {
                if (failures-- > 0) throw errno("EPERM");
                await fs.promises.rename(from, to);
            },
        });
        expect(result.ok).toBe(true);
        expect(fs.readFileSync(target, "utf8")).toBe("new show");
    });

    it("keeps both shows when a program never lets go of the old one", async () => {
        fs.writeFileSync(target, "old show");
        const result = await placeNewShow(draft, target, {
            ...fakeClock(),
            platform: "win32",
            rename: () => Promise.reject(errno("EPERM")),
        });
        expect(result).toMatchObject({
            ok: false,
            problem: "targetInUse",
            step: "replace",
            errorCode: "EPERM",
        });
        expect(fs.readFileSync(target, "utf8")).toBe("old show");
        expect(fs.readFileSync(draft, "utf8")).toBe("new show");
        expect(fs.readdirSync(documents)).toEqual(["Opener.dots"]);
    });

    it("doesn't blame the folder for other failures", async () => {
        const spy = vi
            .spyOn(fs.promises, "open")
            .mockRejectedValue(errno("ENOSPC"));
        expect(await placeNewShow(draft, target)).toMatchObject({
            ok: false,
            problem: null,
            errorCode: "ENOSPC",
        });
        spy.mockRestore();

        fs.rmSync(draft);
        expect(
            await placeNewShow(draft, target, { platform: "win32" }),
        ).toMatchObject({ ok: false, problem: null, errorCode: "ENOENT" });
        expect(fs.readdirSync(documents)).toEqual([]);
    });
});
