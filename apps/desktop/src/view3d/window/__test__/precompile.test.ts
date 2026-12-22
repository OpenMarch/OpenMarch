import { describe, expect, it, vi } from "vitest";
import { Group, PerspectiveCamera, Scene, Vector2 } from "three";
import type { Environment } from "@/view3d/core/environment";
import type { KitResult } from "@/view3d/core/types";
import {
    precompileKitAsync,
    precompileObjectAsync,
    type AsyncCompilerRenderer,
} from "../precompile";

function makeStubEnv() {
    const calls: Array<{ preset: string; venue?: string }> = [];
    const shadow = {
        map: {
            dispose: vi.fn(),
        } as unknown as Environment["sun"]["shadow"]["map"],
        mapSize: new Vector2(2048, 2048),
    };
    const env = {
        sun: { shadow },
        setLighting: vi.fn(
            (preset: string, _focus: unknown, venue?: string) => {
                calls.push({ preset, venue });
            },
        ),
    } as unknown as Environment;
    return { env, calls, shadow };
}

function makeStubKit(): KitResult {
    return {
        root: new Group(),
        focus: [0, 0, 0],
        cameras: [],
        seatRows: [],
        pickTargets: [],
        lightingPresets: ["roofClosed", "day"],
        defaultLighting: "roofClosed",
        lightingVenue: "markDiesel",
        setLighting: vi.fn(),
        dispose: vi.fn(),
    };
}

describe("precompileKitAsync", () => {
    it("applies target lighting, compiles asynchronously, and detaches kit synchronously before awaiting", async () => {
        const scene = new Scene();
        const camera = new PerspectiveCamera();
        const kit = makeStubKit();
        const { env, calls, shadow } = makeStubEnv();
        const originalMap = shadow.map;

        let resolveCompile!: () => void;
        let attachedDuringCompile = false;
        const gl: AsyncCompilerRenderer = {
            extensions: {
                has: (name) => name === "KHR_parallel_shader_compile",
            },
            compileAsync: vi.fn((target) => {
                attachedDuringCompile = scene.children.includes(kit.root);
                expect(target).toBe(scene);
                return new Promise((r) => {
                    resolveCompile = () => r(target);
                });
            }),
            getRenderTarget: () => null,
            setRenderTarget: vi.fn(),
        };

        const promise = precompileKitAsync(gl, scene, camera, {
            kit,
            env,
            targetPreset: "roofClosed",
            currentPreset: "day",
            currentFocus: [0, 0, 0],
            currentVenue: undefined,
        });

        // Synchronously before the compile promise resolves:
        // 1. kit.root was attached during compileAsync
        expect(attachedDuringCompile).toBe(true);
        // 2. kit.root is already detached again so live frames don't draw it early
        expect(scene.children.includes(kit.root)).toBe(false);
        // 3. env was switched to targetPreset then restored to currentPreset
        expect(calls).toEqual([
            { preset: "roofClosed", venue: "markDiesel" },
            { preset: "day", venue: undefined },
        ]);
        // 4. shadow map was preserved
        expect(shadow.map).toBe(originalMap);

        resolveCompile();
        await promise;
        expect(kit.setLighting).toHaveBeenCalledWith("roofClosed");
    });

    it("still applies target lighting and skips compileAsync when KHR_parallel_shader_compile is unavailable", async () => {
        const scene = new Scene();
        const camera = new PerspectiveCamera();
        const kit = makeStubKit();
        const { env } = makeStubEnv();
        const gl: AsyncCompilerRenderer = {
            extensions: { has: () => false },
            compileAsync: vi.fn(),
            getRenderTarget: () => null,
            setRenderTarget: vi.fn(),
        };

        await precompileKitAsync(gl, scene, camera, {
            kit,
            env,
            targetPreset: "roofClosed",
            currentPreset: "day",
            currentFocus: [0, 0, 0],
            currentVenue: undefined,
        });

        expect(kit.setLighting).toHaveBeenCalledWith("roofClosed");
        expect(gl.compileAsync).not.toHaveBeenCalled();
    });

    it("still applies target lighting and skips compileAsync on software WebGL even when ANGLE advertises parallel compile", async () => {
        const scene = new Scene();
        const camera = new PerspectiveCamera();
        const kit = makeStubKit();
        const { env } = makeStubEnv();
        const gl: AsyncCompilerRenderer = {
            extensions: {
                has: (name) => name === "KHR_parallel_shader_compile",
            },
            compileAsync: vi.fn(),
            getRenderTarget: () => null,
            setRenderTarget: vi.fn(),
        };

        await precompileKitAsync(gl, scene, camera, {
            kit,
            env,
            targetPreset: "roofClosed",
            currentPreset: "day",
            currentFocus: [0, 0, 0],
            currentVenue: undefined,
            softwareGl: true,
        });

        expect(kit.setLighting).toHaveBeenCalledWith("roofClosed");
        expect(gl.compileAsync).not.toHaveBeenCalled();
    });

    it("hides an existing kit during compileAsync and restores it even if compileAsync throws", async () => {
        const scene = new Scene();
        const camera = new PerspectiveCamera();
        const prevRoot = new Group();
        scene.add(prevRoot);
        const kit = makeStubKit();
        const { env, shadow } = makeStubEnv();
        const originalMap = shadow.map;

        let prevPresentDuringCompile = true;
        const gl: AsyncCompilerRenderer = {
            extensions: {
                has: (name) => name === "KHR_parallel_shader_compile",
            },
            compileAsync: vi.fn(() => {
                prevPresentDuringCompile = scene.children.includes(prevRoot);
                throw new Error("driver compile failure");
            }),
            getRenderTarget: () => null,
            setRenderTarget: vi.fn(),
        };

        await expect(
            precompileKitAsync(gl, scene, camera, {
                kit,
                env,
                targetPreset: "roofClosed",
                currentPreset: "day",
                currentFocus: [0, 0, 0],
                currentVenue: undefined,
                hideObject: prevRoot,
            }),
        ).rejects.toThrow("driver compile failure");

        expect(prevPresentDuringCompile).toBe(false);
        expect(scene.children.includes(prevRoot)).toBe(true);
        expect(scene.children.includes(kit.root)).toBe(false);
        expect(shadow.map).toBe(originalMap);
    });
});

describe("precompileObjectAsync", () => {
    it("compiles a detached object against the live scene when parallel compile is supported", async () => {
        const scene = new Scene();
        const camera = new PerspectiveCamera();
        const crowd = new Group();
        const gl: AsyncCompilerRenderer = {
            extensions: {
                has: (name) => name === "KHR_parallel_shader_compile",
            },
            compileAsync: vi.fn(async (obj) => obj),
            getRenderTarget: () => null,
            setRenderTarget: vi.fn(),
        };

        await precompileObjectAsync(gl, crowd, camera, scene);
        expect(gl.compileAsync).toHaveBeenCalledWith(crowd, camera, scene);
    });

    it("skips compileAsync on software WebGL even when parallel compile is advertised", async () => {
        const scene = new Scene();
        const camera = new PerspectiveCamera();
        const crowd = new Group();
        const gl: AsyncCompilerRenderer = {
            extensions: {
                has: (name) => name === "KHR_parallel_shader_compile",
            },
            compileAsync: vi.fn(async (obj) => obj),
            getRenderTarget: () => null,
            setRenderTarget: vi.fn(),
        };

        await precompileObjectAsync(gl, crowd, camera, scene, undefined, true);
        expect(gl.compileAsync).not.toHaveBeenCalled();
    });
});
