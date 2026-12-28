import { describe, expect, it, vi } from "vitest";
import { singleDialog } from "../singleDialog";

/**
 * Open's and New's keys can reach main again while their dialog is up (a held Cmd+O once the menu
 * registers the key), so a second ask must not put up a second dialog.
 */

const win = {};
const pending = () => {
    let resolve!: (value: string) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<string>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { show: vi.fn(() => promise), resolve, reject };
};

describe("singleDialog", () => {
    it("does nothing while its dialog is up", async () => {
        const run = singleDialog();
        const first = pending();
        const second = pending();
        const asked = run(win, first.show);
        await expect(run(win, second.show)).resolves.toBeUndefined();
        expect(second.show).not.toHaveBeenCalled();
        first.resolve("picked");
        await expect(asked).resolves.toBe("picked");
    });

    it("shows again once the dialog is answered, canceled or not", async () => {
        const run = singleDialog();
        const show = vi.fn(async () => "canceled");
        await run(win, show);
        await run(win, show);
        expect(show).toHaveBeenCalledTimes(2);
    });

    it("shows again after the dialog failed", async () => {
        const run = singleDialog();
        const failing = pending();
        const asked = run(win, failing.show);
        failing.reject(new Error("no dialog"));
        await expect(asked).rejects.toThrow("no dialog");
        await expect(run(win, async () => "picked")).resolves.toBe("picked");
    });

    it("shows on a new window when the old one's dialog never answered", async () => {
        const run = singleDialog();
        void run(win, pending().show);
        await expect(run({}, async () => "picked")).resolves.toBe("picked");
    });
});
