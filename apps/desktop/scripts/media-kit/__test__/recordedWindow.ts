import vm from "node:vm";
import { PAGE_SETUP } from "../page-setup.mjs";

/** A bare window running PAGE_SETUP, whose display frames happen when `display()` says so. */
export function recordedWindow() {
    let nextId = 1;
    const queue = new Map<number, (t: number) => void>();
    class Canvas {
        getParameter() {
            return "";
        }
    }
    class BaseAudioContext {
        get currentTime() {
            return 0;
        }
    }
    const errors: unknown[] = [];
    const window: Record<string, any> = {
        performance: { now: () => 5, timeOrigin: 1000 },
        BaseAudioContext,
        WebGLRenderingContext: class extends Canvas {},
        WebGL2RenderingContext: class extends Canvas {},
        localStorage: { getItem: () => null, setItem: () => {} },
        requestAnimationFrame: (cb: (t: number) => void) => {
            queue.set(nextId, cb);
            return nextId++;
        },
        cancelAnimationFrame: (id: number) => queue.delete(id),
        reportError: (error: unknown) => errors.push(error),
    };
    window.window = window;
    vm.runInNewContext(
        // Own methods, so PAGE_SETUP can wrap each context's own
        `for (const C of [WebGLRenderingContext, WebGL2RenderingContext])
            C.prototype.getParameter = C.prototype.drawElements = () => "";
        ${PAGE_SETUP}`,
        window,
    );
    return {
        window,
        clock: window.__whatsNewClock,
        errors,
        display() {
            const due = [...queue.values()];
            queue.clear();
            for (const cb of due) cb(0);
        },
    };
}
