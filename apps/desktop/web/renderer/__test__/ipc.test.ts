import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    ExportCodeError,
    findExportCodeError,
} from "../../../src/components/exporting/utils/exportCodeError";
import type { FromWorker, ToWorker } from "../../protocol";

/** A worker the test speaks for */
class FakeWorker extends EventTarget {
    static last: FakeWorker;
    readonly received: ToWorker[] = [];
    readonly terminate = vi.fn();
    constructor() {
        super();
        FakeWorker.last = this;
    }
    postMessage(message: ToWorker) {
        this.received.push(message);
    }
    say(data: FromWorker) {
        this.dispatchEvent(new MessageEvent("message", { data }));
    }
}

describe("calls while the worker starts", () => {
    let ipc: typeof import("../ipc");
    beforeEach(async () => {
        vi.resetModules();
        vi.stubGlobal("Worker", FakeWorker);
        ipc = await import("../ipc");
    });

    it("wait until it reads its messages, in order", async () => {
        const started = ipc.startWorker();
        const worker = FakeWorker.last;
        const answer = ipc.invokeWorker("first");
        ipc.ipcRenderer.send("second");
        expect(worker.received).toEqual([]);

        worker.say({ type: "ready", status: { storage: "opfs" } });
        await started;
        ipc.ipcRenderer.send("third");
        expect(worker.received.map((m) => m.channel)).toEqual([
            "first",
            "second",
            "third",
        ]);

        const { id } = worker.received[0] as { id: number };
        worker.say({ type: "result", id, ok: true, value: 7 });
        expect(await answer).toBe(7);
    });

    it("fail when it can't start", async () => {
        const started = ipc.startWorker();
        const answer = ipc.invokeWorker("first");
        FakeWorker.last.say({ type: "fatal", message: "no storage" });
        await expect(started).rejects.toThrow("no storage");
        await expect(answer).rejects.toThrow("no storage");
        await expect(ipc.invokeWorker("later")).rejects.toThrow();
        expect(FakeWorker.last.terminate).toHaveBeenCalled();
    });
});

it("words a handler's error as Electron does, and keeps the error itself", async () => {
    const { handleInPage, ipcRenderer } = await import("../ipc");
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
