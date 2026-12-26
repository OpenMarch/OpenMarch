import { beforeEach, describe, expect, it } from "vitest";
import { recordedWindow } from "./recordedWindow";

describe("PAGE_SETUP animation frames", () => {
    let page: ReturnType<typeof recordedWindow>;
    let draws: number;
    /** Draws again every frame, as the 3D View does while it is awake. */
    const keepDrawing = () => {
        draws++;
        page.window.requestAnimationFrame(keepDrawing);
    };
    /** Enough display frames for one step, and then some. */
    const displayFor = async (frames: number) => {
        for (let i = 0; i < frames; i++) {
            page.display();
            await Promise.resolve();
        }
    };

    beforeEach(() => {
        page = recordedWindow();
        draws = 0;
    });

    it("leaves animation frames alone until they are held", async () => {
        page.window.requestAnimationFrame(keepDrawing);
        await displayFor(6);
        expect(draws).toBe(6);
    });

    it("draws once a step while held, however many display frames pass", async () => {
        page.window.requestAnimationFrame(keepDrawing);
        page.clock.holdFrames();
        // The frame already asked for still comes, once
        await displayFor(6);
        expect(draws).toBe(1);

        for (let step = 1; step <= 3; step++) {
            let done = false;
            const stepped = page.clock.frame().then(() => (done = true));
            await displayFor(6);
            await stepped;
            expect(done).toBe(true);
            expect(draws).toBe(1 + step);
        }
    });

    it("finishes a step only on the display frame after its draw", async () => {
        page.clock.holdFrames();
        page.window.requestAnimationFrame(keepDrawing);
        let done = false;
        const stepped = page.clock.frame().then(() => (done = true));
        await displayFor(1);
        expect(draws).toBe(1);
        expect(done).toBe(false);
        await displayFor(1);
        await stepped;
        expect(done).toBe(true);
    });

    it("moves the clock on as soon as a step has drawn, before anything the draw set off", async () => {
        const { window, clock } = page;
        const seen: Record<string, number> = {};
        clock.set(10_000);
        clock.holdFrames();
        window.requestAnimationFrame(() => {
            seen.drawing = window.performance.now();
            void Promise.resolve().then(
                () => (seen.after = window.performance.now()),
            );
        });
        const stepped = clock.frame(14_000);
        await displayFor(2);
        await stepped;
        // performance.now() counts from the window's start, at 1000
        expect(seen).toEqual({ drawing: 9000, after: 13_000 });
    });

    it("drops a held frame that is canceled, before or during the step", async () => {
        const { window, clock } = page;
        clock.holdFrames();
        const ran: string[] = [];
        const early = window.requestAnimationFrame(() => ran.push("early"));
        window.cancelAnimationFrame(early);
        window.requestAnimationFrame(() => {
            ran.push("first");
            window.cancelAnimationFrame(late);
        });
        const late = window.requestAnimationFrame(() => ran.push("late"));
        const stepped = clock.frame();
        await displayFor(2);
        await stepped;
        expect(ran).toEqual(["first"]);
    });

    it("still runs the rest of a step when one callback throws", async () => {
        const { window, clock, errors } = page;
        clock.holdFrames();
        window.requestAnimationFrame(() => {
            throw new Error("bad frame");
        });
        window.requestAnimationFrame(keepDrawing);
        const stepped = clock.frame();
        await displayFor(2);
        await stepped;
        expect(draws).toBe(1);
        expect(errors).toHaveLength(1);
    });

    it("counts WebGL draws, so a wait can tell a frame that drew from one that didn't", () => {
        const gl = new page.window.WebGL2RenderingContext();
        expect(page.clock.draws).toBe(0);
        gl.drawElements();
        gl.drawElements();
        gl.getParameter(0);
        expect(page.clock.draws).toBe(2);
    });

    it("hands held frames back to the display on release", async () => {
        page.clock.holdFrames();
        page.window.requestAnimationFrame(keepDrawing);
        await displayFor(3);
        expect(draws).toBe(0);
        page.clock.release();
        await displayFor(3);
        expect(draws).toBe(3);
    });
});
