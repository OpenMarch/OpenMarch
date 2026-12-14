// @vitest-environment node
// cspell:ignore hfov panini
import { describe, expect, it } from "vitest";
import { PerspectiveCamera, type WebGLRenderer } from "three";
import {
    allocateSource,
    createSeatViewSource,
    eyeSourceFocalMm,
    SEAT_VIEW_DEFAULTS,
    SOURCE_SHRINK_FRAMES,
    SOURCE_STEP_PX,
} from "../seatViewSource";
import { centerSharpness, paniniSourceSize } from "../panini";
import { blurScalePx, focalLengthFromFov } from "../../cameraSettings";

const DEG = Math.PI / 180;
const MAX = 8192;

/** Enough of a renderer for the source: it only reads limits. */
const gl = {
    capabilities: { maxTextureSize: MAX },
    getContext: () => ({ MAX_RENDERBUFFER_SIZE: 1, getParameter: () => MAX }),
} as unknown as WebGLRenderer;

describe("allocateSource", () => {
    it("rounds the need up to whole steps, within the size limit", () => {
        expect(allocateSource(null, [1000, 601], MAX)).toEqual({
            width: 1024,
            height: 640,
            oversized: 0,
        });
        expect(allocateSource(null, [8170, 10], MAX).width).toBe(MAX);
        expect(allocateSource(null, [7990, 10], 8000).width).toBe(8000);
        // Never smaller than the need, at a size limit off the step.
        expect(allocateSource(null, [1000, 10], 1001).width).toBe(1001);
    });

    it("keeps its size while the need moves within a step, and grows at once", () => {
        let a = allocateSource(null, [1000, 600], MAX);
        for (const w of [1001, 1010, 1023.5]) {
            const next = allocateSource(a, [w, 600], MAX);
            expect(next).toBe(a);
            a = next;
        }
        a = allocateSource(a, [1030, 600], MAX);
        expect([a.width, a.height]).toEqual([1088, 640]);
    });

    it("grows each side on its own and never shrinks one while growing", () => {
        const a = allocateSource(null, [1000, 600], MAX);
        const b = allocateSource(a, [900, 700], MAX);
        expect([b.width, b.height]).toEqual([1024, 704]);
    });

    it("shrinks only once the need has stayed a step smaller for a while", () => {
        let a = allocateSource(null, [2000, 1200], MAX);
        for (let i = 1; i < SOURCE_SHRINK_FRAMES; i++) {
            a = allocateSource(a, [1000, 600], MAX);
            expect(a.width).toBe(2048);
        }
        a = allocateSource(a, [1000, 600], MAX);
        expect([a.width, a.height]).toEqual([1024, 640]);
        // A need back at the size resets the count.
        let b = allocateSource(null, [2000, 1200], MAX);
        b = allocateSource(b, [1000, 600], MAX);
        b = allocateSource(b, [2000, 1200], MAX);
        expect(b.oversized).toBe(0);
    });
});

describe("the Human eye lens's source", () => {
    const view = () => {
        const camera = new PerspectiveCamera(40, 1.6, 0.5, 3000);
        camera.position.set(0, 14, 35);
        camera.lookAt(0, 0, -10);
        return camera;
    };

    it("blends a lens change without a new source size each frame", () => {
        const source = createSeatViewSource(gl, { ...SEAT_VIEW_DEFAULTS });
        const camera = view();
        const sizes = new Set<string>();
        // A blend from the plain camera's width to the eye's, a frame at a time.
        for (let i = 0; i <= 54; i++) {
            source.settings.hfovDeg = 61 + (105 - 61) * (i / 54);
            source.settings.d = i / 54;
            source.settings.s = 0.25 * (i / 54);
            const lens = source.update(camera, 1920, 1200);
            sizes.add(`${lens.width}x${lens.height}`);
            expect(lens.width % SOURCE_STEP_PX).toBe(0);
        }
        // About one size per step the need crosses, not one per frame.
        expect(sizes.size).toBeLessThan(25);
        source.dispose();
    });

    it("draws the same picture whatever size the source is allocated at", () => {
        const source = createSeatViewSource(gl, { ...SEAT_VIEW_DEFAULTS });
        const camera = view();
        // Widened first, so the source stays allocated bigger than 90° needs.
        source.settings.hfovDeg = 140;
        source.update(camera, 1600, 1000);
        source.settings.hfovDeg = 90;
        const lens = source.update(camera, 1600, 1000);
        const frame = source.frame!;
        const [needW, needH] = paniniSourceSize(1600, 1000, frame, 1, MAX);
        expect(lens.width).toBeGreaterThan(needW);
        // The same pixels per degree as the need asks for, so the same picture.
        const drawnTanX =
            Math.tan((source.camera.fov * DEG) / 2) * source.camera.aspect;
        const drawnTanY = Math.tan((source.camera.fov * DEG) / 2);
        expect(lens.width / drawnTanX).toBeCloseTo(needW / frame.sourceTanX, 6);
        expect(lens.height / drawnTanY).toBeCloseTo(
            needH / frame.sourceTanY,
            6,
        );
        expect(centerSharpness(1600, needW, frame)).toBeGreaterThanOrEqual(1);
        source.dispose();
    });

    it("gives depth of field the source lens's focal length and frame", () => {
        const source = createSeatViewSource(gl, { ...SEAT_VIEW_DEFAULTS });
        const camera = view();
        source.settings.hfovDeg = 140;
        source.update(camera, 1600, 1000);
        source.settings.hfovDeg = 105;
        const lens = source.update(camera, 1600, 1000);
        const frame = source.frame!;
        const sourceFov = (2 * Math.atan(frame.sourceTanY)) / DEG;
        expect(lens.focalMm).toBeCloseTo(focalLengthFromFov(sourceFov), 9);
        // Much shorter than the plain camera's lens: blur grows with the
        // focal length squared, so that one blurred about 3.5 times too much.
        expect(lens.focalMm).toBeLessThan(focalLengthFromFov(camera.fov) * 0.6);
        const [, needH] = paniniSourceSize(1600, 1000, frame, 1, MAX);
        expect(lens.frameHeight).toBe(needH);
        expect(lens.height).toBeGreaterThan(needH);
        // Blur per source pixel is that of the needed source, not the
        // bigger allocation: a point blurs over the same angle either way.
        const blurPx = blurScalePx(lens.focalMm, 2.8, 20, lens.frameHeight);
        const blurRad = blurPx / (needH / (2 * frame.sourceTanY));
        const allocatedRad =
            blurPx /
            (lens.height / (2 * Math.tan((source.camera.fov * DEG) / 2)));
        expect(allocatedRad).toBeCloseTo(blurRad, 9);
        // The settings panel's sharp range uses the same lens.
        expect(
            eyeSourceFocalMm(105, 1.6, {
                d: SEAT_VIEW_DEFAULTS.d,
                s: SEAT_VIEW_DEFAULTS.s,
            }),
        ).toBeCloseTo(lens.focalMm, 9);
        source.dispose();
    });
});
