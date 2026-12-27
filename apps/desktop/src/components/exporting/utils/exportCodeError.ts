/**
 * The web build couldn't load the code an export needs, which it fetches when an export starts:
 * - "updated": the site has a newer version, so this page's files are gone. Reloading fixes it.
 * - "offline": the site can't be reached.
 *
 * It fails every chart the same way, so it stops the export with one message.
 */
export class ExportCodeError extends Error {
    constructor(
        readonly reason: "updated" | "offline",
        cause?: unknown,
    ) {
        super(`Export code didn't load (${reason})`, { cause });
        this.name = "ExportCodeError";
    }
}

/** The `ExportCodeError` in `error`, which the web build's IPC wraps in another error */
export function findExportCodeError(error: unknown): ExportCodeError | null {
    for (let e = error; e instanceof Error; e = e.cause)
        if (e instanceof ExportCodeError) return e;
    return null;
}
