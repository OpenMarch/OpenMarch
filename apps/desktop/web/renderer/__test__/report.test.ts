// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createHash } from "crypto";

vi.mock("../../../src/feedback/editorDiagnostics", () => ({
    editorDiagnosticsEntries: () => [],
}));

const auth = vi.hoisted(() => ({ isAuthenticated: false }));
const pageHandlers = vi.hoisted(
    () => new Map<string, (...args: unknown[]) => Promise<unknown>>(),
);
vi.mock("../ipc", () => ({
    emit: () => {},
    handleInPage: (
        channel: string,
        handler: (...args: unknown[]) => Promise<unknown>,
    ) => pageHandlers.set(channel, handler),
    invokeWorker: async () => null,
    ipcRenderer: {
        invoke: async (channel: string) =>
            channel === "auth:get-state"
                ? { isAuthenticated: auth.isAuthenticated }
                : { token: null },
    },
}));

describe("sending a report with no sign-in token", () => {
    const submit = async () => {
        const { registerReportHandlers } = await import("../report");
        registerReportHandlers();
        return pageHandlers.get("report:submit")!({
            report: {},
            sendShowFile: false,
        });
    };

    it("doesn't call a person signed out who is still signed in", async () => {
        auth.isAuthenticated = true;
        expect(await submit()).toEqual({
            ok: false,
            status: undefined,
            message: "Couldn't confirm the sign-in",
        });
    });

    it("says so when the sign-in has ended", async () => {
        auth.isAuthenticated = false;
        expect(await submit()).toMatchObject({ ok: false, status: 401 });
    });
});

describe("blobMd5Base64", () => {
    it("matches Node's MD5, which Active Storage checks the upload against", async () => {
        const { blobMd5Base64 } = await import("../report");
        const bytes = Buffer.alloc(3 * 1024 * 1024 + 17);
        for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) % 256;
        expect(await blobMd5Base64(new Blob([bytes]))).toBe(
            createHash("md5").update(bytes).digest("base64"),
        );
    });
});
