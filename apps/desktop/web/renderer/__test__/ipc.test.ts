import { expect, it } from "vitest";
import {
    ExportCodeError,
    findExportCodeError,
} from "../../../src/components/exporting/utils/exportCodeError";
import { handleInPage, ipcRenderer } from "../ipc";

it("words a handler's error as Electron does, and keeps the error itself", async () => {
    const gone = new ExportCodeError("updated");
    handleInPage("test:fails", () => Promise.reject(gone));
    const error = await ipcRenderer
        .invoke("test:fails")
        .catch((e: unknown) => e);
    expect(String(error)).toContain(
        "Error invoking remote method 'test:fails': ",
    );
    expect(findExportCodeError(error)).toBe(gone);
});
