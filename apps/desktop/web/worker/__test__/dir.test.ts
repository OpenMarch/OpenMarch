// @vitest-environment node
import { expect, it } from "vitest";
import { opfsDir } from "../dir";
import { isFullError } from "../library";

/** A folder whose files' `write` returns `written` */
const folder = (written: number) =>
    opfsDir({
        getFileHandle: async () => ({
            createSyncAccessHandle: async () => ({
                truncate() {},
                write: () => written,
                flush() {},
                close() {},
            }),
        }),
    } as unknown as FileSystemDirectoryHandle);

const failure = (written: number) =>
    folder(written)
        .write("show.1.dots", new Uint8Array(100))
        .catch((error: unknown) => error);

it("tells a full device from other failed writes", async () => {
    expect(await failure(100)).toBeUndefined();
    expect(isFullError(await failure(60))).toBe(true);
    // Chrome returns its error codes: -8 is no space, -5 access denied
    expect(isFullError(await failure(2 ** 32 - 8))).toBe(true);
    const denied = await failure(2 ** 32 - 5);
    expect(denied).toBeInstanceOf(Error);
    expect(isFullError(denied)).toBe(false);
});
