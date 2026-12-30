import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    OPEN_NEW_SHOW_DIALOG_EVENT,
    requestOpenNewShowDialog,
    shouldOpenNewShowDialogFromSession,
} from "../openNewShowDialog";

describe("requestOpenNewShowDialog", () => {
    const closeCurrentFile = vi.fn();
    const databaseIsReady = vi.fn();
    const opened = vi.fn();
    beforeEach(() => {
        vi.clearAllMocks();
        sessionStorage.clear();
        vi.stubGlobal("electron", { closeCurrentFile, databaseIsReady });
        window.addEventListener(OPEN_NEW_SHOW_DIALOG_EVENT, opened);
    });
    afterEach(() => {
        window.removeEventListener(OPEN_NEW_SHOW_DIALOG_EVENT, opened);
        vi.unstubAllGlobals();
    });

    it("leaves nothing behind when closing the open show is cancelled", async () => {
        databaseIsReady.mockResolvedValue(true);
        closeCurrentFile.mockResolvedValue(0);
        await requestOpenNewShowDialog();
        expect(closeCurrentFile).toHaveBeenCalledWith({ forNewShow: true });
        expect(shouldOpenNewShowDialogFromSession()).toBe(false);
        expect(opened).not.toHaveBeenCalled();
    });

    it("leaves nothing behind when closing fails", async () => {
        databaseIsReady.mockResolvedValue(true);
        closeCurrentFile.mockRejectedValue(new Error("busy"));
        await expect(requestOpenNewShowDialog()).rejects.toThrow("busy");
        expect(shouldOpenNewShowDialogFromSession()).toBe(false);
    });

    it("opens the dialog at once on the start page", async () => {
        databaseIsReady.mockResolvedValue(false);
        await requestOpenNewShowDialog();
        expect(opened).toHaveBeenCalledOnce();
        expect(closeCurrentFile).not.toHaveBeenCalled();
        expect(shouldOpenNewShowDialogFromSession()).toBe(false);
    });
});
