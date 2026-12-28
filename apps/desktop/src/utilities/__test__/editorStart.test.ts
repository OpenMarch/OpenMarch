import { beforeEach, describe, expect, it, vi } from "vitest";

describe("when the editor may start", () => {
    let start: typeof import("../editorStart");
    beforeEach(async () => {
        vi.resetModules();
        start = await import("../editorStart");
    });

    it("is at once with nothing to wait for, as under Electron", () => {
        const mount = vi.fn();
        start.whenEditorMayStart(mount);
        expect(mount).toHaveBeenCalledOnce();
    });

    it("is once the show is open", async () => {
        let open = () => {};
        start.holdEditorStart(new Promise((resolve) => (open = resolve)));
        const mount = vi.fn();
        start.whenEditorMayStart(mount);
        await Promise.resolve();
        expect(mount).not.toHaveBeenCalled();
        open();
        await vi.waitFor(() => expect(mount).toHaveBeenCalledOnce());
    });

    it("is never when the start failed", async () => {
        const failed = Promise.reject(new Error("no worker"));
        start.holdEditorStart(failed);
        const mount = vi.fn();
        start.whenEditorMayStart(mount);
        await failed.catch(() => {});
        await Promise.resolve();
        expect(mount).not.toHaveBeenCalled();
    });
});
