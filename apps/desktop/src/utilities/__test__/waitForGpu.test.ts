// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { WebGLRenderer } from "three";
import { waitForGpu } from "../waitForGpu";

describe("waitForGpu", () => {
    it("reads one pixel of the canvas back, which waits for the frame to finish", () => {
        const calls: string[] = [];
        const gl = {
            RGBA: 1,
            UNSIGNED_BYTE: 2,
            readPixels: vi.fn(() => calls.push("readPixels")),
        };
        const renderer = {
            setRenderTarget: vi.fn((target: unknown) =>
                calls.push(`target ${String(target)}`),
            ),
            getContext: () => gl,
        } as unknown as WebGLRenderer;

        waitForGpu(renderer);

        expect(calls).toEqual(["target null", "readPixels"]);
        expect(gl.readPixels).toHaveBeenCalledWith(
            0,
            0,
            1,
            1,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            expect.any(Uint8Array),
        );
    });
});
