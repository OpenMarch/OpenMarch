import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFilm } from "../app.mjs";

/** An open window that counts the display frames waited for, and the held ones let through. */
function fakeWindow(url: string) {
    const counts = { display: 0, held: 0 };
    const clock = {
        holding: false,
        set: () => {},
        holdFrames: () => void (clock.holding = true),
        frame: async () => void counts.held++,
    };
    return {
        counts,
        url: () => url,
        evaluate: async (fn: (arg?: unknown) => unknown, arg?: unknown) => {
            // The function reads these before it first waits
            (window as any).__whatsNewClock = clock;
            vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
                counts.display++;
                callback();
            });
            return fn(arg);
        },
    };
}

describe("makeFilm", () => {
    let framesDir: string;
    beforeEach(() => {
        framesDir = fs.mkdtempSync(path.join(os.tmpdir(), "film-test-"));
    });
    afterEach(() => {
        fs.rmSync(framesDir, { recursive: true });
        vi.unstubAllGlobals();
        delete (window as any).__whatsNewClock;
    });

    /** Films three frames; what each window drew for them, after the clocks stopped. */
    const filmThree = async (options: { drawOnce?: boolean }) => {
        const editor = fakeWindow("editor");
        const view = fakeWindow("view");
        const film = makeFilm({
            app: {
                windows: () => [editor, view],
                evaluate: async () => "",
            },
            target: view,
            box: {},
            framesDir,
            fps: 30,
            maxFrames: 100,
            ...options,
        });
        await film.freeze();
        for (const { counts } of [editor, view])
            counts.display = counts.held = 0;
        await film.hold(0.1);
        expect(fs.readdirSync(framesDir)).toHaveLength(3);
        return { editor: editor.counts, view: view.counts };
    };

    it("settles every window twice a frame: what plays crosses from one to the other", async () => {
        // Two display frames to a settle
        expect(await filmThree({})).toEqual({
            editor: { display: 12, held: 0 },
            view: { display: 12, held: 0 },
        });
    });

    it("with drawOnce, draws the target once a frame", async () => {
        const { view } = await filmThree({ drawOnce: true });
        expect(view).toEqual({ display: 0, held: 3 });
    });
});
