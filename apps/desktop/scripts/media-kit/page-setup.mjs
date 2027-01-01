// What every recorded window gets before the page's own scripts: a virtual clock, and a
// software renderer reported as a GPU. Shared by the What's new clips and the docs media.
import fs from "node:fs";
import path from "node:path";
import { OVERLAY } from "./overlay.mjs";

// - A virtual clock. While set, performance.now() and every AudioContext's currentTime follow
//   it instead of real time. The app's playback reads its time from the AudioContext, and the
//   3D View extrapolates from performance.now(), so stepping this clock in every window moves
//   the show by exactly that much, and animations step with it.
// - Animation frames on request. While held (holdFrames), a window draws only when frame() lets
//   one frame through, not at every display frame. The 3D View keeps drawing for 1.5 s of clock
//   time after any input; with the clock stopped between a clip's frames that never ends, and it
//   drew each one six times over, at seconds a draw in software (timeline#1206).
// - The 3D View on High quality. On Auto (the default) it drops to Low once if frames are slow,
//   which in software drawing happens on some runs and not others (#766).
// - The field draws a simpler view when WebGL runs in software (SwiftShader); recordings should
//   show the full view, so a software renderer is reported as a GPU and its notice is hidden.
export const PAGE_SETUP = `(() => {
    if (window.__whatsNewClock) return;
    const realNow = performance.now.bind(performance);
    const origin = performance.timeOrigin;
    let wallMs = null;
    const realRequest = window.requestAnimationFrame.bind(window);
    const realCancel = window.cancelAnimationFrame.bind(window);
    // Held callbacks by id; ids count down from -1, so they never match a real one
    let held = null;
    let running = null;
    let lastHeldId = 0;
    window.requestAnimationFrame = (callback) => {
        if (!held) return realRequest(callback);
        held.set(--lastHeldId, callback);
        return lastHeldId;
    };
    window.cancelAnimationFrame = (id) => {
        if (id >= 0) return realCancel(id);
        held?.delete(id);
        running?.delete(id);
    };
    window.__whatsNewClock = {
        set(ms) { wallMs = ms; },
        release() {
            wallMs = null;
            const waiting = held;
            held = null;
            waiting?.forEach((callback) => realRequest(callback));
        },
        get holding() { return held !== null; },
        // WebGL draw calls so far: how a wait tells that a frame drew a scene
        draws: 0,
        holdFrames() { held ??= new Map(); },
        // Runs what's held once, in a display frame; resolves on the next, when it's on screen.
        // With thenMs, the clock moves there as soon as they have run, before any promise or
        // timer they set off: what those change counts from the new time
        frame(thenMs) {
            return new Promise((resolve) =>
                realRequest((time) => {
                    if (held) {
                        running = held;
                        held = new Map();
                        // A Map skips entries deleted while it's walked: canceled in this frame
                        for (const callback of running.values())
                            try { callback(time); } catch (error) { reportError(error); }
                        running = null;
                    }
                    if (thenMs !== undefined) wallMs = thenMs;
                    realRequest(() => resolve());
                }),
            );
        },
    };
    performance.now = () => (wallMs === null ? realNow() : wallMs - origin);
    const time = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "currentTime");
    const anchors = new WeakMap();
    Object.defineProperty(BaseAudioContext.prototype, "currentTime", {
        configurable: true,
        get() {
            const real = time.get.call(this);
            if (wallMs === null) { anchors.delete(this); return real; }
            let anchor = anchors.get(this);
            if (!anchor) { anchor = { real, wall: wallMs }; anchors.set(this, anchor); }
            return anchor.real + (wallMs - anchor.wall) / 1000;
        },
    });
    try {
        if (localStorage.getItem("view3d.quality") === null)
            localStorage.setItem("view3d.quality", "high");
    } catch {}
    for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
        for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) {
            const draw = C.prototype[name];
            if (draw)
                C.prototype[name] = function (...args) {
                    window.__whatsNewClock.draws++;
                    return draw.apply(this, args);
                };
        }
        const get = C.prototype.getParameter;
        C.prototype.getParameter = function (p) {
            const v = get.call(this, p);
            return typeof v === "string" && /swiftshader|llvmpipe/i.test(v) ? "Recording GPU" : v;
        };
    }
})()`;

/**
 * Writes the preload that sets every window up, into `dir`; returns its path. With
 * `overlay`, the input overlay (pointer, clicks, keys) is installed too, switched off until
 * a recording turns it on with `window.__docsOverlay.enable()`.
 */
export function writePreload(dir, { overlay = false } = {}) {
    const file = path.join(dir, "page-setup.cjs");
    const scripts = [PAGE_SETUP, ...(overlay ? [OVERLAY] : [])];
    fs.writeFileSync(
        file,
        `const { webFrame } = require("electron");
${scripts.map((s) => `webFrame.executeJavaScript(${JSON.stringify(s)});`).join("\n")}
webFrame.insertCSS('[data-testid="view3d-quality-notice"] { display: none !important; }');`,
    );
    return file;
}
