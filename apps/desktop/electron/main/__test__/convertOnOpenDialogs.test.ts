import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../i18n/en.json";
import { electronConvertOnOpenDialogs } from "../convertOnOpenDialogs";

const showMessageBox = vi.hoisted(() => vi.fn(async () => ({ response: 0 })));
vi.mock("electron", () => ({
    app: { on: vi.fn(), getPath: () => "/tmp" },
    BrowserWindow: class {},
    dialog: { showMessageBox },
}));
vi.mock("@sentry/electron/main", () => ({ captureException: vi.fn() }));

type Failure = Parameters<
    ReturnType<typeof electronConvertOnOpenDialogs>["backupFailed"]
>[1];

const UNCHANGED = "Your file was not changed.";
const PARAMS = {
    folder: "/shows",
    file: "Fall Show.dots",
    error: "details",
    reason: "details",
    suffix: "pre-conversion.dots",
};

/** The detail text the dialog shows for a backup that failed with this message */
async function detailFor(key: string): Promise<string> {
    await electronConvertOnOpenDialogs(null).backupFailed("Fall Show.dots", {
        ok: false,
        code: "unknown",
        message: "",
        messageKey: `convertShow.backupError.${key}`,
        messageParams: PARAMS,
    } as Failure);
    const [options] = showMessageBox.mock.lastCall as unknown as [
        Electron.MessageBoxOptions,
    ];
    return options.detail!;
}

describe("the dialog for a backup that failed", () => {
    beforeEach(() => showMessageBox.mockClear());

    it.each(
        Object.keys(en.convertShow.backupError).filter(
            (key) => key !== "sourceMissing",
        ),
    )("says once that the file wasn't changed (%s)", async (key) => {
        expect((await detailFor(key)).split(UNCHANGED)).toHaveLength(2);
    });

    it("doesn't say it about a file that isn't there", async () => {
        expect(await detailFor("sourceMissing")).toBe(
            "The file \"Fall Show.dots\" doesn't exist, so it can't be backed up.",
        );
    });
});
