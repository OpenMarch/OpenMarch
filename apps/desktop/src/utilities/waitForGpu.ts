import type { WebGLRenderer } from "three";

const syncPixel = new Uint8Array(4);

/**
 * Waits for the GPU to finish the frame a video export just drew, by reading one pixel back, so
 * the encoder copies a finished picture. Without it, that copy stalled Chromium's GPU process: on
 * Linux (NVIDIA, ANGLE on Vulkan) a 720p 3D View frame took 300–440 ms in all, against 55 ms
 * with it. Call after the renderer has drawn to the canvas.
 */
export function waitForGpu(renderer: WebGLRenderer): void {
    renderer.setRenderTarget(null);
    const gl = renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, syncPixel);
}
