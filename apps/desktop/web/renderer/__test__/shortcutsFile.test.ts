// @vitest-environment node
/**
 * The web editor's Export… and Import… for shortcuts (`shortcutsFile.ts`, ADR 0024), with the
 * page's download, share sheet and picker stood in for.
 */
import { describe, expect, it, vi } from "vitest";
import {
    MAX_SHORTCUTS_FILE_BYTES,
    SHORTCUTS_FILE_NAME,
} from "../../../src/shortcuts/shortcutsFileProtocol";
import {
    parseShortcutsFile,
    serializeShortcutsFile,
} from "../../../src/shortcuts/shortcutsFile";
import {
    createShortcutsFileHandlers,
    type WebShortcutsFileDeps,
} from "../shortcutsFile";

function setup(overrides: Partial<WebShortcutsFileDeps> = {}) {
    const deps = {
        save: vi.fn<WebShortcutsFileDeps["save"]>(async () => "downloaded"),
        pick: vi.fn<WebShortcutsFileDeps["pick"]>(async () => null),
        offerTap: vi.fn<WebShortcutsFileDeps["offerTap"]>(),
        saved: vi.fn<WebShortcutsFileDeps["saved"]>(),
        ...overrides,
    };
    return { deps, handlers: createShortcutsFileHandlers(deps) };
}

describe("web shortcuts file handlers", () => {
    it("downloads the text as openmarch-shortcuts.json, and picking that file reads back the same overrides", async () => {
        const { deps, handlers } = setup();
        const text = serializeShortcutsFile({
            nextPage: ["K"],
            performUndo: ["$mod+Alt+Z"],
        });

        expect(await handlers.save(text)).toEqual({
            status: "saved",
            name: SHORTCUTS_FILE_NAME,
        });
        const [bytes, name] = deps.save.mock.calls[0];
        expect(name).toBe(SHORTCUTS_FILE_NAME);

        deps.pick.mockResolvedValue(
            new File([bytes as BlobPart], name, { type: "application/json" }),
        );
        const opened = await handlers.open();
        expect(deps.pick).toHaveBeenCalledWith(".json,application/json");
        const parsed =
            opened.status === "opened" &&
            parseShortcutsFile(opened.text, "mac");
        expect(parsed && parsed.ok && parsed.imported.overrides).toEqual({
            nextPage: ["K"],
            performUndo: ["$mod+Alt+Z"],
        });
    });

    it("refuses text that isn't a shortcuts file's without saving", async () => {
        const { deps, handlers } = setup();
        expect(await handlers.save(3)).toEqual({ status: "refused" });
        expect(
            await handlers.save("é".repeat(MAX_SHORTCUTS_FILE_BYTES / 2 + 1)),
        ).toEqual({ status: "refused" });
        expect(deps.save).not.toHaveBeenCalled();
    });

    it("answers cancelled when the share sheet is closed", async () => {
        const { handlers } = setup({ save: vi.fn(async () => "cancelled") });
        expect(await handlers.save("{}")).toEqual({ status: "cancelled" });
    });

    it("offers a fresh tap when the share sheet needed one, and says when that saved it", async () => {
        const save = vi
            .fn<WebShortcutsFileDeps["save"]>()
            .mockResolvedValueOnce("expired")
            .mockResolvedValueOnce("expired")
            .mockResolvedValueOnce("shared");
        const { deps, handlers } = setup({ save });

        expect(await handlers.save("{}")).toEqual({ status: "tapAgain" });
        expect(deps.offerTap).toHaveBeenCalledTimes(1);

        // Still too late: offered again
        await deps.offerTap.mock.calls[0][0]();
        expect(deps.offerTap).toHaveBeenCalledTimes(2);
        expect(deps.saved).not.toHaveBeenCalled();

        await deps.offerTap.mock.calls[1][0]();
        expect(deps.saved).toHaveBeenCalledWith(SHORTCUTS_FILE_NAME);
    });

    it("reports a save that throws by a fixed reason", async () => {
        const { handlers } = setup({
            save: vi.fn(async () => {
                throw new DOMException("quota", "QuotaExceededError");
            }),
        });
        expect(await handlers.save("{}")).toEqual({
            status: "failed",
            reason: "QuotaExceededError",
        });
    });

    it("answers cancelled when nothing is picked, and doesn't read a file too big", async () => {
        const { deps, handlers } = setup();
        expect(await handlers.open()).toEqual({ status: "cancelled" });

        deps.pick.mockResolvedValue(
            new File(["x".repeat(MAX_SHORTCUTS_FILE_BYTES + 1)], "huge.json"),
        );
        expect(await handlers.open()).toEqual({
            status: "refused",
            name: "huge.json",
        });
    });
});
